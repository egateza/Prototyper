import { EventEmitter } from 'node:events';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { detectUnknown, type GapInput } from './apigaps.js';
import { readSpec, type MockConfig } from './apispec.js';
import { errorBody } from './errors.js';
import { defineMessages, getProcessLocale } from './i18n.js';
import {
  defaultResponseCode,
  deref,
  isObj,
  listOperations,
  pickMedia,
  responseFor,
  type Obj,
  type OpenApiOperation,
} from './openapi.js';

const t = defineMessages({
  id: {
    noSpec: 'Mock API tidak tersedia: {error}',
    noRoute: 'Tidak ada endpoint {method} {path} di spec "{id}".{similar} Semua endpoint: prototyper api show {id}',
    similar: ' Mungkin: {list}.',
    noMethod: 'Endpoint {path} tidak punya method {method} di spec (yang ada: {allow})',
    noExample: 'Contoh "{name}" tidak ada di respons {code}; dipakai contoh default',
    undocumented: 'Status {code} tidak didokumentasikan di spec untuk operasi ini',
  },
  en: {
    noSpec: 'Mock API unavailable: {error}',
    noRoute: 'No {method} {path} endpoint in the spec of "{id}".{similar} All endpoints: prototyper api show {id}',
    similar: ' Did you mean: {list}?',
    noMethod: 'Endpoint {path} has no {method} method in the spec (available: {allow})',
    noExample: 'Example "{name}" does not exist in the {code} response; the default example was used',
    undocumented: 'Status {code} is not documented in the spec for this operation',
  },
});
const lt = (key: Parameters<typeof t>[0], p?: Record<string, string | number>) => t.in(getProcessLocale(), key, p);

/**
 * Mock server API Spec: prototype static yang punya spec (API Spec, pemakai, atau spec sendiri)
 * menjawab request `<basePath>/…` dari contoh (`example`/`examples`) di spec, di origin yang sama
 * dengan halamannya (tanpa CORS). Path + method dicocokkan dengan `paths` di spec; contoh dan status
 * bisa dipilih lewat header `Prefer: example=<nama>, code=404, delay=500` atau query `__example`,
 * `__code`, `__delay`. Tanpa contoh, isi respons dibuat dari schema. Setiap request dicatat di
 * MockLog (ring buffer di memori daemon) untuk panel Web UI dan `prototyper api mock <id>`.
 */

// ---------- Log request mock ----------

export type MockMatch = 'ok' | 'no-route' | 'no-method' | 'no-spec';

export interface MockEntry {
  ts: string;
  method: string;
  /** Path setelah basePath, dengan query (tanpa parameter `__*`). */
  url: string;
  status: number;
  match: MockMatch;
  /** Path template di spec, mis. "/produk/{id}". */
  route: string | null;
  operationId: string | null;
  /** Nama contoh yang dipakai (examples), "example", "schema", atau null bila tanpa isi. */
  example: string | null;
  /** Peringatan: contoh/status yang diminta tidak ada di spec. */
  warning: string | null;
  /** Parameter query / field body (termasuk bersarang, "item[].catatan") yang tidak ada di spec; null bila semuanya dikenal. */
  unknown?: { params: string[]; fields: string[] } | null;
  /** Dijawab dari potongan spec usulan yang masih open (id komentar usulan di API Spec), bukan dari spec. */
  proposal?: string;
  ms: number;
}

/** Ring buffer request mock per prototype. Event 'entry' untuk streaming. */
export class MockLog extends EventEmitter {
  private readonly entries: MockEntry[] = [];

  constructor(private readonly max = 300) {
    super();
    this.setMaxListeners(0);
  }

  push(e: MockEntry): void {
    this.entries.push(e);
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
    this.emit('entry', e);
  }

  tail(n = 100): MockEntry[] {
    return n <= 0 ? [] : this.entries.slice(-n);
  }

  clear(): void {
    this.entries.length = 0;
    this.emit('clear');
  }
}

// ---------- Pencocokan path ----------

interface Route {
  path: string;
  re: RegExp;
  params: string[];
  ops: Map<string, OpenApiOperation>;
  /** Jumlah parameter (lebih sedikit = lebih spesifik). */
  rank: number;
  literal: number;
}

function compileRoutes(doc: Obj): Route[] {
  const byPath = new Map<string, Route>();
  for (const op of listOperations(doc)) {
    let r = byPath.get(op.path);
    if (!r) {
      const params: string[] = [];
      const src = op.path
        .replace(/\/+$/, '')
        .split(/(\{[^}]+\})/)
        .map((part) => {
          const m = /^\{([^}]+)\}$/.exec(part);
          if (m) {
            params.push(m[1] ?? '');
            return '([^/]+)';
          }
          return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        })
        .join('');
      r = {
        path: op.path,
        re: new RegExp(`^${src}/?$`),
        params,
        ops: new Map(),
        rank: params.length,
        literal: op.path.replace(/\{[^}]+\}/g, '').length,
      };
      byPath.set(op.path, r);
    }
    r.ops.set(op.method, op);
  }
  return [...byPath.values()].sort((a, b) => a.rank - b.rank || b.literal - a.literal);
}

export function matchRoute(doc: Obj, pathname: string): Route | null {
  const p = pathname || '/';
  return compileRoutes(doc).find((r) => r.re.test(p)) ?? null;
}

function levenshtein(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j] ?? 0;
      row[j] = Math.min(cur + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length] ?? 0;
}

/**
 * Endpoint yang paling mirip dengan path yang diminta (untuk pesan 404). Jarak dihitung per segmen:
 * segmen `{param}` cocok dengan apa pun, segmen lain memakai jarak edit, segmen yang kurang/lebih
 * dihitung sepanjang segmennya. Method yang sama sedikit diutamakan. Maks. `limit`.
 */
export function similarEndpoints(doc: Obj, method: string, pathname: string, limit = 5): string[] {
  const want = pathname.toLowerCase().split('/').filter(Boolean);
  const wantLen = want.join('/').length;
  const scored = listOperations(doc).map((op) => {
    const segs = op.path.toLowerCase().split('/').filter(Boolean);
    let cost = 0;
    for (let i = 0; i < Math.max(segs.length, want.length); i++) {
      const a = segs[i];
      const b = want[i];
      if (a === undefined) cost += b?.length ?? 0;
      else if (b === undefined) cost += /^\{.*\}$/.test(a) ? 2 : a.length;
      else if (!/^\{.*\}$/.test(a)) cost += levenshtein(a, b);
    }
    return { label: `${op.method} ${op.path}`, cost, rank: cost + (op.method === method ? 0 : 0.5) };
  });
  const max = Math.max(3, Math.ceil(wantLen * 0.5));
  return scored
    .filter((s) => s.cost <= max)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((s) => s.label);
}

// ---------- Preferensi (Prefer / query) ----------

export interface MockPrefs {
  code: number | null;
  example: string | null;
  delay: number | null;
}

/** Baca `Prefer: code=404, example=kosong, delay=500` dan query `__code`/`__example`/`__delay` (query menang). */
export function parsePrefs(prefer: string | string[] | undefined, query: URLSearchParams): MockPrefs {
  const out: MockPrefs = { code: null, example: null, delay: null };
  const header = Array.isArray(prefer) ? prefer.join(',') : (prefer ?? '');
  const raw: Record<string, string> = {};
  for (const token of header.split(/[,;]/)) {
    const m = /^\s*([A-Za-z_-]+)\s*=\s*(?:"([^"]*)"|([^\s]*))\s*$/.exec(token);
    if (m?.[1]) raw[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  for (const k of ['code', 'example', 'delay']) {
    const q = query.get(`__${k}`);
    if (q !== null) raw[k] = q;
  }
  const code = Number(raw.code);
  if (raw.code && Number.isInteger(code) && code >= 100 && code <= 599) out.code = code;
  if (raw.example) out.example = raw.example;
  const delay = Number(raw.delay);
  if (raw.delay && Number.isFinite(delay) && delay >= 0) out.delay = Math.min(delay, 30_000);
  return out;
}

// ---------- Isi respons ----------

const FORMAT_SAMPLES: Record<string, string> = {
  'date-time': '2026-01-01T09:00:00Z',
  date: '2026-01-01',
  time: '09:00:00',
  email: 'nama@contoh.id',
  uri: 'https://contoh.id',
  url: 'https://contoh.id',
  uuid: '00000000-0000-4000-8000-000000000000',
  hostname: 'contoh.id',
  ipv4: '192.0.2.1',
};

/** Contoh nilai dari schema (dipakai bila spec tidak punya example). */
export function sampleFromSchema(doc: Obj, schema: unknown, depth = 0): unknown {
  const s = deref(doc, schema);
  if (!isObj(s) || depth > 8) return null;
  if ('example' in s) return s.example;
  if (Array.isArray(s.examples) && s.examples.length) return s.examples[0];
  if ('default' in s) return s.default;
  if ('const' in s) return s.const;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum[0];
  if (Array.isArray(s.allOf) && s.allOf.length) {
    const parts = s.allOf.map((x) => sampleFromSchema(doc, x, depth + 1));
    return parts.every(isObj) ? Object.assign({}, ...parts) : (parts[0] ?? null);
  }
  for (const key of ['oneOf', 'anyOf'] as const) {
    const list = s[key];
    if (Array.isArray(list) && list.length) return sampleFromSchema(doc, list[0], depth + 1);
  }
  const type = Array.isArray(s.type) ? s.type.find((x) => x !== 'null') : s.type;
  switch (type) {
    case 'string':
      return (typeof s.format === 'string' && FORMAT_SAMPLES[s.format]) || 'string';
    case 'integer':
    case 'number':
      return typeof s.minimum === 'number' ? s.minimum : 0;
    case 'boolean':
      return true;
    case 'null':
      return null;
    case 'array':
      return s.items === undefined ? [] : [sampleFromSchema(doc, s.items, depth + 1)];
    default: {
      if (type !== 'object' && !isObj(s.properties)) return null;
      const out: Obj = {};
      for (const [k, v] of Object.entries(isObj(s.properties) ? s.properties : {})) out[k] = sampleFromSchema(doc, v, depth + 1);
      return out;
    }
  }
}

export interface MockResult {
  status: number;
  contentType: string | null;
  body: string;
  example: string | null;
  warning: string | null;
}

/** Bentuk respons mock untuk satu operasi sesuai preferensi. */
export function buildMockResponse(doc: Obj, op: OpenApiOperation, prefs: MockPrefs): MockResult {
  let status: number;
  let key: string | null;
  let warning: string | null = null;
  if (prefs.code !== null) {
    status = prefs.code;
    const r = responseFor(op.responses, prefs.code);
    key = r?.key ?? null;
    if (!r) warning = lt('undocumented', { code: prefs.code });
  } else {
    key = defaultResponseCode(op.responses);
    status = key && /^\d\d\d$/.test(key) ? Number(key) : key && /^\dXX$/i.test(key) ? Number(key[0]) * 100 : 200;
  }
  const res = key ? deref(doc, op.responses[key]) : null;
  const media = isObj(res) ? pickMedia(res.content) : null;
  if (!media || status === 204 || status === 304) return { status, contentType: null, body: '', example: null, warning };

  let value: unknown;
  let example: string | null = null;
  const examples = isObj(media.media.examples) ? media.media.examples : {};
  if (prefs.example) {
    const ex = deref(doc, examples[prefs.example]);
    if (isObj(ex) && 'value' in ex) {
      value = ex.value;
      example = prefs.example;
    } else {
      warning = lt('noExample', { name: prefs.example, code: key ?? status });
    }
  }
  if (example === null) {
    if ('example' in media.media) {
      value = media.media.example;
      example = 'example';
    } else {
      const first = Object.entries(examples).find(([, ex]) => {
        const e = deref(doc, ex);
        return isObj(e) && 'value' in e;
      });
      if (first) {
        value = (deref(doc, first[1]) as Obj).value;
        example = first[0];
      } else {
        value = sampleFromSchema(doc, media.media.schema);
        example = 'schema';
      }
    }
  }
  const type = media.type.includes('*') ? 'application/json' : media.type;
  const json = /json/i.test(type);
  const body = json ? JSON.stringify(value ?? null) : typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return { status, contentType: /charset/i.test(type) ? type : `${type}; charset=utf-8`, body, example, warning };
}

// ---------- Mock sementara dari usulan ----------

/** Potongan spec di usulan yang masih open (apiproposals.ts `proposalDrafts`). */
export interface ProposalDraft {
  /** Id komentar usulan di API Spec. */
  comment: string;
  /** `{ paths, components? }` */
  draft: Obj;
}

/** Bagian `components` yang digabung per nama dari potongan usulan. */
const DRAFT_COMPONENTS = ['schemas', 'responses', 'parameters', 'requestBodies', 'examples', 'headers'] as const;

/**
 * Gabungkan potongan spec usulan ke dokumen spec: operasi di potongan menimpa operasi dengan path +
 * method yang sama (atau menambah yang baru), komponen ditimpa per nama. Usulan yang lebih baru
 * menang. Mengembalikan dokumen baru + asal tiap operasi usulan ("GET /path" → id komentar).
 */
export function mergeDrafts(doc: Obj, drafts: ProposalDraft[]): { doc: Obj; from: Map<string, string> } {
  const from = new Map<string, string>();
  if (!drafts.length) return { doc, from };
  const paths: Obj = { ...(isObj(doc.paths) ? doc.paths : {}) };
  const comps: Obj = { ...(isObj(doc.components) ? doc.components : {}) };
  for (const d of drafts) {
    const dp = isObj(d.draft.paths) ? d.draft.paths : {};
    for (const [p, rawItem] of Object.entries(dp)) {
      if (!isObj(rawItem)) continue;
      const cur = deref(doc, paths[p]);
      paths[p] = { ...(isObj(cur) ? cur : {}), ...rawItem };
      for (const m of Object.keys(rawItem)) if (isObj(rawItem[m]) && m !== 'parameters') from.set(`${m.toUpperCase()} ${p}`, d.comment);
    }
    const dc = isObj(d.draft.components) ? d.draft.components : {};
    for (const key of DRAFT_COMPONENTS) {
      if (!isObj(dc[key])) continue;
      comps[key] = { ...(isObj(comps[key]) ? comps[key] : {}), ...dc[key] };
    }
  }
  return { doc: { ...doc, paths, components: comps }, from };
}

// ---------- Route di server static ----------

export interface MockServerOptions {
  /** Id prototype (untuk pesan error). */
  id: string;
  config: MockConfig;
  /** Folder prototype. */
  dir: string;
  /** File spec relatif ke folder prototype; dipanggil tiap request (spec bisa berubah/disinkron). */
  specFile: () => Promise<string | null>;
  log: MockLog;
  /** Dipanggil untuk request yang tidak cocok dengan spec (dicatat ke api-gaps.json, lihat apigaps.ts). */
  onGap?: (gap: GapInput) => void;
  /** Potongan spec dari usulan prototype ini yang masih open: dijawab mock sebelum spec diubah. */
  drafts?: () => Promise<ProposalDraft[]>;
}

/** Konfigurasi mock untuk halaman di server prototype (basePath, delayMs). */
export const MOCK_INFO_PATH = '/__prototyper/api-mock.json';

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Daftarkan route mock `<basePath>` dan `<basePath>/*` (semua method) di server static prototype. */
export async function registerMock(server: FastifyInstance, opts: MockServerOptions): Promise<void> {
  const base = opts.config.basePath;
  // Halaman docs API Spec membaca ini untuk tombol "Coba" (tidak ada = mock mati / Prototyper lama).
  server.get(MOCK_INFO_PATH, async (_req, reply) =>
    reply.header('Cache-Control', 'no-store').send({ basePath: base, delayMs: opts.config.delayMs }),
  );
  await server.register(async (inst) => {
    // Isi request apa pun diterima apa adanya (mock tidak memvalidasi body; JSON rusak tidak 400).
    inst.removeAllContentTypeParsers();
    inst.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    const handler = (req: FastifyRequest, reply: FastifyReply) => handle(req, reply, opts);
    inst.all(base, handler);
    inst.all(`${base}/*`, handler);
  });
}

async function handle(req: FastifyRequest, reply: FastifyReply, opts: MockServerOptions): Promise<void> {
  const started = Date.now();
  const base = opts.config.basePath;
  const full = new URL(req.url, 'http://mock.local');
  const query = full.searchParams;
  const prefs = parsePrefs(req.headers.prefer, query);
  for (const k of [...query.keys()]) if (k.startsWith('__')) query.delete(k);
  let rest = full.pathname.slice(base.length) || '/';
  try {
    rest = decodeURIComponent(rest);
  } catch {
    /* biarkan apa adanya */
  }
  const qs = query.toString();
  const entry: MockEntry = {
    ts: new Date().toISOString(),
    method: req.method,
    url: rest + (qs ? `?${qs}` : ''),
    status: 0,
    match: 'ok',
    route: null,
    operationId: null,
    example: null,
    warning: null,
    ms: 0,
  };
  const finish = () => {
    entry.status = reply.statusCode;
    entry.ms = Date.now() - started;
    opts.log.push(entry);
  };
  reply.header('Cache-Control', 'no-store').header('X-Prototyper-Mock', '1');

  const file = await opts.specFile();
  const r = file ? await readSpec(opts.dir, file) : null;
  if (!r?.doc) {
    entry.match = 'no-spec';
    reply.code(503).send(errorBody('NOT_FOUND', lt('noSpec', { error: r?.error ?? 'spec' })));
    return finish();
  }
  const drafts = opts.drafts ? await opts.drafts().catch(() => []) : [];
  const merged = mergeDrafts(r.doc, drafts);
  const doc = merged.doc;
  const route = matchRoute(doc, rest);
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  const op = route?.ops.get(method) ?? null;
  if (!route || !op) {
    entry.match = route ? 'no-method' : 'no-route';
    entry.route = route?.path ?? null;
    opts.onGap?.({ kind: entry.match, method: req.method, path: route?.path ?? rest, sample: entry.url });
    if (route) {
      const allow = [...route.ops.keys()].join(', ');
      reply.code(405).header('Allow', allow).send(errorBody('BAD_REQUEST', lt('noMethod', { path: route.path, method: req.method, allow })));
    } else {
      const near = similarEndpoints(doc, method, rest);
      const similar = near.length ? lt('similar', { list: near.join(', ') }) : '';
      reply.code(404).send(errorBody('NOT_FOUND', lt('noRoute', { method: req.method, path: rest, id: opts.id, similar }), near));
    }
    return finish();
  }
  entry.route = route.path;
  entry.operationId = op.operationId;
  // Operasi dari usulan yang masih open: jawaban sementara, bukan celah baru.
  const proposal = merged.from.get(`${method} ${route.path}`);
  if (proposal) {
    entry.proposal = proposal;
    reply.header('X-Prototyper-Mock', 'proposal').header('X-Prototyper-Proposal', proposal);
  }
  const unknown = detectUnknown(doc, op, { query, contentType: req.headers['content-type'], body: req.body });
  if (unknown.params.length || unknown.fields.length) {
    entry.unknown = unknown;
    const base = { method: req.method, path: route.path, sample: entry.url };
    if (!proposal && unknown.params.length) opts.onGap?.({ ...base, kind: 'unknown-param', names: unknown.params });
    if (!proposal && unknown.fields.length) opts.onGap?.({ ...base, kind: 'unknown-field', names: unknown.fields });
  }
  const res = buildMockResponse(doc, op, prefs);
  entry.example = res.example;
  entry.warning = res.warning;
  const wait = prefs.delay ?? opts.config.delayMs;
  if (wait > 0) await delay(wait);
  reply.code(res.status);
  if (op.operationId) reply.header('X-Prototyper-Operation', op.operationId);
  if (res.example) reply.header('X-Prototyper-Example', encodeURIComponent(res.example));
  if (res.contentType) reply.type(res.contentType);
  reply.send(res.contentType ? res.body : undefined);
  return finish();
}
