import { getGap, gapLabel, resolveGapsOf, setGapStatus, type ApiGap } from './apigaps.js';
import { matchRoute } from './apimock.js';
import { apiSpecFile, isApiSpec, prototypeSpec, readSpec, requireSpec, requireValid, type Valid } from './apispec.js';
import {
  addComment,
  getComment,
  listComments,
  replyComment,
  type Comment,
  type CommentProposal,
  type CommentStatus,
  type Source,
} from './comments.js';
import { AppError } from './errors.js';
import { defineMessages, getProcessLocale } from './i18n.js';
import { HTTP_METHODS, isObj, listOperations, schemaRefName, type Obj, type OpenApiOperation } from './openapi.js';
import type { Registry } from './registry.js';

/** Pesan untuk peminta (bahasa request / CLI). */
const t = defineMessages({
  id: {
    notConsumer: '"{id}" tidak memakai API Spec bersama. Pasang dulu: prototyper api use {id} <api-spec>',
    isSource: '"{id}" adalah API Spec; ubah spec-nya langsung. Usulan diajukan dari prototype pemakai.',
    isLocal: '"{id}" memakai spec sendiri ({file}); tambahkan perubahan langsung di file itu.',
    textRequired: 'Isi usulan wajib diisi (atau pakai --gap untuk mengajukan celah dari mock)',
    badEndpoint: 'Endpoint harus berbentuk "<METHOD> /path" atau "/path", mis. "GET /produk/{id}/stok"',
    opNotFound: 'Operasi "{op}" tidak ada di spec "{spec}". Lihat daftar: prototyper api show {spec}',
    noProposals: '"{id}" bukan API Spec dan tidak memakai API Spec bersama',
  },
  en: {
    notConsumer: '"{id}" does not use a shared API Spec. Set one up first: prototyper api use {id} <api-spec>',
    isSource: '"{id}" is an API Spec; change its spec directly. Proposals are made from prototypes that use it.',
    isLocal: '"{id}" uses its own spec ({file}); add the change to that file directly.',
    textRequired: 'The proposal text is required (or use --gap to propose a gap from the mock)',
    badEndpoint: 'The endpoint must look like "<METHOD> /path" or "/path", e.g. "GET /products/{id}/stock"',
    opNotFound: 'Operation "{op}" is not in the spec "{spec}". See the list: prototyper api show {spec}',
    noProposals: '"{id}" is not an API Spec and does not use a shared API Spec',
  },
});

/** Teks awet di folder prototype (komentar): bahasa proses/pengaturan. */
const w = defineMessages({
  id: {
    gapNote: 'Celah tercatat di mock {from}: {gap} ({count}×, contoh: {sample}).',
    gapDefault: 'Prototype {from} membutuhkan: {gap}',
    agentAuthor: 'agent · {from}',
    resultTitle: 'Usulan {cid} ke API Spec "{spec}" sudah ditutup{by}.',
    resultBy: ' oleh {by}',
    resultRequest: 'Permintaan: {text}',
    resultOutcome: 'Hasil: {text}',
    resultNoOutcome: 'Hasil: (tanpa catatan; lihat riwayatnya)',
    resultSteps: 'Langkah: ambil spec terbaru dengan `prototyper api sync {from}`, lalu sesuaikan tampilan{endpoint}. Bila usulan ditolak atau diubah, ikuti hasil di atas. Riwayat: `prototyper comments context {spec} {cid}`.',
    resultEndpoint: ' (endpoint: {endpoint})',
    resultAgain: 'Usulan {cid} ditutup lagi{by}. {outcome}',
  },
  en: {
    gapNote: 'Gap recorded by the mock of {from}: {gap} ({count}×, example: {sample}).',
    gapDefault: 'Prototype {from} needs: {gap}',
    agentAuthor: 'agent · {from}',
    resultTitle: 'Proposal {cid} to API Spec "{spec}" was closed{by}.',
    resultBy: ' by {by}',
    resultRequest: 'Request: {text}',
    resultOutcome: 'Outcome: {text}',
    resultNoOutcome: 'Outcome: (no note; see its history)',
    resultSteps: 'Next: get the latest spec with `prototyper api sync {from}`, then adjust the UI{endpoint}. If the proposal was rejected or changed, follow the outcome above. History: `prototyper comments context {spec} {cid}`.',
    resultEndpoint: ' (endpoint: {endpoint})',
    resultAgain: 'Proposal {cid} was closed again{by}. {outcome}',
  },
});

/**
 * Hubungan dua arah prototype → API Spec (ROADMAP #6 tahap C): prototype pemakai mengajukan
 * kebutuhan (endpoint/field baru, atau celah yang tercatat mock) sebagai **komentar di API Spec**
 * dengan field `proposal`, giliran agent. Keputusan memakai alur komentar biasa (DECISIONS.md spec).
 * Saat komentar itu ditutup, prototype peminta mendapat komentar `proposalResult` (giliran agent)
 * untuk `api sync` dan menyesuaikan tampilan.
 */

const oneLine = (s: string, max: number) => {
  const x = s.replace(/\s+/g, ' ').trim();
  return x.length > max ? `${x.slice(0, max - 1)}…` : x;
};

/** "GET /produk/{id}" → { method, path }; "/produk" → { path }. */
export function parseEndpoint(v: unknown): { method?: string; path: string } | null {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return null;
  if (typeof v !== 'string') throw new AppError('BAD_REQUEST', t('badEndpoint'));
  const m = /^\s*(?:([A-Za-z]+)\s+)?(\/\S*)\s*$/.exec(v);
  const method = m?.[1]?.toLowerCase();
  if (!m?.[2] || m[2].length > 300 || (method && !(HTTP_METHODS as readonly string[]).includes(method))) {
    throw new AppError('BAD_REQUEST', t('badEndpoint'));
  }
  return { ...(method ? { method: method.toUpperCase() } : {}), path: m[2] };
}

/** Label endpoint usulan untuk teks: "GET /produk/{id}" / "daftarProduk". */
export function proposalEndpoint(p: Pick<CommentProposal, 'method' | 'path' | 'operationId'>): string {
  return [p.method, p.path].filter(Boolean).join(' ') || p.operationId || '';
}

/** Operasi di spec untuk method + path (template persis, atau path konkret yang cocok). */
function findOperation(doc: Obj, method: string | undefined, p: string): OpenApiOperation | null {
  const ops = listOperations(doc);
  const exact = ops.filter((o) => o.path === p);
  const route = exact.length ? exact[0]?.path : matchRoute(doc, p)?.path;
  if (!route) return null;
  const same = ops.filter((o) => o.path === route);
  return (method ? same.find((o) => o.method === method) : same.length === 1 ? same[0] : null) ?? null;
}

function requireConsumer(list: Awaited<ReturnType<Registry['list']>>, id: string): { from: Valid; spec: Valid } {
  const from = requireValid(list, id);
  const a = from.manifest.apiSpec;
  if (a?.source) throw new AppError('BAD_REQUEST', t('isSource', { id: from.id }));
  if (a?.local) throw new AppError('BAD_REQUEST', t('isLocal', { id: from.id, file: a.local }));
  if (!a?.use) throw new AppError('BAD_REQUEST', t('notConsumer', { id: from.id }));
  return { from, spec: requireSpec(list, a.use) };
}

export interface ProposeInput {
  text?: unknown;
  /** "GET /produk/{id}/stok" */
  endpoint?: unknown;
  /** Operasi yang sudah ada di spec yang ingin diubah. */
  operationId?: unknown;
  /** id celah di prototype peminta. */
  gap?: unknown;
}

export interface ProposeResult {
  /** Prototype peminta. */
  id: string;
  apiSpec: string;
  comment: Comment;
  gap: ApiGap | null;
}

/**
 * Ajukan kebutuhan prototype pemakai ke API Spec-nya: komentar baru di API Spec (giliran agent)
 * dengan `proposal`. Celah (`gap`) yang diajukan ditandai `proposed`.
 */
export async function proposeApiChange(registry: Registry, fromId: string, input: ProposeInput, src: Source): Promise<ProposeResult> {
  const { from, spec } = requireConsumer(await registry.list(), fromId);
  const l = getProcessLocale();
  const gap = typeof input.gap === 'string' && input.gap.trim() ? await getGap(from.path, input.gap.trim(), from.id) : null;
  const given = parseEndpoint(input.endpoint);
  let method = given?.method ?? (gap ? gap.method : undefined);
  let p = given?.path ?? gap?.path;

  const doc = (await readSpec(spec.path, apiSpecFile(spec.manifest))).doc;
  let operationId: string | undefined;
  if (typeof input.operationId === 'string' && input.operationId.trim()) {
    const want = input.operationId.trim();
    const op = doc ? listOperations(doc).find((o) => o.operationId === want) : null;
    if (!op) throw new AppError('BAD_REQUEST', t('opNotFound', { op: want, spec: spec.id }));
    operationId = want;
    method ??= op.method;
    p ??= op.path;
  } else if (doc && p) {
    const op = findOperation(doc, method, p);
    if (op) {
      operationId = op.operationId ?? undefined;
      method ??= op.method;
      p = op.path;
    }
  }

  let text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text && !gap) throw new AppError('BAD_REQUEST', t('textRequired'));
  if (gap) {
    const label = gapLabel(gap);
    if (!text) text = w.in(l, 'gapDefault', { from: from.id, gap: label });
    text += `\n\n${w.in(l, 'gapNote', { from: from.id, gap: label, count: gap.count, sample: gap.sample })}`;
  }

  const proposal: CommentProposal = {
    from: from.id,
    ...(method ? { method } : {}),
    ...(p ? { path: p } : {}),
    ...(operationId ? { operationId } : {}),
    ...(gap ? { gap: gap.id } : {}),
  };
  // Operasi yang sudah ada: komentar menempel ke barisnya di halaman docs (`<details id="op-…">`).
  const anchor = operationId && /^[A-Za-z_][\w-]*$/.test(operationId) ? { selector: `#op-${operationId}`, text: proposalEndpoint(proposal) } : undefined;
  // Usulan selalu menunggu agent API Spec; penulisnya agent peminta atau pengguna.
  const author = src.role === 'agent' ? w.in(l, 'agentAuthor', { from: from.id }) : src.author;
  const comment = await addComment(
    spec.path,
    { text, page: '/', anchor, proposal },
    { author, role: 'user', fixed: true, ...(src.deviceId ? { deviceId: src.deviceId } : {}) },
  );
  const marked = gap ? await setGapStatus(from.path, gap.id, from.id, 'proposed', { spec: spec.id, comment: comment.id }) : null;
  return { id: from.id, apiSpec: spec.id, comment, gap: marked };
}

export interface ProposalList {
  id: string;
  /** spec = usulan yang diterima API Spec ini; consumer = usulan yang diajukan prototype ini. */
  role: 'spec' | 'consumer';
  apiSpec: string;
  proposals: Comment[];
}

/** Usulan yang diterima API Spec, atau yang diajukan prototype pemakai (dibaca dari komentar API Spec). */
export async function listProposals(
  registry: Registry,
  id: string,
  opts: { status?: CommentStatus | 'all'; includeArchive?: boolean } = {},
): Promise<ProposalList> {
  const list = await registry.list();
  const p = requireValid(list, id);
  const filter = { status: opts.status ?? 'all', includeArchive: !!opts.includeArchive };
  if (isApiSpec(p.manifest)) {
    const proposals = (await listComments(p.path, filter)).filter((c) => c.proposal);
    return { id: p.id, role: 'spec', apiSpec: p.id, proposals };
  }
  const use = p.manifest.apiSpec?.use;
  if (!use) throw new AppError('BAD_REQUEST', t('noProposals', { id: p.id }));
  const spec = list.find((x) => x.id === use);
  const proposals = spec?.manifest && isApiSpec(spec.manifest) ? (await listComments(spec.path, filter)).filter((c) => c.proposal?.from === p.id) : [];
  return { id: p.id, role: 'consumer', apiSpec: use, proposals };
}

/** Balasan teks terakhir dari agent (bukan pertanyaan/jawaban). */
const lastAgentText = (c: Comment) => [...c.replies].reverse().find((r) => r.role === 'agent' && !r.options && !r.answerTo && r.text)?.text ?? null;

export interface ProposalNotice {
  /** Prototype peminta yang diberi tahu. */
  prototype: string;
  /** Komentar pemberitahuan di prototype peminta. */
  comment: string;
  /** Celah yang ditandai resolved. */
  gaps: string[];
}

/**
 * Setelah komentar usulan di API Spec ditutup: beri tahu prototype peminta lewat komentar giliran
 * agent (sync spec, sesuaikan tampilan). Pemberitahuan yang masih open untuk usulan yang sama
 * mendapat balasan, bukan komentar baru. null bila bukan usulan / peminta tidak terdaftar.
 */
export async function notifyProposalResolved(registry: Registry, specId: string, c: Comment): Promise<ProposalNotice | null> {
  if (!c.proposal || c.status !== 'resolved') return null;
  const list = await registry.list();
  const from = list.find((x) => x.id === c.proposal?.from);
  if (!from?.manifest) return null;
  const l = getProcessLocale();
  const gaps = c.proposal.gap ? await resolveGapsOf(from.path, specId, c.id).catch(() => []) : [];
  const by = c.resolvedBy ? w.in(l, 'resultBy', { by: c.resolvedBy }) : '';
  const result = c.resolution ?? lastAgentText(c);
  const outcome = result ? w.in(l, 'resultOutcome', { text: oneLine(result, 1000) }) : w.in(l, 'resultNoOutcome');
  const src: Source = { author: 'prototyper', role: 'user', fixed: true };

  const existing = (await listComments(from.path, { status: 'open' })).find(
    (x) => x.proposalResult?.spec === specId && x.proposalResult.comment === c.id,
  );
  if (existing) {
    await replyComment(from.path, existing.id, { text: w.in(l, 'resultAgain', { cid: c.id, by, outcome }) }, src);
    return { prototype: from.id, comment: existing.id, gaps };
  }
  const endpoint = proposalEndpoint(c.proposal);
  const text = [
    w.in(l, 'resultTitle', { cid: c.id, spec: specId, by }),
    w.in(l, 'resultRequest', { text: oneLine(c.text, 500) }),
    outcome,
    '',
    w.in(l, 'resultSteps', { from: from.id, spec: specId, cid: c.id, endpoint: endpoint ? w.in(l, 'resultEndpoint', { endpoint }) : '' }),
  ].join('\n');
  const notice = await addComment(from.path, { text, page: '/', proposalResult: { spec: specId, comment: c.id } }, src);
  return { prototype: from.id, comment: notice.id, gaps };
}

// ---------- Bagian spec untuk `comments context` ----------

export interface SpecContextOperation {
  method: string;
  path: string;
  operationId: string | null;
  summary: string | null;
  /** Objek operasi apa adanya dari spec (`$ref` tidak diikuti). */
  operation: Obj;
  /** Parameter tingkat path (berlaku untuk semua method di path ini). */
  pathParameters?: unknown[];
}

export interface SpecContext {
  /** Peran prototype terhadap spec. */
  role: 'source' | 'use' | 'local';
  apiSpec: string | null;
  /** File spec yang dibaca, relatif ke folder prototype. */
  file: string;
  /** Operasi yang dirujuk komentar (usulan, operationId/path di teks, atau elemen docs `#op-…`). */
  operations: SpecContextOperation[];
  /** Skema `components.schemas` yang dirujuk operasi di atas (rekursif, dibatasi). */
  schemas: Record<string, unknown>;
  /** Endpoint usulan yang belum ada di spec. */
  missing: Array<{ method: string | null; path: string }>;
}

export const SPEC_CONTEXT_LIMITS = { operations: 5, schemas: 12 } as const;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Kumpulkan nama skema dari `$ref` di sebuah nilai (rekursif). */
function refsIn(v: unknown, out: Set<string>, depth = 0): void {
  if (depth > 30) return;
  if (Array.isArray(v)) for (const x of v) refsIn(x, out, depth + 1);
  else if (isObj(v)) {
    const name = schemaRefName(v.$ref);
    if (name) out.add(name);
    for (const x of Object.values(v)) refsIn(x, out, depth + 1);
  }
}

/**
 * Bagian spec yang relevan untuk satu komentar: operasi yang dirujuk lewat `proposal`/
 * `proposalResult`, operationId atau path yang disebut di teks/balasan, atau elemen docs yang
 * dikomentari. null bila prototype tidak punya spec atau spec tidak terbaca.
 */
export async function specContext(registry: Registry, id: string, c: Comment): Promise<SpecContext | null> {
  const p = await registry.get(id);
  if (!p?.manifest?.apiSpec) return null;
  let ps;
  try {
    ps = await prototypeSpec(registry, id);
  } catch {
    return null;
  }
  const doc = (await readSpec(p.path, ps.file)).doc;
  if (!doc) return null;
  const ops = listOperations(doc);

  const picked: OpenApiOperation[] = [];
  const add = (o: OpenApiOperation | null | undefined) => {
    if (o && !picked.includes(o)) picked.push(o);
  };
  const missing: SpecContext['missing'] = [];
  const explicit: CommentProposal[] = [];
  if (c.proposal) explicit.push(c.proposal);
  if (c.proposalResult) {
    // Pemberitahuan di peminta: ambil endpoint dari komentar usulan di API Spec.
    const spec = await registry.get(c.proposalResult.spec);
    const orig = spec ? await getComment(spec.path, c.proposalResult.comment).catch(() => null) : null;
    if (orig?.proposal) explicit.push(orig.proposal);
  }
  for (const pr of explicit) {
    const byId = pr.operationId ? ops.find((o) => o.operationId === pr.operationId) : undefined;
    const op = byId ?? (pr.path ? findOperation(doc, pr.method, pr.path) : null);
    if (op) add(op);
    else if (pr.path) missing.push({ method: pr.method ?? null, path: pr.path });
  }

  const texts = [c.text, ...c.replies.map((r) => r.text), c.anchor?.selector, c.anchor?.text, c.anchor?.quote, c.anchor?.html].filter(Boolean).join('\n');
  const tokens = texts.match(/\/[\w\-{}.~/]+/g) ?? [];
  for (const o of ops) {
    if (picked.length >= SPEC_CONTEXT_LIMITS.operations) break;
    if (o.operationId && new RegExp(`(^|[^\\w])${escapeRe(o.operationId)}($|[^\\w])`).test(texts)) add(o);
  }
  for (const tok of tokens) {
    if (picked.length >= SPEC_CONTEXT_LIMITS.operations) break;
    const clean = tok.replace(/[.,)]+$/, '');
    if (clean.length < 2) continue;
    const route = ops.some((o) => o.path === clean) ? clean : matchRoute(doc, clean)?.path;
    if (!route) continue;
    // Method yang disebut tepat sebelum path ("POST /produk") diutamakan; tanpa itu semua method di path.
    const before = new RegExp(`\\b(${HTTP_METHODS.join('|')})\\s+${escapeRe(tok)}`, 'i').exec(texts)?.[1]?.toUpperCase();
    for (const o of ops.filter((x) => x.path === route && (!before || x.method === before))) add(o);
  }

  const paths = isObj(doc.paths) ? doc.paths : {};
  const operations = picked.slice(0, SPEC_CONTEXT_LIMITS.operations).map((o): SpecContextOperation => {
    const item = isObj(paths[o.path]) ? (paths[o.path] as Obj) : {};
    const raw = item[o.method.toLowerCase()];
    return {
      method: o.method,
      path: o.path,
      operationId: o.operationId,
      summary: o.summary,
      operation: isObj(raw) ? raw : {},
      ...(Array.isArray(item.parameters) && item.parameters.length ? { pathParameters: item.parameters } : {}),
    };
  });

  // Skema yang dirujuk, termasuk rujukan di dalam skema itu sendiri.
  const all = isObj(doc.components) && isObj(doc.components.schemas) ? doc.components.schemas : {};
  const schemas: Record<string, unknown> = {};
  const queue = new Set<string>();
  for (const o of operations) refsIn([o.operation, o.pathParameters], queue);
  for (const name of queue) {
    if (Object.keys(schemas).length >= SPEC_CONTEXT_LIMITS.schemas) break;
    if (!(name in all)) continue;
    schemas[name] = all[name];
    refsIn(all[name], queue); // Set yang sedang diiterasi ikut mengunjungi nama baru
  }
  return { role: ps.role, apiSpec: ps.apiSpec, file: ps.file, operations, schemas, missing };
}
