import path from 'node:path';
import { z } from 'zod';
import { AppError, errorMessage } from './errors.js';
import { readJsonFile, writeJsonAtomic } from './fsutil.js';
import { defineMessages } from './i18n.js';
import { deref, isObj, pickMedia, type Obj, type OpenApiOperation } from './openapi.js';

const t = defineMessages({
  id: {
    fileCorrupt: '{file} rusak: {error}',
    gapNotFound: 'Celah "{gap}" tidak ditemukan. Lihat daftar: prototyper api gaps {id}',
    badStatus: 'status harus salah satu dari: {choices}',
  },
  en: {
    fileCorrupt: '{file} is corrupt: {error}',
    gapNotFound: 'Gap "{gap}" not found. See the list: prototyper api gaps {id}',
    badStatus: 'status must be one of: {choices}',
  },
});

/**
 * Celah antara prototype pemakai dan spec-nya: request ke mock API yang tidak cocok dengan spec
 * (endpoint/method tidak ada, parameter query atau field body yang tidak dikenal). Dicatat mock
 * server (apimock.ts) ke `<prototype>/.prototyper/api-gaps.json`, dikelompokkan per jenis + method +
 * path (segmen yang mirip id diganti `{id}`), lalu bisa diajukan ke API Spec (`api propose --gap`).
 * Hanya pemakai (`apiSpec.use`) dan spec sendiri (`apiSpec.local`) yang dicatat; request dari tombol
 * Coba di API Spec sendiri tidak.
 */
export const GAPS_FILE = path.join('.prototyper', 'api-gaps.json');
/** Batas jumlah celah per prototype; yang paling lama tidak muncul dibuang lebih dulu. */
export const MAX_GAPS = 200;
const MAX_NAMES = 20;

export const GAP_KINDS = ['no-route', 'no-method', 'unknown-param', 'unknown-field'] as const;
export type GapKind = (typeof GAP_KINDS)[number];
/** open = belum ditangani; proposed = sudah diajukan; resolved = usulannya sudah ditutup; ignored = diabaikan. */
export const GAP_STATUSES = ['open', 'proposed', 'resolved', 'ignored'] as const;
export type GapStatus = (typeof GAP_STATUSES)[number];

const gapSchema = z.object({
  id: z.string(),
  kind: z.enum(GAP_KINDS),
  method: z.string(),
  /** Path setelah basePath: template spec, atau path yang dinormalkan untuk endpoint yang belum ada. */
  path: z.string(),
  /** Nama parameter/field yang tidak dikenal (unknown-*). */
  names: z.array(z.string()).default([]),
  /** Contoh URL terakhir (dengan query). */
  sample: z.string(),
  count: z.number().int().min(1),
  firstSeen: z.string(),
  lastSeen: z.string(),
  status: z.enum(GAP_STATUSES).default('open'),
  /** Usulan yang dibuat dari celah ini (komentar di API Spec). */
  proposal: z.object({ spec: z.string(), comment: z.string() }).optional(),
});
export type ApiGap = z.output<typeof gapSchema>;

const fileSchema = z.object({
  version: z.literal(1),
  nextId: z.number().int().min(1),
  gaps: z.array(gapSchema),
});
type GapsFile = z.output<typeof fileSchema>;

export function gapsPath(dir: string): string {
  return path.join(dir, GAPS_FILE);
}

// ---------- Normalisasi & deteksi ----------

const ID_SEGMENT = [
  /^\d+$/, // 42
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // uuid
  /^[0-9a-f]{12,}$/i, // hash / ObjectId
  /^[0-9A-HJKMNP-TV-Z]{26}$/, // ULID
  /^[a-z]{1,4}[-_]?\d[\w-]*$/i, // p-1, trx_20, INV001
];

/** Ganti segmen path yang mirip id dengan `{id}` agar `/produk/1` dan `/produk/2` jadi satu celah. */
export function normalizeGapPath(p: string): string {
  const segs = p.split('/').filter(Boolean);
  const out = segs.map((s) => (/^v\d+$/i.test(s) ? s : ID_SEGMENT.some((re) => re.test(s)) ? '{id}' : s));
  return `/${out.join('/')}`;
}

interface Shape {
  /** Properti yang dikenal beserta schema-nya. */
  props: Map<string, unknown>;
  /** Field apa pun dianggap sah (tanpa `properties`, atau `additionalProperties` selain false). */
  open: boolean;
  /** Schema elemen array (`items`). */
  items: unknown;
  /** Schema bukan objek (mis. `{ type: 'null' }` / string) — diabaikan saat digabung di oneOf/anyOf/allOf. */
  scalar: boolean;
}

/** Bentuk objek/array sebuah schema: properti dari `properties` + `allOf`/`oneOf`/`anyOf` (digabung). */
function shapeOf(doc: Obj, schema: unknown, depth = 0): Shape {
  const s = deref(doc, schema);
  if (!isObj(s) || depth > 8) return { props: new Map(), open: true, items: undefined, scalar: false };
  const parts: Shape[] = [];
  for (const key of ['allOf', 'oneOf', 'anyOf'] as const) {
    const list = s[key];
    if (Array.isArray(list)) for (const x of list) parts.push(shapeOf(doc, x, depth + 1));
  }
  const types = Array.isArray(s.type) ? s.type : s.type === undefined ? [] : [s.type];
  const own = isObj(s.properties);
  const scalar = types.length > 0 && !types.includes('object') && !own && !parts.length;
  const props = new Map<string, unknown>(own ? Object.entries(s.properties as Obj) : []);
  let items = s.items;
  const objectParts = parts.filter((p) => !p.scalar);
  for (const p of objectParts) {
    for (const [k, v] of p.props) if (!props.has(k)) props.set(k, v);
    if (items === undefined) items = p.items;
  }
  const extra = s.additionalProperties !== undefined && s.additionalProperties !== false;
  // Bagian allOf/oneOf/anyOf yang terbuka membuat keseluruhan terbuka.
  const open = extra || objectParts.some((p) => p.open) || (!own && !objectParts.length);
  return { props, open, items, scalar };
}

/** Batas pemeriksaan body bersarang (elemen array per tingkat, jumlah field asing). */
export const NESTED_LIMITS = { depth: 8, items: 50, fields: 50 } as const;

/**
 * Field di `value` yang tidak ada di schema, rekursif ke objek dan elemen array: "diskon",
 * "pelanggan", "item[].catatan". Objek/array di dalam field asing tidak diperiksa lagi.
 */
function unknownFields(doc: Obj, schema: unknown, value: unknown, prefix: string, out: Set<string>, depth = 0): void {
  if (depth > NESTED_LIMITS.depth || out.size >= NESTED_LIMITS.fields) return;
  if (Array.isArray(value)) {
    const items = shapeOf(doc, schema).items;
    if (items === undefined) return;
    for (const v of value.slice(0, NESTED_LIMITS.items)) unknownFields(doc, items, v, `${prefix}[]`, out, depth + 1);
    return;
  }
  if (!isObj(value)) return;
  const shape = shapeOf(doc, schema);
  for (const [k, v] of Object.entries(value)) {
    const name = prefix ? `${prefix}.${k}` : k;
    if (!shape.props.has(k)) {
      if (!shape.open) out.add(name);
      continue;
    }
    unknownFields(doc, shape.props.get(k), v, name, out, depth + 1);
  }
}

export interface UnknownInput {
  /** Query tanpa parameter `__*` Prototyper. */
  query: URLSearchParams;
  contentType: string | undefined;
  body: unknown;
}

/**
 * Parameter query dan field body JSON yang tidak dideklarasikan operasi. Field diperiksa sampai ke
 * dalam objek dan elemen array ("item[].catatan"). Parameter berawalan `_` (mis. cache buster
 * `_=123`) dilewati; body yang bukan JSON objek/array tidak diperiksa.
 */
export function detectUnknown(doc: Obj, op: OpenApiOperation, input: UnknownInput): { params: string[]; fields: string[] } {
  const declared = new Set(op.params.filter((p) => p.in === 'query').map((p) => p.name));
  const params = [...new Set(input.query.keys())].filter((k) => !k.startsWith('_') && !declared.has(k) && !declared.has(k.replace(/\[\]$/, '')));
  let fields: string[] = [];
  const raw = Buffer.isBuffer(input.body) ? input.body.toString('utf8') : typeof input.body === 'string' ? input.body : '';
  if (raw.trim() && /json/i.test(input.contentType ?? '')) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      value = undefined; // JSON rusak: mock tidak memvalidasi body
    }
    if (!op.requestBody) {
      // Operasi tanpa requestBody: semua field (tingkat atas) tidak dikenal.
      if (isObj(value)) fields = Object.keys(value);
    } else if (isObj(value) || Array.isArray(value)) {
      const media = pickMedia(op.requestBody.content);
      const found = new Set<string>();
      if (media && media.media.schema !== undefined) unknownFields(doc, media.media.schema, value, '', found);
      fields = [...found];
    }
  }
  return { params, fields };
}

// ---------- File ----------

const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next.catch(() => {}));
  return next;
}

async function readFile(dir: string): Promise<GapsFile> {
  const file = gapsPath(dir);
  let data: unknown;
  try {
    data = await readJsonFile(file);
  } catch (err) {
    throw new AppError('INTERNAL', t('fileCorrupt', { file, error: errorMessage(err) }));
  }
  if (data === undefined) return { version: 1, nextId: 1, gaps: [] };
  const r = fileSchema.safeParse(data);
  if (!r.success) throw new AppError('INTERNAL', t('fileCorrupt', { file, error: r.error.issues[0]?.message ?? '' }));
  return r.data;
}

function update<T>(dir: string, fn: (data: GapsFile, now: string) => { value: T; changed: boolean }): Promise<T> {
  const file = gapsPath(dir);
  return withLock(path.resolve(file).toLowerCase(), async () => {
    const data = await readFile(dir);
    const out = fn(data, new Date().toISOString());
    if (out.changed) await writeJsonAtomic(file, data);
    return out.value;
  });
}

export interface GapInput {
  kind: GapKind;
  method: string;
  path: string;
  names?: string[];
  sample: string;
}

/**
 * Catat satu kejadian celah: digabung dengan celah yang jenis + method + path-nya sama (jumlah,
 * waktu terakhir, nama digabung). Celah yang diabaikan tetap dihitung tanpa dibuka lagi; celah yang
 * usulannya sudah ditutup tetapi muncul lagi dibuka kembali.
 */
export function recordGap(dir: string, input: GapInput): Promise<ApiGap> {
  const method = input.method.toUpperCase();
  const p = input.kind === 'no-route' ? normalizeGapPath(input.path) : input.path;
  return update(dir, (data, now) => {
    let g = data.gaps.find((x) => x.kind === input.kind && x.method === method && x.path === p);
    if (!g) {
      g = { id: `g${data.nextId++}`, kind: input.kind, method, path: p, names: [], sample: input.sample, count: 0, firstSeen: now, lastSeen: now, status: 'open' };
      data.gaps.push(g);
    }
    g.count++;
    g.lastSeen = now;
    g.sample = input.sample.slice(0, 500);
    const before = g.names.length;
    for (const n of input.names ?? []) if (!g.names.includes(n) && g.names.length < MAX_NAMES) g.names.push(n);
    if (g.status === 'resolved' || (g.status === 'proposed' && g.names.length > before)) g.status = 'open';
    if (data.gaps.length > MAX_GAPS) {
      data.gaps.sort((a, b) => a.lastSeen.localeCompare(b.lastSeen));
      data.gaps.splice(0, data.gaps.length - MAX_GAPS);
      data.gaps.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    }
    return { value: { ...g }, changed: true };
  });
}

export interface GapFilter {
  /** Default: open + proposed (yang masih perlu perhatian). 'all' = semua. */
  status?: GapStatus | 'all' | 'active';
}

const matches = (g: ApiGap, status: GapFilter['status'] = 'active') =>
  status === 'all' || (status === 'active' ? g.status === 'open' || g.status === 'proposed' : g.status === status);

export async function listGaps(dir: string, filter: GapFilter = {}): Promise<ApiGap[]> {
  return (await readFile(dir)).gaps.filter((g) => matches(g, filter.status));
}

/** Jumlah celah open (belum diajukan/diabaikan). File rusak/tidak ada = 0. */
export async function countOpenGaps(dir: string): Promise<number> {
  try {
    return (await readFile(dir)).gaps.filter((g) => g.status === 'open').length;
  } catch {
    return 0;
  }
}

export async function getGap(dir: string, id: string, protoId: string): Promise<ApiGap> {
  const g = (await readFile(dir)).gaps.find((x) => x.id === id);
  if (!g) throw new AppError('NOT_FOUND', t('gapNotFound', { gap: id, id: protoId }));
  return g;
}

export function parseGapStatus(v: unknown): GapStatus {
  if (typeof v === 'string' && (GAP_STATUSES as readonly string[]).includes(v)) return v as GapStatus;
  throw new AppError('BAD_REQUEST', t('badStatus', { choices: GAP_STATUSES.join(', ') }));
}

/** Ubah status celah (abaikan / buka lagi / tandai diajukan beserta komentar usulannya). */
export function setGapStatus(
  dir: string,
  id: string,
  protoId: string,
  status: GapStatus,
  proposal?: { spec: string; comment: string },
): Promise<ApiGap> {
  return update(dir, (data) => {
    const g = data.gaps.find((x) => x.id === id);
    if (!g) throw new AppError('NOT_FOUND', t('gapNotFound', { gap: id, id: protoId }));
    g.status = status;
    if (proposal) g.proposal = proposal;
    return { value: { ...g }, changed: true };
  });
}

/** Tandai celah yang diajukan lewat komentar `comment` di API Spec `spec` sebagai resolved. */
export function resolveGapsOf(dir: string, spec: string, comment: string): Promise<string[]> {
  return update(dir, (data) => {
    const ids: string[] = [];
    for (const g of data.gaps) {
      if (g.proposal?.spec === spec && g.proposal.comment === comment && g.status === 'proposed') {
        g.status = 'resolved';
        ids.push(g.id);
      }
    }
    return { value: ids, changed: ids.length > 0 };
  });
}

/** Kosongkan semua celah. */
export function clearGaps(dir: string): Promise<number> {
  return update(dir, (data) => {
    const n = data.gaps.length;
    data.gaps = [];
    return { value: n, changed: n > 0 };
  });
}

/** Label singkat celah untuk teks: "GET /produk/{id}/stok", "POST /produk: field diskon". */
export function gapLabel(g: Pick<ApiGap, 'method' | 'path' | 'names' | 'kind'>): string {
  const head = `${g.method} ${g.path}`;
  if (g.kind === 'unknown-param') return `${head} ?${g.names.join(', ?')}`;
  if (g.kind === 'unknown-field') return `${head} {${g.names.join(', ')}}`;
  return head;
}
