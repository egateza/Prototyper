import { defineMessages, type Locale } from './i18n.js';
import { deref, isObj, listOperations, pickMedia, schemaRefName, type Obj, type OpenApiOperation } from './openapi.js';

/**
 * Perbedaan dua versi spec OpenAPI dari sudut pandang **prototype pemakai** (ROADMAP #6 tahap D):
 * salinan lama di pemakai vs spec terbaru di API Spec. Setiap perubahan diberi tingkat:
 *
 * - `breaking`: kode/tampilan pemakai yang memakai bagian itu kemungkinan rusak (endpoint atau field
 *   respons dihapus, tipe berubah, parameter/field request baru yang wajib, respons sukses hilang).
 * - `warning`: masih jalan tetapi perlu dicek (endpoint `deprecated`, nilai enum respons baru,
 *   field respons tidak lagi wajib, field/parameter request dihapus).
 * - `safe`: tambahan yang tidak memengaruhi pemakai lama (endpoint/field respons baru, dst.).
 *
 * Hanya `$ref` lokal; skema dibandingkan rekursif (allOf digabung, oneOf/anyOf: properti digabung
 * sebagai opsional) sampai kedalaman terbatas.
 */

export type ChangeSeverity = 'breaking' | 'warning' | 'safe';

export const CHANGE_KINDS = [
  'operation-added',
  'operation-removed',
  'operation-deprecated',
  'param-added',
  'param-removed',
  'param-required',
  'body-added',
  'body-removed',
  'response-added',
  'response-removed',
  'field-added',
  'field-removed',
  'field-required',
  'field-optional',
  'type-changed',
  'enum-added',
  'enum-removed',
] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export interface SpecChange {
  kind: ChangeKind;
  severity: ChangeSeverity;
  method: string;
  path: string;
  operationId: string | null;
  /** Bagian operasi: "request", "response 200", "query", "path", "header", "cookie"; null = operasi itu sendiri. */
  where: string | null;
  /** Nama field (mis. "item[].harga"), parameter, atau kode status; null bila tidak ada. */
  name: string | null;
  /** Nilai lama/baru untuk tipe ("integer" → "string") atau nilai enum. */
  from?: string;
  to?: string;
}

export interface SpecDiff {
  fromVersion: string | null;
  toVersion: string | null;
  changes: SpecChange[];
  counts: Record<ChangeSeverity, number>;
  /** Perubahan melebihi batas dan dipotong. */
  truncated: boolean;
}

export const MAX_CHANGES = 400;
const MAX_DEPTH = 10;

/** Kunci operasi yang tahan ganti nama parameter path: "GET /produk/{}". */
export const opKey = (method: string, p: string): string => `${method.toUpperCase()} ${p.replace(/\{[^}]*\}/g, '{}')}`;

const versionOf = (doc: Obj): string | null => {
  const v = isObj(doc.info) ? doc.info.version : null;
  return typeof v === 'string' && v.trim() ? v : typeof v === 'number' ? String(v) : null;
};

// ---------- Skema ----------

interface Flat {
  /** Tipe tanpa null, mis. "integer", "string", "object", "array", "string | integer"; "" bila tidak diketahui. */
  type: string;
  nullable: boolean;
  props: Map<string, unknown> | null;
  required: Set<string>;
  enum: string[] | null;
  items: unknown;
  /** Nama skema `$ref` paling luar (penjaga siklus). */
  ref: string | null;
}

const enumKey = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

function flatten(doc: Obj, raw: unknown, depth = 0): Flat {
  const ref = isObj(raw) ? schemaRefName(raw.$ref) : null;
  const s = deref(doc, raw);
  const out: Flat = { type: '', nullable: false, props: null, required: new Set(), enum: null, items: undefined, ref };
  if (!isObj(s) || depth > MAX_DEPTH) return out;
  const types = new Set<string>();
  const addProps = (src: Obj, required: boolean) => {
    if (isObj(src.properties)) {
      out.props ??= new Map();
      for (const [k, v] of Object.entries(src.properties)) if (!out.props.has(k)) out.props.set(k, v);
    }
    if (required && Array.isArray(src.required)) for (const r of src.required) if (typeof r === 'string') out.required.add(r);
  };
  const absorb = (part: Flat, required: boolean) => {
    if (part.type) for (const x of part.type.split(' | ')) types.add(x);
    if (part.nullable) out.nullable = true;
    if (part.props) {
      out.props ??= new Map();
      for (const [k, v] of part.props) if (!out.props.has(k)) out.props.set(k, v);
    }
    if (required) for (const r of part.required) out.required.add(r);
    if (part.enum && !out.enum) out.enum = part.enum;
    if (part.items !== undefined && out.items === undefined) out.items = part.items;
  };

  const t = s.type;
  for (const x of Array.isArray(t) ? t : t === undefined ? [] : [t]) {
    if (x === 'null') out.nullable = true;
    else if (typeof x === 'string') types.add(x);
  }
  if (s.nullable === true) out.nullable = true;
  addProps(s, true);
  if (Array.isArray(s.enum)) {
    out.enum = s.enum.filter((v) => v !== null).map(enumKey);
    if (s.enum.includes(null)) out.nullable = true;
  }
  if (s.items !== undefined) out.items = s.items;
  if (Array.isArray(s.allOf)) for (const x of s.allOf) absorb(flatten(doc, x, depth + 1), true);
  for (const key of ['oneOf', 'anyOf'] as const) {
    const list = s[key];
    if (!Array.isArray(list)) continue;
    for (const x of list) {
      const part = flatten(doc, x, depth + 1);
      if (!part.type && !part.props && part.nullable) out.nullable = true; // { type: 'null' }
      absorb(part, false);
    }
  }
  if (!types.size) {
    if (out.props) types.add('object');
    else if (out.items !== undefined) types.add('array');
  }
  // "integer" adalah bagian dari "number": gabungan keduanya cukup ditulis "number".
  if (types.has('integer') && types.has('number')) types.delete('integer');
  out.type = [...types].sort().join(' | ');
  return out;
}

const typeLabel = (f: Flat) => (f.type ? `${f.type}${f.nullable ? ' | null' : ''}` : f.nullable ? 'null' : '');

type Dir = 'request' | 'response';

interface Ctx {
  oldDoc: Obj;
  newDoc: Obj;
  op: { method: string; path: string; operationId: string | null };
  where: string;
  dir: Dir;
  push: (c: Omit<SpecChange, 'method' | 'path' | 'operationId'>) => void;
}

const join = (prefix: string, name: string) => (prefix ? `${prefix}.${name}` : name);
/** Field di akar array ditulis tanpa "[]." agar mudah dibaca ("stok", bukan "[].stok"). */
const display = (name: string) => name.replace(/^\[\]\.?/, '') || name;

function compareSchema(ctx: Ctx, a: unknown, b: unknown, name: string, seen: Set<string>, depth: number): void {
  if (depth > MAX_DEPTH) return;
  const fa = flatten(ctx.oldDoc, a);
  const fb = flatten(ctx.newDoc, b);
  // Skema yang sama-sama dirujuk lewat $ref yang sedang dibandingkan di atasnya: hentikan (siklus).
  if (fa.ref && fb.ref) {
    const key = `${fa.ref}|${fb.ref}`;
    if (seen.has(key)) return;
    seen = new Set(seen).add(key);
  }
  const field = display(name);
  const push = (kind: ChangeKind, severity: ChangeSeverity, extra: Partial<SpecChange> = {}) =>
    ctx.push({ kind, severity, where: ctx.where, name: field || null, ...extra });

  if (fa.type && fb.type && fa.type !== fb.type) {
    // Tipe berubah total: field di bawahnya tidak dibandingkan lagi.
    push('type-changed', 'breaking', { from: typeLabel(fa), to: typeLabel(fb) });
    return;
  }
  if (fa.nullable !== fb.nullable && (fa.type || fb.type)) {
    // Respons yang kini boleh null bisa merusak tampilan; request yang tidak lagi menerima null juga.
    const breaking = ctx.dir === 'response' ? fb.nullable : !fb.nullable;
    push('type-changed', breaking ? 'breaking' : 'safe', { from: typeLabel(fa), to: typeLabel(fb) });
  }

  if (fa.enum && fb.enum) {
    const before = new Set(fa.enum);
    const after = new Set(fb.enum);
    for (const v of fb.enum) if (!before.has(v)) push('enum-added', ctx.dir === 'response' ? 'warning' : 'safe', { to: v });
    for (const v of fa.enum) if (!after.has(v)) push('enum-removed', ctx.dir === 'request' ? 'breaking' : 'safe', { from: v });
  }

  if (fa.props && fb.props) {
    for (const [k, va] of fa.props) {
      const child = join(name, k);
      if (!fb.props.has(k)) {
        ctx.push({ kind: 'field-removed', severity: ctx.dir === 'response' ? 'breaking' : 'warning', where: ctx.where, name: display(child) });
        continue;
      }
      const reqA = fa.required.has(k);
      const reqB = fb.required.has(k);
      if (!reqA && reqB && ctx.dir === 'request') ctx.push({ kind: 'field-required', severity: 'breaking', where: ctx.where, name: display(child) });
      if (reqA && !reqB && ctx.dir === 'response') ctx.push({ kind: 'field-optional', severity: 'warning', where: ctx.where, name: display(child) });
      compareSchema(ctx, va, fb.props.get(k), child, seen, depth + 1);
    }
    for (const k of fb.props.keys()) {
      if (fa.props.has(k)) continue;
      const required = fb.required.has(k);
      ctx.push({
        kind: 'field-added',
        severity: ctx.dir === 'request' && required ? 'breaking' : 'safe',
        where: ctx.where,
        name: display(join(name, k)),
        ...(required && ctx.dir === 'request' ? { to: 'required' } : {}),
      });
    }
  }

  if (fa.items !== undefined && fb.items !== undefined) compareSchema(ctx, fa.items, fb.items, `${name}[]`, seen, depth + 1);
}

// ---------- Operasi ----------

const jsonSchema = (doc: Obj, content: unknown): unknown => {
  const m = pickMedia(deref(doc, content));
  return m ? m.media.schema : undefined;
};

function compareOperation(oldDoc: Obj, newDoc: Obj, a: OpenApiOperation, b: OpenApiOperation, out: SpecChange[]): void {
  const op = { method: b.method, path: b.path, operationId: b.operationId ?? a.operationId };
  const push = (c: Omit<SpecChange, 'method' | 'path' | 'operationId'>) => out.push({ ...op, ...c });
  const ctx = (where: string, dir: Dir): Ctx => ({ oldDoc, newDoc, op, where, dir, push });

  if (!a.deprecated && b.deprecated) push({ kind: 'operation-deprecated', severity: 'warning', where: null, name: null });

  // Parameter path dicocokkan menurut urutan (nama boleh berganti); lainnya menurut in + nama.
  const keyOf = (prm: OpenApiOperation['params'][number], list: OpenApiOperation['params']) =>
    prm.in === 'path' ? `path#${list.filter((x) => x.in === 'path').indexOf(prm)}` : `${prm.in}:${prm.name}`;
  const pa = new Map(a.params.map((x) => [keyOf(x, a.params), x]));
  const pb = new Map(b.params.map((x) => [keyOf(x, b.params), x]));
  for (const [k, x] of pa) {
    const y = pb.get(k);
    if (!y) {
      if (x.in !== 'path') push({ kind: 'param-removed', severity: 'warning', where: x.in, name: x.name });
      continue;
    }
    if (!x.required && y.required) push({ kind: 'param-required', severity: 'breaking', where: y.in, name: y.name });
    if (x.schema !== undefined && y.schema !== undefined) compareSchema(ctx(y.in, 'request'), x.schema, y.schema, y.name, new Set(), 0);
  }
  for (const [k, y] of pb) {
    if (pa.has(k) || y.in === 'path') continue;
    push({ kind: 'param-added', severity: y.required ? 'breaking' : 'safe', where: y.in, name: y.name, ...(y.required ? { to: 'required' } : {}) });
  }

  // Body request.
  if (!a.requestBody && b.requestBody) {
    const required = b.requestBody.required === true;
    push({ kind: 'body-added', severity: required ? 'breaking' : 'safe', where: 'request', name: null, ...(required ? { to: 'required' } : {}) });
  } else if (a.requestBody && !b.requestBody) {
    push({ kind: 'body-removed', severity: 'warning', where: 'request', name: null });
  } else if (a.requestBody && b.requestBody) {
    const sa = jsonSchema(oldDoc, a.requestBody.content);
    const sb = jsonSchema(newDoc, b.requestBody.content);
    if (sa !== undefined && sb !== undefined) compareSchema(ctx('request', 'request'), sa, sb, '', new Set(), 0);
  }

  // Respons per kode status.
  const isSuccess = (code: string) => /^2/.test(code);
  for (const code of Object.keys(a.responses)) {
    if (!(code in b.responses)) {
      push({ kind: 'response-removed', severity: isSuccess(code) ? 'breaking' : 'safe', where: null, name: code });
      continue;
    }
    const ra = deref(oldDoc, a.responses[code]);
    const rb = deref(newDoc, b.responses[code]);
    const sa = isObj(ra) ? jsonSchema(oldDoc, ra.content) : undefined;
    const sb = isObj(rb) ? jsonSchema(newDoc, rb.content) : undefined;
    if (sa !== undefined && sb !== undefined) compareSchema(ctx(`response ${code}`, 'response'), sa, sb, '', new Set(), 0);
    else if (sa !== undefined && sb === undefined && isSuccess(code)) push({ kind: 'body-removed', severity: 'breaking', where: `response ${code}`, name: null });
  }
  for (const code of Object.keys(b.responses)) {
    if (!(code in a.responses)) push({ kind: 'response-added', severity: isSuccess(code) ? 'warning' : 'safe', where: null, name: code });
  }
}

/** Bandingkan spec lama (salinan pemakai) dengan spec baru. Tidak melempar untuk struktur aneh. */
export function diffSpecs(oldDoc: Obj, newDoc: Obj): SpecDiff {
  const changes: SpecChange[] = [];
  const before = new Map(listOperations(oldDoc).map((o) => [opKey(o.method, o.path), o]));
  const after = new Map(listOperations(newDoc).map((o) => [opKey(o.method, o.path), o]));
  for (const [k, a] of before) {
    const b = after.get(k);
    if (!b) changes.push({ kind: 'operation-removed', severity: 'breaking', method: a.method, path: a.path, operationId: a.operationId, where: null, name: null });
    else compareOperation(oldDoc, newDoc, a, b, changes);
  }
  for (const [k, b] of after) {
    if (!before.has(k)) changes.push({ kind: 'operation-added', severity: 'safe', method: b.method, path: b.path, operationId: b.operationId, where: null, name: null });
  }
  // Breaking dulu agar yang penting tidak terpotong.
  const rank: Record<ChangeSeverity, number> = { breaking: 0, warning: 1, safe: 2 };
  const sorted = changes.map((c, i) => ({ c, i })).sort((x, y) => rank[x.c.severity] - rank[y.c.severity] || x.i - y.i).map((x) => x.c);
  const counts: Record<ChangeSeverity, number> = { breaking: 0, warning: 0, safe: 0 };
  for (const c of sorted) counts[c.severity]++;
  return {
    fromVersion: versionOf(oldDoc),
    toVersion: versionOf(newDoc),
    changes: sorted.slice(0, MAX_CHANGES),
    counts,
    truncated: sorted.length > MAX_CHANGES,
  };
}

// ---------- Teks ----------

const t = defineMessages({
  id: {
    'operation-added': 'endpoint baru',
    'operation-removed': 'endpoint dihapus',
    'operation-deprecated': 'endpoint ditandai usang (deprecated)',
    'param-added': 'parameter {where} `{name}` baru',
    'param-addedRequired': 'parameter {where} `{name}` baru dan wajib',
    'param-removed': 'parameter {where} `{name}` dihapus',
    'param-required': 'parameter {where} `{name}` sekarang wajib',
    'body-added': 'body request baru',
    'body-addedRequired': 'body request baru dan wajib',
    'body-removed': '{where}: isi dihapus',
    'response-added': 'respons {name} baru',
    'response-removed': 'respons {name} dihapus',
    'field-added': '{where}: field `{name}` baru',
    'field-addedRequired': '{where}: field `{name}` baru dan wajib',
    'field-removed': '{where}: field `{name}` dihapus',
    'field-required': '{where}: field `{name}` sekarang wajib',
    'field-optional': '{where}: field `{name}` tidak lagi selalu ada',
    'type-changed': '{where}: tipe `{name}` berubah {from} → {to}',
    'type-changedRoot': '{where}: tipe berubah {from} → {to}',
    'enum-added': '{where}: `{name}` punya nilai baru `{to}`',
    'enum-removed': '{where}: nilai `{from}` di `{name}` dihapus',
    request: 'request',
    response: 'respons {code}',
    body: 'isi',
    breaking: 'breaking',
    warning: 'perlu dicek',
    safe: 'aman',
  },
  en: {
    'operation-added': 'new endpoint',
    'operation-removed': 'endpoint removed',
    'operation-deprecated': 'endpoint marked deprecated',
    'param-added': 'new {where} parameter `{name}`',
    'param-addedRequired': 'new required {where} parameter `{name}`',
    'param-removed': '{where} parameter `{name}` removed',
    'param-required': '{where} parameter `{name}` is now required',
    'body-added': 'new request body',
    'body-addedRequired': 'new required request body',
    'body-removed': '{where}: body removed',
    'response-added': 'new {name} response',
    'response-removed': '{name} response removed',
    'field-added': '{where}: new field `{name}`',
    'field-addedRequired': '{where}: new required field `{name}`',
    'field-removed': '{where}: field `{name}` removed',
    'field-required': '{where}: field `{name}` is now required',
    'field-optional': '{where}: field `{name}` is no longer always present',
    'type-changed': '{where}: type of `{name}` changed {from} → {to}',
    'type-changedRoot': '{where}: type changed {from} → {to}',
    'enum-added': '{where}: `{name}` has a new value `{to}`',
    'enum-removed': '{where}: value `{from}` of `{name}` removed',
    request: 'request',
    response: '{code} response',
    body: 'body',
    breaking: 'breaking',
    warning: 'check',
    safe: 'safe',
  },
});

export const severityLabel = (s: ChangeSeverity, locale?: Locale): string => (locale ? t.in(locale, s) : t(s));

/** Kalimat pendek untuk satu perubahan (tanpa method + path). */
export function describeChange(c: SpecChange, locale?: Locale): string {
  const tr = (key: Parameters<typeof t>[0], p?: Record<string, string>) => (locale ? t.in(locale, key, p) : t(key, p));
  const where = !c.where
    ? ''
    : c.where === 'request'
      ? tr('request')
      : c.where.startsWith('response ')
        ? tr('response', { code: c.where.slice(9) })
        : c.where;
  const p = { where, name: c.name ?? tr('body'), from: c.from ?? '', to: c.to ?? '' };
  if (c.kind === 'type-changed' && !c.name) return tr('type-changedRoot', p);
  if (c.kind === 'enum-added' || c.kind === 'enum-removed') p.name = c.name ?? tr('body');
  if ((c.kind === 'param-added' || c.kind === 'body-added' || c.kind === 'field-added') && c.to === 'required') {
    return tr(`${c.kind}Required` as Parameters<typeof t>[0], p);
  }
  return tr(c.kind, p);
}

/** "GET /produk: respons 200: field `stok` dihapus". */
export function describeChangeLine(c: SpecChange, locale?: Locale): string {
  return `${c.method} ${c.path}: ${describeChange(c, locale)}`;
}
