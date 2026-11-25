import { readFile } from 'node:fs/promises';
import type { Command } from 'commander';
import { describeAgentFiles } from '../core/agentfiles.js';
import {
  apiSpecDir,
  mockConfig,
  detachApiSpec,
  detectSpecCandidates,
  listApiSpecs,
  listLocalApiSpecs,
  prototypeSpec,
  setLocalApiSpec,
  syncApiSpec,
  updateSpecDocs,
  useApiSpec,
  type SpecCopyAction,
  type SpecCopyState,
  type SpecSyncResult,
} from '../core/apispec.js';
import type { MockEntry } from '../core/apimock.js';
import { describeChange, severityLabel } from '../core/apidiff.js';
import type { ConsumerImpact } from '../core/apiimpact.js';
import { clearGaps, gapLabel, listGaps, setGapStatus, type ApiGap, type GapStatus } from '../core/apigaps.js';
import { listProposals, proposalEndpoint, proposeApiChange } from '../core/apiproposals.js';
import { AGENT_SOURCE, type Comment, type Source } from '../core/comments.js';
import { AppError } from '../core/errors.js';
import { resolveTextInput } from './comments.js';
import type { Registry } from '../core/registry.js';
import type { DaemonClient } from './client.js';
import { printJson } from './output.js';
import { defineMessages } from '../core/i18n.js';

interface Ctx {
  json: boolean;
  registry: Registry;
  config: { home: string };
  client: DaemonClient;
}

/** Bentuk respons GET /api/prototypes/:id/mock. */
interface MockView {
  id: string;
  enabled: boolean;
  reason: 'no-spec' | 'disabled' | 'command' | null;
  basePath: string | null;
  delayMs: number | null;
  url: string | null;
  requests: MockEntry[];
}

type Act = (fn: (ctx: Ctx, args: Array<string | undefined>, cmd: Command) => Promise<void>) => (...raw: unknown[]) => Promise<void>;

const t = defineMessages({
  id: {
    copyCreated: 'disalin',
    copyUpdated: 'diperbarui',
    copyUnchanged: 'sudah sama',
    sourceMissing: 'file spec tidak ada di API Spec',
    stateOk: 'terbaru',
    stateOutdated: 'berbeda (perlu sync)',
    stateMissing: 'belum disalin (perlu sync)',
    stateModified: 'diubah di prototype ini (sync tidak menimpanya)',
    stateConflict: 'diubah di prototype ini, dan API Spec juga berubah',
    copyKept: 'dilewati: salinan diubah di prototype ini',
    changedHere: 'diubah di sini',
    optForce: 'timpa juga salinan yang diubah di prototype pemakai',
    optDryRun: 'tampilkan dampak perubahan per pemakai tanpa menyalin apa pun',
    optNoNotify: 'jangan beri komentar otomatis ke pemakai yang terdampak',
    dryRunHead: 'Pratinjau (tidak ada yang disalin):',
    willCreate: 'akan disalin',
    willUpdate: 'akan diperbarui',
    impactCounts: '    perubahan: {breaking} breaking · {warning} perlu dicek · {safe} aman{truncated}',
    impactTruncated: ' (dipotong)',
    impactNone: '    tidak ada perubahan endpoint/field (mis. hanya deskripsi atau contoh)',
    impactUsed: '    ⚠ dipakai di prototype ini: {endpoint}{where}',
    impactNotUsed: '    · endpoint yang berubah tidak terdeteksi dipakai di kode/mock prototype ini',
    impactUsedNone: '    · tidak terdampak: endpoint yang berubah tidak dipakai',
    impactMore: '      … {n} perubahan lain',
    impactMoreOps: '    … {n} endpoint terdampak lain (--json untuk semuanya)',
    noticeCreated: '    ✉ komentar {comment} untuk agent "{id}" (sesuaikan endpoint terdampak)',
    noticeReplied: '    ✉ ditambahkan ke komentar {comment} di "{id}"',
    dryRunNotice: '    ✉ saat disinkron, "{id}" mendapat komentar untuk agent',
    versionLine: 'versi salinan: {version}{latest}',
    versionLatest: ' (API Spec: {version})',
    noVersion: '(tanpa info.version)',
    keptHint: '  Salinan "{id}" diubah di prototype ini, jadi tidak ditimpa. Ajukan perubahannya: prototyper api propose {id} --copy, lalu timpa: prototyper api sync {id} --force',
    optCopy: 'sertakan perubahan yang dibuat langsung di salinan spec prototype ini (status modified/conflict)',
    agentInstructions: '  Petunjuk agent: {line}',
    apiDesc: 'API Spec: kontrak API (OpenAPI) yang dipakai bersama beberapa prototype',
    apiHelp: [
      '',
      'Alur:',
      '  prototyper new kasir-api -t api-spec             # buat API Spec (openapi.yaml + halaman dokumentasi)',
      '  prototyper api use kasir-grosir kasir-api        # pasang ke prototype yang sudah ada',
      '  prototyper new laporan --api-spec kasir-api      # atau langsung saat membuat prototype',
      '  prototyper api show kasir-grosir                 # daftar endpoint yang berlaku untuk prototype',
      '  prototyper api sync kasir-api                    # sebarkan perubahan ke semua pemakai',
      '  prototyper api local kasir docs/openapi.yaml     # prototype punya spec sendiri: catat lokasinya',
      '  prototyper api mock kasir-grosir                 # mock API: alamat & request terakhir',
      '  prototyper api gaps kasir-grosir                 # request yang tidak cocok spec (celah)',
      '  prototyper api propose kasir-grosir "Butuh stok per gudang" -e "GET /produk/{id}/stok"',
      '  prototyper api proposals kasir-api               # usulan dari pemakai',
    ].join('\n'),
    listDesc: 'daftar API Spec beserta prototype pemakainya',
    noneYet: 'Belum ada API Spec. Buat dengan: prototyper new <id> -t api-spec',
    localHeader: 'Spec sendiri (di folder prototype):',
    invalid: 'tidak valid: {error}',
    opsCount: '{n} endpoint',
    notUsedYet: '  Belum dipakai prototype mana pun.',
    needsSync: 'perlu sync',
    upToDate: 'terbaru',
    notRegistered: 'API Spec tidak terdaftar',
    showDesc: 'tampilkan endpoint dari spec yang berlaku untuk prototype (miliknya, salinannya, atau spec sendiri)',
    roleSource: 'API Spec',
    roleUse: 'memakai {spec}',
    roleLocal: 'spec sendiri',
    noOps: '  (belum ada endpoint)',
    schemas: '  Skema: {names}',
    useDesc: 'pasang API Spec ke prototype: salin file spec dan catat di prototyper.json',
    optDir: 'folder salinan di prototype (default api)',
    used: '✓ "{id}" memakai API Spec "{spec}" ({file}: {action})',
    clientLine: '  Client: {file} (fungsi per endpoint, ke mock {base})',
    mockDesc: 'mock API prototype: alamat, pengaturan, dan request terakhir (dari daemon)',
    optTail: 'jumlah request terakhir (default 30)',
    optClear: 'kosongkan riwayat request',
    mockOff: 'Mock API "{id}" tidak aktif: {reason}',
    reasonNoSpec: 'prototype tidak punya API Spec',
    reasonDisabled: 'dimatikan di prototyper.json (apiSpec.mock: false)',
    reasonCommand: 'mode command belum didukung (mock hanya di prototype static)',
    mockAt: 'Mock API "{id}": {url}{delay}',
    mockNotRunning: 'Mock API "{id}": {base}/… (prototype belum berjalan: prototyper start {id})',
    mockDelay: ' (jeda {ms} ms)',
    mockHint: 'Pilih respons: header Prefer: code=404, example=<nama>, delay=800 (atau query __code, __example, __delay).',
    noRequests: 'Belum ada request.',
    daemonOff: 'Daemon tidak berjalan; riwayat request belum ada.',
    cleared: '✓ Riwayat request mock "{id}" dikosongkan.',
    noRoute: 'tidak ada di spec',
    noMethod: 'method tidak ada di spec',
    noSpecFile: 'spec tidak terbaca',
    syncDesc: 'salin ulang file spec: id prototype = prototype itu, id API Spec = semua pemakainya, kosong = semua',
    noConsumers: 'Tidak ada prototype yang memakai API Spec ini.',
    statusDesc: 'status salinan API Spec di satu prototype',
    isSpec: '"{id}" adalah API Spec; dipakai: {consumers}',
    noneParen: '(belum ada)',
    usesOwn: '"{id}" memakai spec sendiri: {file}{state}',
    notFound: ' (tidak ditemukan)',
    usesUnregistered: '"{id}" memakai "{spec}", tetapi API Spec itu tidak terdaftar.',
    noSpec: '"{id}" tidak memakai API Spec.',
    usesStatus: '"{id}" memakai "{spec}" ({file}): {state}',
    localDesc: 'catat file spec OpenAPI milik prototype sendiri; tanpa file = tampilkan tebakan lokasi',
    currentlyRecorded: 'Tercatat sekarang: {file}',
    noCandidates: 'Tidak ada file OpenAPI yang terdeteksi. Isi manual: prototyper api local <id> <file>',
    candidatesHeader: 'Kemungkinan file spec:',
    recordWith: 'Catat dengan: prototyper api local {id} <file>',
    localSet: '✓ "{id}" memakai spec sendiri: {file}',
    replaces: '  Menggantikan API Spec "{spec}" (folder salinannya dibiarkan).',
    notYetExists: '  Belum ada (tetap dicatat).',
    detachDesc: 'lepas API Spec dari prototype (hapus dari prototyper.json; tidak ada file yang dihapus)',
    detachedLocal: '✓ Spec sendiri "{id}" tidak lagi dicatat ({file} tidak disentuh).',
    detached: '✓ "{id}" tidak lagi memakai "{spec}". Folder {dir}/ dibiarkan; hapus manual bila tidak dipakai.',
    docsDesc: 'perbarui halaman dokumentasi API Spec (docs.js, docs.css) ke versi Prototyper ini; openapi.yaml & index.html tidak disentuh',
    optCreate: 'buat juga file yang belum ada',
    docsOutdated: '  Halaman docs versi lama: prototyper api docs {id}',
    docsCreated: 'dibuat',
    docsUpdated: 'diperbarui',
    docsUnchanged: 'sudah terbaru',
    docsSkipped: 'tidak ada (dilewati; pakai --create untuk membuat)',
    gapsInList: 'celah {n}',
    proposalsInList: '  Usulan open: {n}{wait}',
    proposalsWait: ' ({n} menunggu pengguna)',
    gapsDesc: 'celah antara prototype dan spec yang dicatat mock (endpoint/method/parameter/field yang tidak ada di spec); id API Spec = gabungan semua pemakainya',
    optGapsAll: 'termasuk yang sudah diselesaikan/diabaikan',
    optIgnore: 'abaikan celah ini (tidak perlu diajukan)',
    optReopen: 'buka lagi celah ini',
    optGapsClear: 'kosongkan semua celah prototype ini',
    noGaps: 'Tidak ada celah: semua request mock cocok dengan spec.',
    gapsCleared: '✓ {n} celah "{id}" dihapus.',
    gapUpdated: '✓ {gap} sekarang {status}.',
    gapsHint: 'Ajukan ke API Spec: prototyper api propose {id} --gap <id> ["penjelasan"]',
    gapProposed: 'diajukan → {spec} {comment}',
    kindNoRoute: 'endpoint tidak ada',
    kindNoMethod: 'method tidak ada',
    kindUnknownParam: 'parameter query tidak dikenal',
    kindUnknownField: 'field body tidak dikenal',
    proposeDesc: 'ajukan kebutuhan prototype (endpoint/field baru atau perubahan) ke API Spec yang dipakainya: jadi komentar di API Spec, giliran agent',
    optFile: 'baca teks dari file (`-` = stdin); pakai untuk teks multi-baris',
    optEndpoint: 'endpoint yang diminta, mis. "GET /produk/{id}/stok"',
    optOperation: 'operationId yang sudah ada di spec dan ingin diubah',
    optGap: 'ajukan celah dari mock (lihat: prototyper api gaps <id>)',
    optDraft: 'file potongan OpenAPI (paths + components, YAML/JSON; "-" = stdin) berisi bentuk endpoint & contoh data; selama usulan open, mock prototype ini menjawabnya sementara',
    fromProposal: 'usulan {comment} (sementara)',
    optAuthor: 'nama penulis',
    optProposeRole: 'agent | user (default agent)',
    proposed: '✓ Usulan {comment} dikirim ke API Spec "{spec}"{endpoint}.',
    proposedNext: '  Tunggu keputusannya; saat ditutup, "{id}" mendapat komentar untuk api sync. Pantau: prototyper api proposals {id}',
    proposalsDesc: 'usulan yang diajukan prototype ini ke API Spec-nya, atau usulan yang diterima API Spec ini',
    optProposalsOpen: 'hanya yang masih open',
    noProposalsYet: 'Belum ada usulan.',
    proposalsHeaderSpec: 'Usulan untuk API Spec "{id}":',
    proposalsHeaderUse: 'Usulan dari "{id}" ke API Spec "{spec}":',
    fromLabel: 'dari {from}',
    statusOpenWaitUser: 'open · menunggu pengguna',
    statusOpenWaitAgent: 'open · menunggu agent',
    statusResolved: 'selesai',
    roleMustBe: '--role harus "user" atau "agent"',
    whatProposal: 'usulan',
  },
  en: {
    copyCreated: 'copied',
    copyUpdated: 'updated',
    copyUnchanged: 'already the same',
    sourceMissing: 'spec file missing in the API Spec',
    stateOk: 'up to date',
    stateOutdated: 'different (needs sync)',
    stateMissing: 'not copied yet (needs sync)',
    stateModified: 'changed in this prototype (sync does not overwrite it)',
    stateConflict: 'changed in this prototype, and the API Spec changed too',
    copyKept: 'skipped: the copy was changed in this prototype',
    changedHere: 'changed here',
    optForce: 'also overwrite copies changed in the prototype using it',
    optDryRun: 'show the impact on each prototype using it without copying anything',
    optNoNotify: 'do not add automatic comments to affected prototypes',
    dryRunHead: 'Preview (nothing is copied):',
    willCreate: 'would be copied',
    willUpdate: 'would be updated',
    impactCounts: '    changes: {breaking} breaking · {warning} to check · {safe} safe{truncated}',
    impactTruncated: ' (truncated)',
    impactNone: '    no endpoint/field changes (e.g. only descriptions or examples)',
    impactUsed: '    ⚠ used in this prototype: {endpoint}{where}',
    impactNotUsed: '    · the changed endpoints were not found in the code/mock of this prototype',
    impactUsedNone: '    · not affected: the changed endpoints are not used',
    impactMore: '      … {n} more changes',
    impactMoreOps: '    … {n} more affected endpoints (--json for all)',
    noticeCreated: '    ✉ comment {comment} for the agent of "{id}" (adapt the affected endpoints)',
    noticeReplied: '    ✉ added to comment {comment} in "{id}"',
    dryRunNotice: '    ✉ when synced, "{id}" gets a comment for the agent',
    versionLine: 'copy version: {version}{latest}',
    versionLatest: ' (API Spec: {version})',
    noVersion: '(no info.version)',
    keptHint: '  The copy in "{id}" was changed in that prototype, so it was not overwritten. Propose the change: prototyper api propose {id} --copy, then overwrite: prototyper api sync {id} --force',
    optCopy: 'include the changes made directly to this prototype\'s spec copy (status modified/conflict)',
    agentInstructions: '  Agent instructions: {line}',
    apiDesc: 'API Specs: API contracts (OpenAPI) shared by several prototypes',
    apiHelp: [
      '',
      'Workflow:',
      '  prototyper new shop-api -t api-spec               # create an API Spec (openapi.yaml + documentation page)',
      '  prototyper api use checkout shop-api              # use it in an existing prototype',
      '  prototyper new report --api-spec shop-api         # or right when creating a prototype',
      '  prototyper api show checkout                      # endpoints that apply to a prototype',
      '  prototyper api sync shop-api                      # push changes to all prototypes using it',
      '  prototyper api local shop docs/openapi.yaml       # prototype has its own spec: record its location',
      '  prototyper api mock checkout                      # mock API: address & recent requests',
      '  prototyper api gaps checkout                      # requests that do not match the spec (gaps)',
      '  prototyper api propose checkout "Need stock per warehouse" -e "GET /products/{id}/stock"',
      '  prototyper api proposals shop-api                 # proposals from prototypes using it',
    ].join('\n'),
    listDesc: 'list API Specs and the prototypes using them',
    noneYet: 'No API Specs yet. Create one with: prototyper new <id> -t api-spec',
    localHeader: 'Own specs (in the prototype folder):',
    invalid: 'invalid: {error}',
    opsCount: '{n} endpoints',
    notUsedYet: '  Not used by any prototype yet.',
    needsSync: 'needs sync',
    upToDate: 'up to date',
    notRegistered: 'API Spec not registered',
    showDesc: 'show the endpoints of the spec that applies to a prototype (its own, its copy, or a local spec)',
    roleSource: 'API Spec',
    roleUse: 'uses {spec}',
    roleLocal: 'own spec',
    noOps: '  (no endpoints yet)',
    schemas: '  Schemas: {names}',
    useDesc: 'use an API Spec in a prototype: copy the spec file and record it in prototyper.json',
    optDir: 'folder for the copy in the prototype (default api)',
    used: '✓ "{id}" uses API Spec "{spec}" ({file}: {action})',
    clientLine: '  Client: {file} (one function per endpoint, calling the mock at {base})',
    mockDesc: 'prototype mock API: address, settings, and recent requests (from the daemon)',
    optTail: 'number of recent requests (default 30)',
    optClear: 'clear the request history',
    mockOff: 'Mock API of "{id}" is off: {reason}',
    reasonNoSpec: 'the prototype has no API Spec',
    reasonDisabled: 'turned off in prototyper.json (apiSpec.mock: false)',
    reasonCommand: 'command mode is not supported yet (the mock only runs for static prototypes)',
    mockAt: 'Mock API of "{id}": {url}{delay}',
    mockNotRunning: 'Mock API of "{id}": {base}/… (prototype not running: prototyper start {id})',
    mockDelay: ' ({ms} ms delay)',
    mockHint: 'Choose a response: header Prefer: code=404, example=<name>, delay=800 (or the query __code, __example, __delay).',
    noRequests: 'No requests yet.',
    daemonOff: 'The daemon is not running; there is no request history yet.',
    cleared: '✓ Mock request history of "{id}" cleared.',
    noRoute: 'not in the spec',
    noMethod: 'method not in the spec',
    noSpecFile: 'spec unreadable',
    syncDesc: 'copy the spec file again: prototype id = that prototype, API Spec id = all prototypes using it, empty = all',
    noConsumers: 'No prototypes use this API Spec.',
    statusDesc: 'status of the API Spec copy in one prototype',
    isSpec: '"{id}" is an API Spec; used by: {consumers}',
    noneParen: '(none yet)',
    usesOwn: '"{id}" uses its own spec: {file}{state}',
    notFound: ' (not found)',
    usesUnregistered: '"{id}" uses "{spec}", but that API Spec is not registered.',
    noSpec: '"{id}" does not use an API Spec.',
    usesStatus: '"{id}" uses "{spec}" ({file}): {state}',
    localDesc: "record the prototype's own OpenAPI spec file; without a file = show likely locations",
    currentlyRecorded: 'Currently recorded: {file}',
    noCandidates: 'No OpenAPI files detected. Enter it manually: prototyper api local <id> <file>',
    candidatesHeader: 'Likely spec files:',
    recordWith: 'Record with: prototyper api local {id} <file>',
    localSet: '✓ "{id}" uses its own spec: {file}',
    replaces: '  Replaces API Spec "{spec}" (its copy folder was left in place).',
    notYetExists: '  Not there yet (recorded anyway).',
    detachDesc: 'detach the API Spec from a prototype (removes it from prototyper.json; no files are deleted)',
    detachedLocal: '✓ The own spec of "{id}" is no longer recorded ({file} not touched).',
    detached: '✓ "{id}" no longer uses "{spec}". Folder {dir}/ was left in place; delete it manually if unused.',
    docsDesc: 'update the API Spec documentation page (docs.js, docs.css) to this Prototyper version; openapi.yaml & index.html are not touched',
    optCreate: 'also create files that are missing',
    docsOutdated: '  Old documentation page: prototyper api docs {id}',
    docsCreated: 'created',
    docsUpdated: 'updated',
    docsUnchanged: 'already up to date',
    docsSkipped: 'missing (skipped; use --create to create it)',
    gapsInList: '{n} gaps',
    proposalsInList: '  Open proposals: {n}{wait}',
    proposalsWait: ' ({n} waiting for user)',
    gapsDesc: 'gaps between a prototype and its spec recorded by the mock (endpoints/methods/parameters/fields missing from the spec); API Spec id = combined for all prototypes using it',
    optGapsAll: 'include resolved/ignored ones',
    optIgnore: 'ignore this gap (no need to propose it)',
    optReopen: 'reopen this gap',
    optGapsClear: 'clear all gaps of this prototype',
    noGaps: 'No gaps: every mock request matches the spec.',
    gapsCleared: '✓ {n} gaps of "{id}" cleared.',
    gapUpdated: '✓ {gap} is now {status}.',
    gapsHint: 'Propose it to the API Spec: prototyper api propose {id} --gap <id> ["explanation"]',
    gapProposed: 'proposed → {spec} {comment}',
    kindNoRoute: 'endpoint missing',
    kindNoMethod: 'method missing',
    kindUnknownParam: 'unknown query parameter',
    kindUnknownField: 'unknown body field',
    proposeDesc: 'propose what a prototype needs (a new endpoint/field or a change) to the API Spec it uses: becomes a comment on the API Spec, waiting for the agent',
    optFile: 'read the text from a file (`-` = stdin); use for multi-line text',
    optEndpoint: 'the endpoint needed, e.g. "GET /products/{id}/stock"',
    optOperation: 'an operationId already in the spec that should change',
    optGap: 'propose a gap from the mock (see: prototyper api gaps <id>)',
    optDraft: 'OpenAPI snippet file (paths + components, YAML/JSON; "-" = stdin) with the endpoint shape & example data; while the proposal is open, this prototype\'s mock answers it temporarily',
    fromProposal: 'proposal {comment} (temporary)',
    optAuthor: 'author name',
    optProposeRole: 'agent | user (default agent)',
    proposed: '✓ Proposal {comment} sent to API Spec "{spec}"{endpoint}.',
    proposedNext: '  Wait for the decision; when it is closed, "{id}" gets a comment to run api sync. Track it: prototyper api proposals {id}',
    proposalsDesc: 'proposals this prototype made to its API Spec, or proposals this API Spec received',
    optProposalsOpen: 'open ones only',
    noProposalsYet: 'No proposals yet.',
    proposalsHeaderSpec: 'Proposals for API Spec "{id}":',
    proposalsHeaderUse: 'Proposals from "{id}" to API Spec "{spec}":',
    fromLabel: 'from {from}',
    statusOpenWaitUser: 'open · waiting for user',
    statusOpenWaitAgent: 'open · waiting for agent',
    statusResolved: 'resolved',
    roleMustBe: '--role must be "user" or "agent"',
    whatProposal: 'proposal',
  },
});

const copyLabel = (a: SpecCopyAction | null): string =>
  a === 'created' ? t('copyCreated') : a === 'updated' ? t('copyUpdated') : a === 'unchanged' ? t('copyUnchanged') : a === 'kept' ? t('copyKept') : t('sourceMissing');

const versions = (r: { fromVersion: string | null; toVersion: string | null }) =>
  (r.fromVersion || r.toVersion) && r.fromVersion !== r.toVersion ? ` (${r.fromVersion ?? '?'} → ${r.toVersion ?? '?'})` : '';

/** Ringkasan dampak satu pemakai (api sync). */
function impactLines(r: SpecSyncResult, impact: ConsumerImpact): string[] {
  const out: string[] = [];
  const { breaking, warning, safe } = impact.counts;
  if (!breaking && !warning && !safe) return [t('impactNone')];
  out.push(t('impactCounts', { breaking, warning, safe, truncated: impact.truncated ? t('impactTruncated') : '' }));
  const used = impact.operations.filter((o) => o.used && o.severity !== 'safe');
  for (const o of used.slice(0, 8)) {
    const ref = o.used?.refs[0];
    out.push(t('impactUsed', { endpoint: o.endpoint, where: ref ? ` (${ref.file}:${ref.line})` : o.used?.via.includes('mock') ? ' (mock)' : '' }));
    const shown = o.changes.filter((c) => c.severity !== 'safe');
    for (const c of shown.slice(0, 5)) out.push(`      ${severityLabel(c.severity)}: ${describeChange(c)}`);
    if (shown.length > 5) out.push(t('impactMore', { n: shown.length - 5 }));
  }
  if (used.length > 8) out.push(t('impactMoreOps', { n: used.length - 8 }));
  if (!used.length && (breaking || warning)) out.push(t(impact.usedOperations ? 'impactUsedNone' : 'impactNotUsed'));
  if (r.notice) out.push(t(r.notice.replied ? 'noticeReplied' : 'noticeCreated', { comment: r.notice.comment, id: r.id }));
  else if (r.dryRun && used.length && r.action === 'updated') out.push(t('dryRunNotice', { id: r.id }));
  return out;
}

const stateLabel = (s: SpecCopyState | null): string =>
  s === 'ok' ? t('stateOk') : s === 'outdated' ? t('stateOutdated') : s === 'missing' ? t('stateMissing')
    : s === 'modified' ? t('stateModified') : s === 'conflict' ? t('stateConflict')
      : s === 'source-missing' ? t('sourceMissing') : t('notRegistered');

function formatProposal(c: Comment, showFrom: boolean): string {
  const st = c.status === 'resolved' ? t('statusResolved') : c.waitingFor === 'user' ? t('statusOpenWaitUser') : t('statusOpenWaitAgent');
  const ep = c.proposal ? proposalEndpoint(c.proposal) : '';
  const head = `  ${c.id.padEnd(4)} [${st}]${showFrom && c.proposal ? ` ${t('fromLabel', { from: c.proposal.from })}` : ''}${ep ? `  ${ep}` : ''}`;
  const lines = [head, `       ${c.text.split(/\r?\n/)[0]?.slice(0, 160) ?? ''}`];
  const last = [...c.replies].reverse().find((r) => r.text);
  if (last) lines.push(`       ↳ ${last.author}: ${last.text.replace(/\s+/g, ' ').slice(0, 160)}`);
  if (c.status === 'resolved' && c.resolution) lines.push(`       ✓ ${c.resolution.replace(/\s+/g, ' ').slice(0, 160)}`);
  return lines.join('\n');
}

/**
 * Request mock terbaru semua pemakai API Spec dari daemon (bila berjalan), untuk mendeteksi endpoint
 * yang dipakai saat `api sync`. Tanpa daemon: kosong (hanya pencarian di kode).
 */
async function mockLogs(ctx: Ctx): Promise<Map<string, MockEntry[]>> {
  const out = new Map<string, MockEntry[]>();
  if (!(await ctx.client.health().catch(() => false))) return out;
  for (const p of await ctx.registry.list()) {
    if (!p.manifest?.apiSpec?.use) continue;
    try {
      const v = await ctx.client.request<MockView>('GET', `/api/prototypes/${encodeURIComponent(p.id)}/mock?tail=300`);
      out.set(p.id, v.requests);
    } catch {
      /* prototype tanpa mock / daemon versi lama */
    }
  }
  return out;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
  return Buffer.concat(chunks).toString('utf8');
}

/** Perintah `prototyper api …`: API Spec yang dipakai bersama beberapa prototype. */
export function registerApiSpecCommands(program: Command, act: Act): void {
  const api = program.command('api').alias('api-spec').description(t('apiDesc')).addHelpText('after', t('apiHelp'));

  api
    .command('list')
    .alias('ls')
    .description(t('listDesc'))
    .action(
      act(async (ctx) => {
        const list = await listApiSpecs(ctx.registry);
        const locals = await listLocalApiSpecs(ctx.registry);
        if (ctx.json) return printJson({ apiSpecs: list, locals });
        if (!list.length && !locals.length) {
          console.log(t('noneYet'));
          return;
        }
        if (locals.length) {
          console.log(t('localHeader'));
          for (const l of locals) {
            const st = !l.exists ? t('notFound') : l.error ? ` — ${t('invalid', { error: l.error })}` : ` — ${t('opsCount', { n: l.operations })}`;
            console.log(`  · ${l.id}  ${l.file}${st}`);
          }
          if (list.length) console.log('');
        }
        for (const s of list) {
          const head = s.error ? t('invalid', { error: s.error }) : `${s.title}${s.version ? ` v${s.version}` : ''}, ${t('opsCount', { n: s.operations })}`;
          console.log(`${s.id}  ${s.file}  ${head}  (${s.path})`);
          if (s.docsOutdated) console.log(t('docsOutdated', { id: s.id }));
          if (s.proposals.open) console.log(t('proposalsInList', { n: s.proposals.open, wait: s.proposals.waitingUser ? t('proposalsWait', { n: s.proposals.waitingUser }) : '' }));
          if (!s.consumers.length) console.log(t('notUsedYet'));
          for (const c of s.consumers) {
            console.log(`  · ${c.id}  ${c.file ?? `${c.dir}/`}  ${c.changedHere ? t('changedHere') : c.outdated ? t('needsSync') : t('upToDate')}${c.gaps ? ` · ⚠ ${t('gapsInList', { n: c.gaps })}` : ''}`);
          }
        }
      }),
    );

  api
    .command('show <id>')
    .description(t('showDesc'))
    .action(
      act(async (ctx, [id]) => {
        const r = await prototypeSpec(ctx.registry, id ?? '');
        if (ctx.json) return printJson(r);
        const role = r.role === 'source' ? t('roleSource') : r.role === 'use' ? t('roleUse', { spec: r.apiSpec }) : t('roleLocal');
        console.log(`${r.id} (${role}): ${r.file}`);
        if (!r.spec) {
          console.log(`  ${r.error ?? ''}`);
          process.exitCode = 1;
          return;
        }
        console.log(`  ${r.spec.title}${r.spec.version ? ` v${r.spec.version}` : ''} · OpenAPI ${r.spec.openapi}`);
        if (!r.spec.operations.length) console.log(t('noOps'));
        const w = Math.max(0, ...r.spec.operations.map((o) => o.path.length));
        for (const o of r.spec.operations) {
          const extra = [o.operationId, o.summary].filter(Boolean).join(' — ');
          console.log(`  ${o.method.padEnd(6)} ${o.path.padEnd(w)}  ${extra}${o.deprecated ? ' (deprecated)' : ''}`);
        }
        if (r.spec.schemas.length) console.log(t('schemas', { names: r.spec.schemas.join(', ') }));
      }),
    );

  api
    .command('use <id> <apiSpec>')
    .description(t('useDesc'))
    .option('--dir <folder>', t('optDir'))
    .option('--force', t('optForce'))
    .action(
      act(async (ctx, [id, specId], cmd) => {
        const o = cmd.opts<{ dir?: string; force?: boolean }>();
        const r = await useApiSpec(ctx.registry, id ?? '', specId ?? '', { home: ctx.config.home, force: o.force === true, ...(o.dir ? { dir: o.dir } : {}) });
        if (ctx.json) return printJson(r);
        console.log(t('used', { id: r.id, spec: r.apiSpec, file: r.file, action: copyLabel(r.action) }));
        if (r.action === 'kept') console.log(t('keptHint', { id: r.id }));
        const m = (await ctx.registry.get(r.id))?.manifest;
        if (r.client && m) console.log(t('clientLine', { file: r.client, base: mockConfig(m)?.basePath ?? '-' }));
        for (const line of describeAgentFiles(r.agentFiles)) console.log(t('agentInstructions', { line }));
      }),
    );

  api
    .command('sync [id]')
    .description(t('syncDesc'))
    .option('--force', t('optForce'))
    .option('--dry-run', t('optDryRun'))
    .option('--no-notify', t('optNoNotify'))
    .action(
      act(async (ctx, [id], cmd) => {
        const o = cmd.opts<{ force?: boolean; dryRun?: boolean; notify?: boolean }>();
        const mock = await mockLogs(ctx);
        const results = await syncApiSpec(ctx.registry, id, {
          force: o.force === true,
          dryRun: o.dryRun === true,
          notify: o.notify !== false,
          mockLog: (pid) => mock.get(pid) ?? null,
        });
        if (ctx.json) return printJson(results);
        if (!results.length) console.log(t('noConsumers'));
        else if (o.dryRun) console.log(t('dryRunHead'));
        for (const r of results) {
          if (r.error) {
            console.log(`✗ ${r.id}: ${r.error}`);
            continue;
          }
          const changed = r.action === 'created' || r.action === 'updated';
          const label = r.dryRun && changed ? t(r.action === 'created' ? 'willCreate' : 'willUpdate') : copyLabel(r.action);
          console.log(`${changed ? (r.dryRun ? '→' : '✓') : r.action === 'kept' ? '!' : '·'} ${r.id} ← ${r.apiSpec}: ${r.file}${r.client ? ` + ${r.client}` : ''} ${label}${versions(r)}`);
          if (r.impact) for (const line of impactLines(r, r.impact)) console.log(line);
          if (r.action === 'kept') console.log(t('keptHint', { id: r.id }));
        }
        if (results.some((r) => r.error)) process.exitCode = 1;
      }),
    );

  api
    .command('status <id>')
    .description(t('statusDesc'))
    .action(
      act(async (ctx, [id]) => {
        const list = await listApiSpecs(ctx.registry);
        const c = list.flatMap((s) => s.consumers).find((x) => x.id === id);
        const own = list.find((s) => s.id === id);
        const local = (await listLocalApiSpecs(ctx.registry)).find((x) => x.id === id);
        if (ctx.json) return printJson(c ?? own ?? local ?? null);
        if (local) {
          const state = !local.exists ? t('notFound') : local.error ? ` — ${t('invalid', { error: local.error })}` : ` — ${t('opsCount', { n: local.operations })}`;
          console.log(t('usesOwn', { id: local.id, file: local.file, state }));
          return;
        }
        if (own) {
          console.log(t('isSpec', { id: own.id, consumers: own.consumers.map((x) => x.id).join(', ') || t('noneParen') }));
          return;
        }
        if (!c) {
          // Pemakai API Spec yang tidak terdaftar tidak muncul di daftar di atas.
          const p = await ctx.registry.require(id ?? '');
          const use = p.manifest?.apiSpec?.use;
          console.log(use ? t('usesUnregistered', { id: p.id, spec: use }) : t('noSpec', { id: p.id }));
          return;
        }
        console.log(t('usesStatus', { id: c.id, spec: c.use, file: c.file ?? `${c.dir}/`, state: stateLabel(c.state) }));
        if (c.found) {
          const latest = c.latestVersion && c.latestVersion !== c.version ? t('versionLatest', { version: c.latestVersion }) : '';
          console.log(`  ${t('versionLine', { version: c.version ?? t('noVersion'), latest })}`);
        }
      }),
    );

  api
    .command('local <id> [file]')
    .description(t('localDesc'))
    .action(
      act(async (ctx, [id, file]) => {
        if (!file) {
          const p = await ctx.registry.require(id ?? '');
          const skip = p.manifest?.apiSpec?.use ? [apiSpecDir(p.manifest)] : [];
          const candidates = await detectSpecCandidates(p.path, { skip });
          if (ctx.json) return printJson({ id: p.id, candidates, current: p.manifest?.apiSpec?.local ?? null });
          if (p.manifest?.apiSpec?.local) console.log(t('currentlyRecorded', { file: p.manifest.apiSpec.local }));
          if (!candidates.length) console.log(t('noCandidates'));
          else {
            console.log(t('candidatesHeader'));
            for (const c of candidates) console.log(`  ${c}`);
            console.log(t('recordWith', { id: p.id }));
          }
          return;
        }
        const r = await setLocalApiSpec(ctx.registry, id ?? '', file, { home: ctx.config.home });
        if (ctx.json) return printJson(r);
        console.log(t('localSet', { id: r.id, file: r.file }));
        if (r.replaced) console.log(t('replaces', { spec: r.replaced }));
        if (!r.exists) console.log(t('notYetExists'));
        else if (r.error) console.log(`  ${t('invalid', { error: r.error })}`);
        for (const line of describeAgentFiles(r.agentFiles)) console.log(t('agentInstructions', { line }));
      }),
    );

  api
    .command('docs <id>')
    .description(t('docsDesc'))
    .option('--create', t('optCreate'))
    .action(
      act(async (ctx, [id], cmd) => {
        const r = await updateSpecDocs(ctx.registry, id ?? '', { create: cmd.opts<{ create?: boolean }>().create === true });
        if (ctx.json) return printJson(r);
        const label = { created: t('docsCreated'), updated: t('docsUpdated'), unchanged: t('docsUnchanged'), skipped: t('docsSkipped') };
        for (const f of r.files) console.log(`${f.action === 'created' || f.action === 'updated' ? '✓' : '·'} ${f.file}: ${label[f.action]}`);
      }),
    );

  api
    .command('mock <id>')
    .description(t('mockDesc'))
    .option('-n, --tail <n>', t('optTail'), '30')
    .option('--clear', t('optClear'))
    .action(
      act(async (ctx, [id], cmd) => {
        const o = cmd.opts<{ tail: string; clear?: boolean }>();
        const enc = encodeURIComponent(id ?? '');
        if (o.clear) {
          await ctx.client.ensure();
          const r = await ctx.client.request<{ id: string }>('DELETE', `/api/prototypes/${enc}/mock/requests`);
          if (ctx.json) return printJson(r);
          console.log(t('cleared', { id: r.id }));
          return;
        }
        const n = Math.max(0, Math.min(300, Number.parseInt(o.tail, 10) || 30));
        let v: MockView;
        if (await ctx.client.health()) {
          v = await ctx.client.request<MockView>('GET', `/api/prototypes/${enc}/mock?tail=${n}`);
        } else {
          // Tanpa daemon: konfigurasi dari manifest, belum ada riwayat.
          const p = await ctx.registry.require(id ?? '');
          const cfg = p.manifest?.type === 'static' ? mockConfig(p.manifest) : null;
          const reason = cfg ? null : !p.manifest?.apiSpec ? 'no-spec' : p.manifest.apiSpec.mock === false ? 'disabled' : 'command';
          v = { id: p.id, enabled: !!cfg, reason, basePath: cfg?.basePath ?? null, delayMs: cfg?.delayMs ?? null, url: null, requests: [] };
          if (!ctx.json && cfg) console.log(t('daemonOff'));
        }
        if (ctx.json) return printJson(v);
        if (!v.enabled) {
          const why = v.reason === 'no-spec' ? t('reasonNoSpec') : v.reason === 'disabled' ? t('reasonDisabled') : t('reasonCommand');
          console.log(t('mockOff', { id: v.id, reason: why }));
          return;
        }
        const delay = v.delayMs ? t('mockDelay', { ms: v.delayMs }) : '';
        console.log(v.url ? t('mockAt', { id: v.id, url: `${v.url}/…`, delay }) : t('mockNotRunning', { id: v.id, base: v.basePath }));
        console.log(t('mockHint'));
        console.log('');
        if (!v.requests.length) {
          console.log(t('noRequests'));
          return;
        }
        for (const e of v.requests) {
          const d = new Date(e.ts);
          const ts = Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 8);
          const note =
            e.match === 'no-route' ? t('noRoute') : e.match === 'no-method' ? t('noMethod') : e.match === 'no-spec' ? t('noSpecFile') : [e.operationId, e.example && e.example !== 'example' ? `example=${e.example}` : null, e.proposal ? t('fromProposal', { comment: e.proposal }) : null].filter(Boolean).join(' ');
          console.log(`${ts} ${e.method.padEnd(6)} ${String(e.status).padEnd(3)} ${e.url}${note ? `  ${e.match === 'ok' ? '' : '⚠ '}${note}` : ''}${e.warning ? `  ⚠ ${e.warning}` : ''}`);
        }
      }),
    );

  api
    .command('gaps <id> [gap]')
    .description(t('gapsDesc'))
    .option('-a, --all', t('optGapsAll'))
    .option('--ignore', t('optIgnore'))
    .option('--reopen', t('optReopen'))
    .option('--clear', t('optGapsClear'))
    .action(
      act(async (ctx, [id, gapId], cmd) => {
        const o = cmd.opts<{ all?: boolean; ignore?: boolean; reopen?: boolean; clear?: boolean }>();
        const p = await ctx.registry.require(id ?? '');
        if (o.clear) {
          const n = await clearGaps(p.path);
          if (ctx.json) return printJson({ id: p.id, cleared: n });
          console.log(t('gapsCleared', { n, id: p.id }));
          return;
        }
        if (gapId && (o.ignore || o.reopen)) {
          const status: GapStatus = o.ignore ? 'ignored' : 'open';
          const g = await setGapStatus(p.path, gapId, p.id, status);
          if (ctx.json) return printJson(g);
          console.log(t('gapUpdated', { gap: g.id, status }));
          return;
        }
        const status = o.all ? 'all' : 'active';
        // API Spec: gabungan celah semua pemakainya.
        const isSource = p.manifest?.apiSpec?.source === true;
        const sources = isSource ? (await ctx.registry.list()).filter((c) => c.manifest?.apiSpec?.use === p.id) : [p];
        const gaps: Array<ApiGap & { from: string }> = [];
        for (const c of sources) for (const g of await listGaps(c.path, { status }).catch(() => [])) gaps.push({ ...g, from: c.id });
        const shown = gapId ? gaps.filter((g) => g.id === gapId) : gaps;
        if (ctx.json) return printJson({ id: p.id, gaps: shown });
        if (!shown.length) {
          console.log(t('noGaps'));
          return;
        }
        const kind = { 'no-route': t('kindNoRoute'), 'no-method': t('kindNoMethod'), 'unknown-param': t('kindUnknownParam'), 'unknown-field': t('kindUnknownField') };
        for (const g of shown) {
          const state = g.status === 'proposed' && g.proposal ? t('gapProposed', { spec: g.proposal.spec, comment: g.proposal.comment }) : g.status;
          console.log(`${g.id.padEnd(4)} ${isSource ? `${g.from}  ` : ''}${gapLabel(g)}  — ${kind[g.kind]}, ${g.count}×, ${state}`);
          console.log(`     ${g.sample}`);
        }
        if (p.manifest?.apiSpec?.use) console.log(`\n${t('gapsHint', { id: p.id })}`);
      }),
    );

  api
    .command('propose <id> [text]')
    .description(t('proposeDesc'))
    .option('-F, --file <path>', t('optFile'))
    .option('-e, --endpoint <endpoint>', t('optEndpoint'))
    .option('--operation <operationId>', t('optOperation'))
    .option('-g, --gap <gap>', t('optGap'))
    .option('--copy', t('optCopy'))
    .option('--spec <file>', t('optDraft'))
    .option('--author <name>', t('optAuthor'))
    .option('--role <role>', t('optProposeRole'))
    .action(
      act(async (ctx, [id, text], cmd) => {
        const o = cmd.opts<{ file?: string; endpoint?: string; operation?: string; gap?: string; copy?: boolean; spec?: string; author?: string; role?: string }>();
        if (o.role !== undefined && o.role !== 'user' && o.role !== 'agent') throw new AppError('BAD_REQUEST', t('roleMustBe'));
        const src: Source = o.role === 'user' ? { author: o.author ?? 'user', role: 'user' } : { ...AGENT_SOURCE, ...(o.author ? { author: o.author } : {}) };
        // Dengan --gap / --copy / --spec, teks boleh kosong (dibuat dari celah / perbedaan salinan / potongan spec).
        const draft = o.spec === undefined ? undefined : o.spec === '-' ? await readStdin() : await readFile(o.spec, 'utf8');
        const body = text !== undefined || o.file !== undefined || (!o.gap && !o.copy && draft === undefined) ? await resolveTextInput(text, o.file, t('whatProposal')) : '';
        const r = await proposeApiChange(ctx.registry, id ?? '', { text: body, endpoint: o.endpoint, operationId: o.operation, gap: o.gap, copy: o.copy === true, draft }, src);
        if (ctx.json) return printJson(r);
        const ep = r.comment.proposal ? proposalEndpoint(r.comment.proposal) : '';
        console.log(t('proposed', { comment: r.comment.id, spec: r.apiSpec, endpoint: ep ? ` (${ep})` : '' }));
        console.log(t('proposedNext', { id: r.id }));
      }),
    );

  api
    .command('proposals <id>')
    .description(t('proposalsDesc'))
    .option('--open', t('optProposalsOpen'))
    .action(
      act(async (ctx, [id], cmd) => {
        const r = await listProposals(ctx.registry, id ?? '', { status: cmd.opts<{ open?: boolean }>().open ? 'open' : 'all' });
        if (ctx.json) return printJson(r);
        console.log(r.role === 'spec' ? t('proposalsHeaderSpec', { id: r.id }) : t('proposalsHeaderUse', { id: r.id, spec: r.apiSpec }));
        if (!r.proposals.length) console.log(`  ${t('noProposalsYet')}`);
        for (const c of r.proposals) console.log(formatProposal(c, r.role === 'spec'));
      }),
    );

  api
    .command('detach <id>')
    .description(t('detachDesc'))
    .action(
      act(async (ctx, [id]) => {
        const r = await detachApiSpec(ctx.registry, id ?? '', { home: ctx.config.home });
        if (ctx.json) return printJson(r);
        if (r.local) console.log(t('detachedLocal', { id: r.id, file: r.local }));
        else console.log(t('detached', { id: r.id, spec: r.apiSpec, dir: r.dir }));
      }),
    );
}
