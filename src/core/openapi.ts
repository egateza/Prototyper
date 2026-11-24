/**
 * Utilitas kecil untuk membaca dokumen OpenAPI 3.x yang sudah diparse (objek JS): `$ref` lokal,
 * daftar operasi, pilihan respons & media type. Dipakai mock server (apimock.ts) dan generator
 * client (apiclient.ts). Hanya `$ref` di dokumen yang sama (`#/...`) yang didukung.
 */

import type { Manifest } from './manifest.js';

export type Obj = Record<string, unknown>;

// ---------- Konfigurasi mock server (apiSpec.mock di manifest) ----------

export const MOCK_DEFAULT_BASE = '/__api';

export interface MockConfig {
  basePath: string;
  delayMs: number;
}

/** Path dasar mock (juga ditulis ke client.js, tetap ada walau mock dimatikan). */
export function mockBasePath(m: Manifest): string {
  const o = typeof m.apiSpec?.mock === 'object' ? m.apiSpec.mock : {};
  return (o.basePath ?? MOCK_DEFAULT_BASE).replace(/\/+$/, '');
}

/**
 * Konfigurasi mock untuk prototype ini; null bila tidak punya spec atau `apiSpec.mock: false`.
 * Mock hanya dilayani server static (mode command belum).
 */
export function mockConfig(m: Manifest | null | undefined): MockConfig | null {
  const a = m?.apiSpec;
  if (!m || !a || a.mock === false) return null;
  return { basePath: mockBasePath(m), delayMs: typeof a.mock === 'object' ? (a.mock.delayMs ?? 0) : 0 };
}

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

/** Ambil target `$ref` lokal (`#/components/schemas/X`); undefined bila tidak ada. */
export function resolvePointer(doc: Obj, ref: string): unknown {
  if (!ref.startsWith('#')) return undefined;
  const parts = ref
    .slice(1)
    .split('/')
    .filter((p, i) => i > 0 || p !== '')
    .map((p) => decodeURIComponent(p).replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur: unknown = doc;
  for (const p of parts) {
    if (Array.isArray(cur)) cur = cur[Number(p)];
    else if (isObj(cur)) cur = cur[p];
    else return undefined;
  }
  return cur;
}

/** Ikuti rantai `$ref` sampai objek tanpa `$ref` (maks. 20 langkah agar siklus tidak macet). */
export function deref(doc: Obj, value: unknown): unknown {
  let cur = value;
  for (let i = 0; i < 20 && isObj(cur) && typeof cur.$ref === 'string'; i++) cur = resolvePointer(doc, cur.$ref);
  return cur;
}

/** Nama skema dari `$ref` ke `#/components/schemas/<nama>`; null untuk ref lain. */
export function schemaRefName(ref: unknown): string | null {
  if (typeof ref !== 'string') return null;
  const m = /^#\/components\/schemas\/([^/]+)$/.exec(ref);
  return m?.[1] ? decodeURIComponent(m[1]).replace(/~1/g, '/').replace(/~0/g, '~') : null;
}

export interface OpenApiParam {
  name: string;
  in: string;
  required: boolean;
  schema: unknown;
  description: string | null;
}

export interface OpenApiOperation {
  method: string;
  path: string;
  operationId: string | null;
  summary: string | null;
  description: string | null;
  deprecated: boolean;
  /** Parameter path-level digabung dengan parameter operasi (operasi menang). */
  params: OpenApiParam[];
  requestBody: Obj | null;
  responses: Obj;
}

/** Semua operasi di `paths`, urut sesuai dokumen. */
export function listOperations(doc: Obj): OpenApiOperation[] {
  const out: OpenApiOperation[] = [];
  const paths = isObj(doc.paths) ? doc.paths : {};
  for (const [p, rawItem] of Object.entries(paths)) {
    const item = deref(doc, rawItem);
    if (!isObj(item)) continue;
    const shared = Array.isArray(item.parameters) ? item.parameters : [];
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (!isObj(op)) continue;
      const own = Array.isArray(op.parameters) ? op.parameters : [];
      const params = new Map<string, OpenApiParam>();
      for (const raw of [...shared, ...own]) {
        const prm = deref(doc, raw);
        if (!isObj(prm) || typeof prm.name !== 'string' || typeof prm.in !== 'string') continue;
        params.set(`${prm.in}:${prm.name}`, {
          name: prm.name,
          in: prm.in,
          required: prm.required === true || prm.in === 'path',
          schema: prm.schema,
          description: typeof prm.description === 'string' ? prm.description : null,
        });
      }
      // Parameter path yang ada di template tapi tidak dideklarasikan tetap dianggap ada; urut
      // sesuai kemunculan di path (dipakai sebagai argumen posisi di client.js).
      const inPath = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1] ?? '');
      for (const name of inPath) {
        if (!params.has(`path:${name}`)) params.set(`path:${name}`, { name, in: 'path', required: true, schema: undefined, description: null });
      }
      const all = [...params.values()];
      const sorted = [
        ...all.filter((x) => x.in === 'path').sort((a, b) => inPath.indexOf(a.name) - inPath.indexOf(b.name)),
        ...all.filter((x) => x.in !== 'path'),
      ];
      const body = deref(doc, op.requestBody);
      out.push({
        method: method.toUpperCase(),
        path: p,
        operationId: typeof op.operationId === 'string' && op.operationId.trim() ? op.operationId : null,
        summary: typeof op.summary === 'string' && op.summary.trim() ? op.summary : null,
        description: typeof op.description === 'string' && op.description.trim() ? op.description : null,
        deprecated: op.deprecated === true,
        params: sorted,
        requestBody: isObj(body) ? body : null,
        responses: isObj(op.responses) ? op.responses : {},
      });
    }
  }
  return out;
}

/** Kode respons sukses yang dipakai default: 2xx terkecil, lalu `2XX`, lalu `default`. */
export function defaultResponseCode(responses: Obj): string | null {
  const keys = Object.keys(responses);
  const ok = keys.filter((k) => /^2\d\d$/.test(k)).sort();
  if (ok[0]) return ok[0];
  if (keys.some((k) => k.toUpperCase() === '2XX')) return keys.find((k) => k.toUpperCase() === '2XX') ?? null;
  if ('default' in responses) return 'default';
  return keys.filter((k) => /^\d\d\d$/.test(k)).sort()[0] ?? null;
}

/** Respons untuk kode tertentu: persis, lalu `4XX`, lalu `default`. */
export function responseFor(responses: Obj, code: number): { key: string; value: unknown } | null {
  const exact = String(code);
  if (exact in responses) return { key: exact, value: responses[exact] };
  const range = Object.keys(responses).find((k) => k.toUpperCase() === `${exact[0]}XX`);
  if (range) return { key: range, value: responses[range] };
  if ('default' in responses) return { key: 'default', value: responses.default };
  return null;
}

/** Pilih media type: JSON dulu (`application/json`, lalu `*+json`/`*json*`), lalu yang pertama. */
export function pickMedia(content: unknown): { type: string; media: Obj } | null {
  if (!isObj(content)) return null;
  const keys = Object.keys(content);
  const type =
    keys.find((k) => k.toLowerCase().split(';')[0]?.trim() === 'application/json') ??
    keys.find((k) => /json/i.test(k)) ??
    keys[0];
  if (!type) return null;
  const media = content[type];
  return { type, media: isObj(media) ? media : {} };
}
