import { getGap, gapLabel, resolveGapsOf, setGapStatus, type ApiGap } from './apigaps.js';
import { matchRoute, type ProposalDraft } from './apimock.js';
import { describeChangeLine, diffSpecs, opKey } from './apidiff.js';
import { apiSpecFile, isApiSpec, prototypeSpec, readSpec, requireSpec, requireValid, specConsumerStatus, type Valid } from './apispec.js';
import {
  addComment,
  commentsPath,
  getComment,
  listComments,
  replyComment,
  type Comment,
  type CommentProposal,
  type CommentStatus,
  type Source,
} from './comments.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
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
    copyNotModified: 'Salinan spec di "{id}" ({file}) tidak diubah di prototype ini, jadi tidak ada perubahan untuk diajukan. Status: prototyper api status {id}',
    draftParse: 'Potongan spec usulan tidak bisa dibaca: {message}',
    draftShape: 'Potongan spec usulan harus berisi "paths" dengan minimal satu endpoint, mis. paths → /produk/{id}/stok → get → responses → 200 → content → application/json → example',
    draftTooBig: 'Potongan spec usulan terlalu besar (maks. {max} KB)',
  },
  en: {
    notConsumer: '"{id}" does not use a shared API Spec. Set one up first: prototyper api use {id} <api-spec>',
    isSource: '"{id}" is an API Spec; change its spec directly. Proposals are made from prototypes that use it.',
    isLocal: '"{id}" uses its own spec ({file}); add the change to that file directly.',
    textRequired: 'The proposal text is required (or use --gap to propose a gap from the mock)',
    badEndpoint: 'The endpoint must look like "<METHOD> /path" or "/path", e.g. "GET /products/{id}/stock"',
    opNotFound: 'Operation "{op}" is not in the spec "{spec}". See the list: prototyper api show {spec}',
    noProposals: '"{id}" is not an API Spec and does not use a shared API Spec',
    copyNotModified: 'The spec copy in "{id}" ({file}) was not changed in that prototype, so there is nothing to propose. Status: prototyper api status {id}',
    draftParse: 'The proposed spec snippet cannot be read: {message}',
    draftShape: 'The proposed spec snippet must contain "paths" with at least one endpoint, e.g. paths → /products/{id}/stock → get → responses → 200 → content → application/json → example',
    draftTooBig: 'The proposed spec snippet is too large (max {max} KB)',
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
    resultStepsCopy: 'Langkah: salinan `{copy}` di prototype ini diubah langsung, jadi `api sync` biasa tidak menimpanya. Ganti dengan spec terbaru: `prototyper api sync {from} --force`, lalu sesuaikan tampilan. Bila usulan ditolak atau diubah, ikuti hasil di atas. Riwayat: `prototyper comments context {spec} {cid}`.',
    copyDefault: 'Prototype {from} mengubah salinan spec-nya secara langsung; mohon perubahan ini dimasukkan ke API Spec.',
    copyHead: 'Perbedaan salinan `{copy}` di {from} dibanding spec ini:',
    copyNone: '- (tidak ada perbedaan endpoint/field; mungkin hanya contoh, deskripsi, atau `client.js`)',
    copyMore: '- … dan {n} perbedaan lain',
    copyInvalid: '- (salinan tidak bisa dibaca sebagai OpenAPI: {error})',
    copyConflict: 'Catatan: API Spec ini juga berubah sejak terakhir disalin ke {from}, jadi sebagian perbedaan bisa berasal dari spec yang lebih baru (bukan perubahan {from}).',
    copyFile: 'File salinannya: `{path}` (bandingkan dengan `{file}` di sini).',
    draftHead: 'Potongan spec usulan (selama usulan ini open, mock {from} menjawab endpoint ini sementara: {endpoints}):',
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
    resultStepsCopy: 'Next: the copy `{copy}` in this prototype was edited directly, so a normal `api sync` does not overwrite it. Replace it with the latest spec: `prototyper api sync {from} --force`, then adjust the UI. If the proposal was rejected or changed, follow the outcome above. History: `prototyper comments context {spec} {cid}`.',
    copyDefault: 'Prototype {from} changed its copy of the spec directly; please bring these changes into the API Spec.',
    copyHead: 'Differences of the copy `{copy}` in {from} compared to this spec:',
    copyNone: '- (no endpoint/field differences; perhaps only examples, descriptions, or `client.js`)',
    copyMore: '- … and {n} more differences',
    copyInvalid: '- (the copy cannot be read as OpenAPI: {error})',
    copyConflict: 'Note: this API Spec also changed since it was last copied to {from}, so some differences may come from the newer spec (not from changes in {from}).',
    copyFile: 'The copy file: `{path}` (compare with `{file}` here).',
    draftHead: 'Proposed spec snippet (while this proposal is open, the mock of {from} answers these endpoints temporarily: {endpoints}):',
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

/**
 * Teks usulan untuk dikutip satu baris: blok kode (mis. potongan spec) beserta judulnya
 * ("…:" tepat di atasnya) dibuang, karena bila diratakan menjadi kode inline panjang yang
 * tidak terbaca. Isi lengkapnya tetap ada di komentar usulan.
 */
export function proposalRequestLine(text: string, max = 500): string {
  const x = text
    .replace(/(?:^|\n)[^\n]*:[ \t]*\n+```[\s\S]*?(?:\n```|$)/g, '')
    .replace(/```[\s\S]*?(?:```|$)/g, '');
  return oneLine(x, max);
}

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
  /** true = sertakan perubahan yang dibuat langsung di salinan spec peminta (status modified/conflict). */
  copy?: unknown;
  /** Potongan OpenAPI (`{ paths, components? }`, objek atau teks YAML/JSON) yang dijawab mock peminta sementara. */
  draft?: unknown;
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
  const list = await registry.list();
  const { from, spec } = requireConsumer(list, fromId);
  const l = getProcessLocale();
  const copy = input.copy === true ? await copyDifferences(list, from, spec) : null;
  const draft = parseDraft(input.draft);
  const draftOps = draft ? draftOperations(draft) : [];
  const gap = typeof input.gap === 'string' && input.gap.trim() ? await getGap(from.path, input.gap.trim(), from.id) : null;
  const given = parseEndpoint(input.endpoint);
  // Endpoint: yang diberikan → celah → satu-satunya operasi di potongan spec → perbedaan salinan.
  const single = draftOps.length === 1 ? draftOps[0] : undefined;
  let method = given?.method ?? (gap ? gap.method : (single?.method ?? copy?.endpoint?.method));
  let p = given?.path ?? gap?.path ?? single?.path ?? copy?.endpoint?.path;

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
  if (!text && !gap && !copy && !draft) throw new AppError('BAD_REQUEST', t('textRequired'));
  if (gap) {
    const label = gapLabel(gap);
    if (!text) text = w.in(l, 'gapDefault', { from: from.id, gap: label });
    text += `\n\n${w.in(l, 'gapNote', { from: from.id, gap: label, count: gap.count, sample: gap.sample })}`;
  }
  if (copy) {
    if (!text) text = w.in(l, 'copyDefault', { from: from.id });
    text += `\n\n${copy.text}`;
  }
  if (draft) {
    const endpoints = draftOps.map((o) => `${o.method} ${o.path}`).join(', ');
    if (!text) text = w.in(l, 'gapDefault', { from: from.id, gap: endpoints });
    text += `\n\n${w.in(l, 'draftHead', { from: from.id, endpoints })}\n\n\`\`\`yaml\n${stringifyYaml(draft).trimEnd()}\n\`\`\``;
  }

  const proposal: CommentProposal = {
    from: from.id,
    ...(method ? { method } : {}),
    ...(p ? { path: p } : {}),
    ...(operationId ? { operationId } : {}),
    ...(gap ? { gap: gap.id } : {}),
    ...(copy ? { copy: copy.file } : {}),
    ...(draft ? { draft } : {}),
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

// ---------- Potongan spec usulan (mock sementara) ----------

export const DRAFT_MAX_BYTES = 64 * 1024;
const DRAFT_KEEP = ['paths', 'components'] as const;

/**
 * Baca potongan OpenAPI usulan: objek, atau teks YAML/JSON. Hanya `paths` (wajib, minimal satu
 * operasi) dan `components` yang disimpan; dokumen OpenAPI lengkap juga diterima. null bila kosong.
 */
export function parseDraft(v: unknown): Obj | null {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return null;
  let raw: unknown = v;
  if (typeof v === 'string') {
    if (Buffer.byteLength(v, 'utf8') > DRAFT_MAX_BYTES) throw new AppError('BAD_REQUEST', t('draftTooBig', { max: DRAFT_MAX_BYTES / 1024 }));
    try {
      raw = parseYaml(v.replace(/^\uFEFF/, ''));
    } catch (err) {
      throw new AppError('BAD_REQUEST', t('draftParse', { message: (err instanceof Error ? err.message : String(err)).split('\n')[0] ?? '' }));
    }
  }
  if (!isObj(raw)) throw new AppError('BAD_REQUEST', t('draftShape'));
  const draft: Obj = {};
  for (const k of DRAFT_KEEP) if (isObj(raw[k])) draft[k] = raw[k];
  if (!draftOperations(draft).length) throw new AppError('BAD_REQUEST', t('draftShape'));
  if (Buffer.byteLength(JSON.stringify(draft), 'utf8') > DRAFT_MAX_BYTES) throw new AppError('BAD_REQUEST', t('draftTooBig', { max: DRAFT_MAX_BYTES / 1024 }));
  return draft;
}

/** Operasi (method + path) di potongan spec. */
export function draftOperations(draft: Obj): Array<{ method: string; path: string }> {
  const out: Array<{ method: string; path: string }> = [];
  for (const [p, item] of Object.entries(isObj(draft.paths) ? draft.paths : {})) {
    if (!p.startsWith('/') || !isObj(item)) continue;
    for (const m of HTTP_METHODS) if (isObj(item[m])) out.push({ method: m.toUpperCase(), path: p });
  }
  return out;
}

const draftCache = new Map<string, { mtimeMs: number; drafts: ProposalDraft[] }>();

/**
 * Potongan spec dari usulan prototype `fromId` yang masih open di API Spec-nya (urut lama → baru),
 * untuk mock peminta. Dibaca ulang hanya bila comments.json API Spec berubah. Bukan pemakai = [].
 */
export async function proposalDrafts(registry: Registry, fromId: string): Promise<ProposalDraft[]> {
  const from = await registry.get(fromId);
  const use = from?.manifest?.apiSpec?.use;
  if (!use) return [];
  const spec = await registry.get(use);
  if (!spec?.manifest || !isApiSpec(spec.manifest)) return [];
  const file = commentsPath(spec.path);
  let mtimeMs: number;
  try {
    mtimeMs = (await fs.stat(file)).mtimeMs;
  } catch {
    return [];
  }
  const key = `${path.resolve(file).toLowerCase()}|${fromId}`;
  const hit = draftCache.get(key);
  if (hit?.mtimeMs === mtimeMs) return hit.drafts;
  const drafts = (await listComments(spec.path, { status: 'open' }))
    .filter((c) => c.proposal?.from === fromId && c.proposal.draft)
    .map((c) => ({ comment: c.id, draft: c.proposal?.draft as Obj }));
  draftCache.set(key, { mtimeMs, drafts });
  return drafts;
}

/** Batas baris perbedaan salinan di teks usulan. */
export const COPY_PROPOSAL_LIMIT = 30;

/**
 * Perbedaan salinan spec yang diubah di prototype peminta dibanding spec di API Spec (diff tahap D,
 * dari spec ke salinan = apa yang "diinginkan" peminta). Melempar bila salinannya tidak diubah.
 */
async function copyDifferences(
  list: Awaited<ReturnType<Registry['list']>>,
  from: Valid,
  spec: Valid,
): Promise<{ file: string; text: string; endpoint: { method: string; path: string } | null }> {
  const st = await specConsumerStatus(list, from);
  const file = st.file ?? '';
  if (!st.file || !st.changedHere) throw new AppError('BAD_REQUEST', t('copyNotModified', { id: from.id, file: file || `${st.dir}/` }));
  const l = getProcessLocale();
  const specFile = apiSpecFile(spec.manifest);
  const [mine, theirs] = await Promise.all([readSpec(from.path, st.file), readSpec(spec.path, specFile)]);
  const lines = [w.in(l, 'copyHead', { copy: file, from: from.id })];
  let endpoint: { method: string; path: string } | null = null;
  if (!mine.doc) lines.push(w.in(l, 'copyInvalid', { error: mine.error ?? '' }));
  else if (theirs.doc) {
    const d = diffSpecs(theirs.doc, mine.doc);
    if (!d.changes.length) lines.push(w.in(l, 'copyNone'));
    for (const c of d.changes.slice(0, COPY_PROPOSAL_LIMIT)) lines.push(`- ${describeChangeLine(c, l)}`);
    const rest = d.changes.length - COPY_PROPOSAL_LIMIT + (d.truncated ? 1 : 0);
    if (rest > 0) lines.push(w.in(l, 'copyMore', { n: rest }));
    // Semua perbedaan di satu endpoint: usulan menempel ke endpoint itu.
    const keys = new Set(d.changes.map((c) => opKey(c.method, c.path)));
    const first = d.changes[0];
    if (keys.size === 1 && first) endpoint = { method: first.method, path: first.path };
  }
  if (st.state === 'conflict') lines.push('', w.in(l, 'copyConflict', { from: from.id }));
  lines.push('', w.in(l, 'copyFile', { path: path.join(from.path, ...file.split('/')), file: specFile }));
  return { file, text: lines.join('\n'), endpoint };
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
    w.in(l, 'resultRequest', { text: proposalRequestLine(c.text) }),
    outcome,
    '',
    c.proposal.copy
      ? w.in(l, 'resultStepsCopy', { from: from.id, spec: specId, cid: c.id, copy: c.proposal.copy })
      : w.in(l, 'resultSteps', { from: from.id, spec: specId, cid: c.id, endpoint: endpoint ? w.in(l, 'resultEndpoint', { endpoint }) : '' }),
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
  // findOperation membaca ulang daftar operasi (objek lain), jadi dibandingkan menurut method + path.
  const add = (o: OpenApiOperation | null | undefined) => {
    if (o && !picked.some((x) => x.method === o.method && x.path === o.path)) picked.push(o);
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
  // Komentar perubahan spec (apiimpact.ts): endpoint terdampak; yang sudah dihapus masuk `missing`.
  for (const ep of c.specChange?.operations ?? []) {
    const e = (() => {
      try {
        return parseEndpoint(ep);
      } catch {
        return null;
      }
    })();
    if (!e) continue;
    const op = findOperation(doc, e.method, e.path);
    if (op) add(op);
    else missing.push({ method: e.method ?? null, path: e.path });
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
