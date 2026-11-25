import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { syncAgentFiles, type AgentFileResult } from './agentfiles.js';
import { APP_DIR } from './appfiles.js';
import { CLIENT_FILE, generateClient } from './apiclient.js';
import { MOCK_DEFAULT_BASE, mockBasePath } from './openapi.js';
import { countOpenGaps } from './apigaps.js';
import { consumerImpact, notifySpecChange, type ConsumerImpact, type SpecChangeNotice } from './apiimpact.js';
import type { MockEntry } from './apimock.js';
import { baseEntry, combineStates, copyFileState, copySource, isChangedHere, readCopies, recordCopies, type CopyState } from './copybase.js';
import { apiSpecTemplateFiles } from './apispectemplate.js';
import { listComments } from './comments.js';
import { AppError, errorMessage } from './errors.js';
import { defineMessages, getProcessLocale } from './i18n.js';
import { MANIFEST_FILE, parseManifest, writeManifest, type Manifest } from './manifest.js';
import type { Registry, ResolvedPrototype } from './registry.js';

const t = defineMessages({
  id: {
    specNotRegistered: 'API Spec "{id}" tidak terdaftar. Lihat daftar: prototyper api list',
    specManifestInvalid: 'Manifest "{id}" tidak valid: {error}',
    notSpec: '"{id}" bukan API Spec. Buat dengan: prototyper new <id> -t api-spec',
    prototypeNotRegistered: 'Prototype "{id}" tidak terdaftar. Lihat daftar: prototyper list',
    manifestInvalidFixFirst: 'Manifest "{id}" tidak valid; perbaiki dulu: {error}',
    useSelf: 'API Spec tidak bisa memakai dirinya sendiri',
    specCannotUseSpec: '"{id}" adalah API Spec; API Spec tidak memakai API Spec lain',
    localNothingToSync: '"{id}" memakai spec sendiri ({file}); tidak ada yang perlu disinkronkan',
    notUsingSpecYet: '"{id}" belum memakai API Spec. Pasang dengan: prototyper api use {id} <api-spec>',
    isSpecChangeRole: '"{id}" adalah API Spec; ubah perannya lewat prototyper.json bila memang perlu',
    notUsingSpec: '"{id}" tidak memakai API Spec',
    localRequired: 'Isi lokasi file spec OpenAPI (.yaml/.yml/.json), relatif ke folder prototype',
    alreadySpec: '"{id}" sudah merupakan API Spec; file spec-nya diatur lewat apiSpec.file',
    noSpec: '"{id}" tidak punya API Spec',
    fileMissing: 'File spec tidak ditemukan: {file}',
    notObject: 'isi spec bukan objek YAML/JSON',
    notOpenApi: 'bukan OpenAPI 3.x (field "openapi" harus diawali "3.", mis. "3.1.0")',
    noTitle: 'info.title wajib diisi',
    noPaths: 'paths harus berupa objek',
    parseFailed: 'spec tidak bisa dibaca: {message}',
    copyHeader: 'Disalin dari API Spec "{spec}" oleh Prototyper — jangan diedit di sini (akan tertimpa). Ubah di API Spec, lalu: prototyper api sync {id}',
  },
  en: {
    specNotRegistered: 'API Spec "{id}" is not registered. See the list: prototyper api list',
    specManifestInvalid: 'Manifest "{id}" is invalid: {error}',
    notSpec: '"{id}" is not an API Spec. Create one with: prototyper new <id> -t api-spec',
    prototypeNotRegistered: 'Prototype "{id}" is not registered. See the list: prototyper list',
    manifestInvalidFixFirst: 'Manifest "{id}" is invalid; fix it first: {error}',
    useSelf: 'An API Spec cannot use itself',
    specCannotUseSpec: '"{id}" is an API Spec; API Specs do not use other API Specs',
    localNothingToSync: '"{id}" uses its own spec ({file}); there is nothing to sync',
    notUsingSpecYet: '"{id}" does not use an API Spec yet. Set one up with: prototyper api use {id} <api-spec>',
    isSpecChangeRole: '"{id}" is an API Spec; change its role in prototyper.json if needed',
    notUsingSpec: '"{id}" does not use an API Spec',
    localRequired: 'Specify the OpenAPI spec file (.yaml/.yml/.json), relative to the prototype folder',
    alreadySpec: '"{id}" is already an API Spec; its spec file is set in apiSpec.file',
    noSpec: '"{id}" has no API Spec',
    fileMissing: 'Spec file not found: {file}',
    notObject: 'the spec is not a YAML/JSON object',
    notOpenApi: 'not OpenAPI 3.x (the "openapi" field must start with "3.", e.g. "3.1.0")',
    noTitle: 'info.title is required',
    noPaths: 'paths must be an object',
    parseFailed: 'the spec could not be read: {message}',
    copyHeader: 'Copied from API Spec "{spec}" by Prototyper — do not edit here (it will be overwritten). Change the API Spec, then: prototyper api sync {id}',
  },
});

/**
 * API Spec = prototype biasa (template `api-spec`) dengan `apiSpec.source: true`: kontrak API
 * berupa satu file OpenAPI 3.x, dengan halaman dokumentasi sebagai pratinjau. Prototype lain
 * memakainya lewat `apiSpec.use`: file spec disalin ke folder `apiSpec.dir` (default `api/`) agar
 * agent di prototype itu memakai endpoint, field, dan contoh data yang sama. Polanya sama dengan
 * desain sistem (designsystem.ts): salinan, bukan tautan, supaya prototype tetap mandiri.
 */
export const SPEC_DEFAULT_FILE = 'openapi.yaml';
export const SPEC_DEFAULT_DIR = 'api';
/** Path di server static prototype yang mengembalikan spec prototype itu sebagai JSON. */
export const SPEC_JSON_PATH = '/__prototyper/api-spec.json';
/** Renderer Markdown Web UI, dipakai halaman docs untuk `description` (CommonMark di OpenAPI). */
export const SPEC_MARKDOWN_PATH = '/__prototyper/markdown.js';
const MARKDOWN_FILE = path.join(APP_DIR, 'web', 'markdown.js');
export const readMarkdownScript = (): Promise<string> => fs.readFile(MARKDOWN_FILE, 'utf8');

type SpecManifest = NonNullable<Manifest['apiSpec']>;
export type Valid = ResolvedPrototype & { manifest: Manifest };

const toPosix = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');

export function isApiSpec(m: Manifest | null | undefined): boolean {
  return m?.apiSpec?.source === true;
}

/** File spec milik API Spec, relatif ke foldernya (posix). */
export function apiSpecFile(m: Manifest): string {
  return toPosix(m.apiSpec?.file ?? SPEC_DEFAULT_FILE);
}

/** Folder salinan di prototype pemakai (posix). */
export function apiSpecDir(m: Manifest): string {
  return toPosix(m.apiSpec?.dir ?? SPEC_DEFAULT_DIR);
}

/**
 * File spec yang "dimiliki" prototype ini, relatif ke foldernya: file sumber (API Spec) atau
 * spec sendiri (local). Pemakai butuh registry untuk tahu nama salinannya (lihat consumerStatus).
 */
export function ownSpecFile(m: Manifest): string | null {
  if (m.apiSpec?.source) return apiSpecFile(m);
  if (m.apiSpec?.local) return toPosix(m.apiSpec.local);
  return null;
}

// ---------- Mock server (apimock.ts) ----------

// mockConfig dkk. tinggal di openapi.ts (dipakai juga agentfiles.ts tanpa siklus impor).
export { MOCK_DEFAULT_BASE, mockBasePath, mockConfig, type MockConfig } from './openapi.js';

/**
 * File spec yang dipakai mock, relatif ke folder prototype: miliknya sendiri, atau salinan di
 * folder `apiSpec.dir` pemakai (nama file sama dengan file API Spec; ditebak tanpa registry:
 * `openapi.yaml` dulu, lalu file .yaml/.yml/.json pertama yang berisi `openapi:`).
 */
export async function effectiveSpecFile(dir: string, m: Manifest): Promise<string | null> {
  const own = ownSpecFile(m);
  if (own) return own;
  if (!m.apiSpec?.use) return null;
  const sub = apiSpecDir(m);
  let names: string[];
  try {
    names = (await fs.readdir(path.join(dir, ...sub.split('/')))).sort();
  } catch {
    return null;
  }
  if (names.includes(SPEC_DEFAULT_FILE)) return path.posix.join(sub, SPEC_DEFAULT_FILE);
  for (const n of names) {
    if (!SPEC_EXT.test(n)) continue;
    if (SPEC_MARK.test(await readHead(path.join(dir, ...sub.split('/'), n)))) return path.posix.join(sub, n);
  }
  return null;
}

/** Jumlah usulan open di API Spec (komentar `proposal`, apiproposals.ts). File rusak = 0. */
async function countProposals(dir: string): Promise<{ open: number; waitingUser: number }> {
  try {
    const open = (await listComments(dir, { status: 'open' })).filter((c) => c.proposal);
    return { open: open.length, waitingUser: open.filter((c) => c.waitingFor === 'user').length };
  } catch {
    return { open: 0, waitingUser: 0 };
  }
}

// ---------- Membaca spec ----------

export const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

export interface SpecOperation {
  method: string;
  path: string;
  operationId: string | null;
  summary: string | null;
  tags: string[];
  deprecated: boolean;
}

export interface SpecSummary {
  openapi: string;
  title: string;
  version: string | null;
  description: string | null;
  operations: SpecOperation[];
  /** Nama skema di components.schemas. */
  schemas: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

/** Parse teks spec (YAML atau JSON menurut nama file). Melempar AppError INVALID_SPEC. */
export function parseSpecText(text: string, file: string): Record<string, unknown> {
  let doc: unknown;
  try {
    const clean = text.replace(/^﻿/, '');
    doc = /\.json$/i.test(file) ? JSON.parse(clean) : parseYaml(clean);
  } catch (err) {
    throw new AppError('INVALID_SPEC', t('parseFailed', { message: errorMessage(err).split('\n')[0] ?? '' }));
  }
  if (!isObj(doc)) throw new AppError('INVALID_SPEC', t('notObject'));
  return doc;
}

/** Periksa struktur dasar OpenAPI 3.x dan ringkas operasinya. Melempar AppError INVALID_SPEC. */
export function summarizeSpec(doc: Record<string, unknown>): SpecSummary {
  const problems: string[] = [];
  const openapi = typeof doc.openapi === 'string' ? doc.openapi : '';
  if (!openapi.startsWith('3.')) problems.push(t('notOpenApi'));
  const info = isObj(doc.info) ? doc.info : {};
  const title = strOrNull(info.title);
  if (!title) problems.push(t('noTitle'));
  const paths = doc.paths === undefined ? {} : doc.paths;
  if (!isObj(paths)) problems.push(t('noPaths'));
  if (problems.length) throw new AppError('INVALID_SPEC', problems.join('; '), problems);

  const operations: SpecOperation[] = [];
  for (const [p, item] of Object.entries(paths as Record<string, unknown>)) {
    if (!isObj(item)) continue;
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (!isObj(op)) continue;
      operations.push({
        method: method.toUpperCase(),
        path: p,
        operationId: strOrNull(op.operationId),
        summary: strOrNull(op.summary),
        tags: Array.isArray(op.tags) ? op.tags.filter((x): x is string => typeof x === 'string') : [],
        deprecated: op.deprecated === true,
      });
    }
  }
  const components = isObj(doc.components) ? doc.components : {};
  const schemas = isObj(components.schemas) ? Object.keys(components.schemas) : [];
  return {
    openapi,
    title: title ?? '',
    version: strOrNull(info.version),
    description: strOrNull(info.description),
    operations,
    schemas,
  };
}

export interface SpecReadResult {
  /** Relatif ke folder prototype (posix). */
  file: string;
  exists: boolean;
  /** Dokumen lengkap (untuk halaman dokumentasi); null bila tidak ada/tidak valid. */
  doc: Record<string, unknown> | null;
  summary: SpecSummary | null;
  error: string | null;
}

/** Baca & ringkas file spec di folder prototype. Tidak melempar untuk file hilang/tidak valid. */
export async function readSpec(dir: string, rel: string): Promise<SpecReadResult> {
  const file = toPosix(rel);
  let text: string;
  try {
    text = await fs.readFile(path.join(dir, ...file.split('/')), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { file, exists: false, doc: null, summary: null, error: t('fileMissing', { file }) };
    throw err;
  }
  try {
    const doc = parseSpecText(text, file);
    return { file, exists: true, doc, summary: summarizeSpec(doc), error: null };
  } catch (err) {
    return { file, exists: true, doc: null, summary: null, error: errorMessage(err) };
  }
}

// ---------- Salinan di pemakai ----------

/** Baris pembuka salinan YAML (JSON tidak punya komentar, jadi disalin apa adanya). */
export function copyHeader(file: string, specId: string, consumerId: string): string {
  if (!/\.ya?ml$/i.test(file)) return '';
  return `# ${t.in(getProcessLocale(), 'copyHeader', { spec: specId, id: consumerId })}\n`;
}

/** Lihat copybase.ts: modified = salinan diubah di prototype pemakai, conflict = diubah di sana & sumbernya juga berubah. */
export type SpecCopyState = CopyState;
/** kept = salinan diubah di prototype pemakai sehingga tidak ditimpa (pakai force). */
export type SpecCopyAction = 'created' | 'updated' | 'unchanged' | 'kept' | 'source-missing';

export interface SpecConsumerStatus {
  id: string;
  name: string;
  use: string;
  dir: string;
  /** Salinan spec, relatif ke folder pemakai (posix); null bila API Spec tidak ditemukan. */
  file: string | null;
  /** client.js yang dibuat dari spec (posix); null bila spec tidak ditemukan/tidak valid. */
  client: string | null;
  /** API Spec yang dipakai terdaftar & valid. */
  found: boolean;
  state: SpecCopyState | null;
  /** API Spec lebih baru atau salinan belum ada (perlu `api sync`). */
  outdated: boolean;
  /** Salinan (spec/client.js) diubah di prototype ini (modified/conflict): `api sync` tidak menimpanya tanpa --force. */
  changedHere: boolean;
  /** Celah open yang dicatat mock pemakai (request yang tidak cocok spec, lihat apigaps.ts). */
  gaps: number;
  /** `info.version` salinan di prototype ini; null bila belum ada/tidak terbaca/tanpa versi. */
  version: string | null;
  /** `info.version` spec terbaru di API Spec. */
  latestVersion: string | null;
}

export interface ApiSpecInfo {
  id: string;
  name: string;
  description: string | null;
  path: string;
  file: string;
  exists: boolean;
  error: string | null;
  title: string | null;
  version: string | null;
  operations: number;
  /** docs.js/docs.css berbeda dari template versi ini (perbarui dengan `api docs <id>`). */
  docsOutdated: boolean;
  consumers: SpecConsumerStatus[];
  /** Usulan dari pemakai (komentar `proposal`) yang masih open; waitingUser = menunggu pengguna. */
  proposals: { open: number; waitingUser: number };
}

interface CopyPlan {
  rel: string;
  src: string;
  dest: string;
  /** client.js yang dibuat dari spec (relatif & absolut). */
  clientRel: string;
  clientDest: string;
  basePath: string;
}

function plan(spec: Valid, consumer: ResolvedPrototype, dir: string): CopyPlan {
  const file = apiSpecFile(spec.manifest);
  const rel = path.posix.join(dir, path.posix.basename(file));
  const clientRel = path.posix.join(dir, CLIENT_FILE);
  return {
    rel,
    src: path.join(spec.path, ...file.split('/')),
    dest: path.join(consumer.path, ...rel.split('/')),
    clientRel,
    clientDest: path.join(consumer.path, ...clientRel.split('/')),
    basePath: consumer.manifest ? mockBasePath(consumer.manifest) : MOCK_DEFAULT_BASE,
  };
}

async function readOrNull(file: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

interface Expected {
  spec: Buffer;
  /** null bila spec tidak bisa diparse (client lama dibiarkan). */
  client: Buffer | null;
}

async function expected(p: CopyPlan, specId: string, consumerId: string): Promise<Expected | null> {
  const src = await readOrNull(p.src);
  if (!src) return null;
  let client: Buffer | null = null;
  try {
    const doc = parseSpecText(src.toString('utf8'), p.rel);
    summarizeSpec(doc);
    const code = generateClient(doc, { spec: specId, consumer: consumerId, basePath: p.basePath, file: p.clientRel, locale: getProcessLocale() });
    client = Buffer.from(code, 'utf8');
  } catch {
    /* spec tidak valid: hanya file spec yang disalin */
  }
  return { spec: Buffer.concat([Buffer.from(copyHeader(p.rel, specId, consumerId), 'utf8'), src]), client };
}

interface Have {
  spec: Buffer | null;
  client: Buffer | null;
  /** Gabungan status spec + client.js terhadap sumber dan catatan salinan terakhir (copybase.ts). */
  state: CopyState;
  /** Salinan sudah dicatat (ada titik acuan untuk membedakan modified dari outdated). */
  recorded: boolean;
}

/** `info.version` dari isi file spec; null bila tidak terbaca. */
function versionOf(buf: Buffer | null, file: string): string | null {
  if (!buf) return null;
  try {
    const doc = parseSpecText(buf.toString('utf8'), file);
    const v = isObj(doc.info) ? doc.info.version : null;
    return typeof v === 'string' && v.trim() ? v : typeof v === 'number' ? String(v) : null;
  } catch {
    return null;
  }
}

/** Dokumen spec dari isi file; null bila tidak valid. */
function docOf(buf: Buffer, file: string): Record<string, unknown> | null {
  try {
    const doc = parseSpecText(buf.toString('utf8'), file);
    summarizeSpec(doc);
    return doc;
  } catch {
    return null;
  }
}

/** Isi salinan spec & client.js saat ini dan statusnya. */
async function copyState(p: CopyPlan, want: Expected, consumerDir: string, source: string): Promise<Have> {
  const copies = await readCopies(consumerDir);
  const spec = await readOrNull(p.dest);
  const client = want.client ? await readOrNull(p.clientDest) : null;
  const states = [copyFileState(want.spec, spec, baseEntry(copies, p.rel), source)];
  if (want.client) states.push(copyFileState(want.client, client, baseEntry(copies, p.clientRel), source));
  const recorded = baseEntry(copies, p.rel)?.source === source;
  return { spec, client, state: combineStates(states), recorded };
}

/** Catat isi yang sekarang sama dengan sumber (titik acuan status berikutnya). */
function record(p: CopyPlan, want: Expected, consumerDir: string, source: string): Promise<void> {
  return recordCopies(consumerDir, source, [
    { rel: p.rel, content: want.spec },
    ...(want.client ? [{ rel: p.clientRel, content: want.client }] : []),
  ]);
}

export function requireSpec(list: ResolvedPrototype[], specId: string): Valid {
  const s = list.find((p) => p.id === specId);
  if (!s) throw new AppError('NOT_FOUND', t('specNotRegistered', { id: specId }));
  if (!s.manifest) throw new AppError('BAD_REQUEST', t('specManifestInvalid', { id: specId, error: s.error ?? '' }));
  if (!isApiSpec(s.manifest)) throw new AppError('BAD_REQUEST', t('notSpec', { id: specId }));
  return s as Valid;
}

export function requireValid(list: ResolvedPrototype[], id: string): Valid {
  const p = list.find((x) => x.id === id);
  if (!p) throw new AppError('NOT_FOUND', t('prototypeNotRegistered', { id }));
  if (!p.manifest) throw new AppError('BAD_REQUEST', t('manifestInvalidFixFirst', { id, error: p.error ?? '' }));
  return p as Valid;
}

/** Status salinan spec di satu prototype pemakai (tanpa menulis apa pun). */
export async function specConsumerStatus(list: ResolvedPrototype[], consumer: Valid): Promise<SpecConsumerStatus> {
  const use = consumer.manifest.apiSpec?.use ?? '';
  const dir = apiSpecDir(consumer.manifest);
  const base = { id: consumer.id, name: consumer.manifest.name, use, dir };
  const spec = list.find((p) => p.id === use);
  const gaps = await countOpenGaps(consumer.path);
  if (!spec?.manifest || !isApiSpec(spec.manifest)) {
    return { ...base, file: null, client: null, found: false, state: null, outdated: false, changedHere: false, gaps, version: null, latestVersion: null };
  }
  const p = plan(spec as Valid, consumer, dir);
  const source = copySource('api-spec', use);
  const want = await expected(p, use, consumer.id);
  const have = want ? await copyState(p, want, consumer.path, source) : null;
  const state: SpecCopyState = !want || !have ? 'source-missing' : have.state;
  // Salinan lama (sebelum ada catatan) yang masih sama dengan sumber: catat sekarang sebagai titik acuan.
  if (want && have?.state === 'ok' && !have.recorded) await record(p, want, consumer.path, source).catch(() => {});
  return {
    ...base,
    file: p.rel,
    client: want?.client ? p.clientRel : null,
    found: true,
    state,
    outdated: state === 'outdated' || state === 'missing',
    changedHere: isChangedHere(state),
    gaps,
    version: versionOf(have?.spec ?? null, p.rel),
    latestVersion: want ? versionOf(want.spec, p.rel) : null,
  };
}

/** Semua API Spec terdaftar beserta pemakainya. */
export async function listApiSpecs(registry: Registry): Promise<ApiSpecInfo[]> {
  const list = await registry.list();
  const out: ApiSpecInfo[] = [];
  for (const s of list) {
    const m = s.manifest;
    if (!m || !isApiSpec(m)) continue;
    const r = await readSpec(s.path, apiSpecFile(m));
    const consumers: SpecConsumerStatus[] = [];
    for (const c of list) {
      if (c.manifest?.apiSpec?.use === s.id) consumers.push(await specConsumerStatus(list, c as Valid));
    }
    out.push({
      id: s.id,
      name: m.name,
      description: m.description ?? null,
      path: s.path,
      file: r.file,
      exists: r.exists,
      error: r.error,
      title: r.summary?.title ?? null,
      version: r.summary?.version ?? null,
      operations: r.summary?.operations.length ?? 0,
      docsOutdated: (await docsFiles(s.path)).some((f) => f.state === 'outdated'),
      consumers,
      proposals: await countProposals(s.path),
    });
  }
  return out;
}

interface CopyResult {
  file: string;
  client: string | null;
  action: SpecCopyAction;
  /** Status salinan sebelum disalin. */
  state: SpecCopyState;
  /** `info.version` salinan sebelum disalin, dan spec yang disalin. */
  fromVersion: string | null;
  toVersion: string | null;
  /** Perbedaan salinan lama vs spec baru + endpoint terdampak yang dipakai pemakai; null bila tidak dihitung/tidak ada salinan lama. */
  impact: ConsumerImpact | null;
}

interface CopyOptions {
  force?: boolean;
  /** Hanya hitung apa yang akan terjadi; tidak ada file yang ditulis. */
  dryRun?: boolean;
  /** Hitung dampak perubahan (diff + pemakaian operasi). */
  impact?: boolean;
  mock?: MockEntry[] | null;
}

/**
 * Salin spec dan tulis client.js; hanya file yang berbeda yang ditulis. Salinan yang diubah di
 * prototype pemakai (modified/conflict) dibiarkan (`kept`) kecuali `force`.
 */
async function copySpec(spec: Valid, consumer: ResolvedPrototype, dir: string, opts: CopyOptions = {}): Promise<CopyResult> {
  const p = plan(spec, consumer, dir);
  const source = copySource('api-spec', spec.id);
  const want = await expected(p, spec.id, consumer.id);
  if (!want) return { file: p.rel, client: null, action: 'source-missing', state: 'source-missing', fromVersion: null, toVersion: null, impact: null };
  const have = await copyState(p, want, consumer.path, source);
  const client = want.client ? p.clientRel : null;
  const base = { file: p.rel, client, state: have.state, fromVersion: versionOf(have.spec, p.rel), toVersion: versionOf(want.spec, p.rel) };
  if (have.state === 'ok') {
    if (!have.recorded && !opts.dryRun) await record(p, want, consumer.path, source);
    return { ...base, action: 'unchanged', impact: null };
  }
  let impact: ConsumerImpact | null = null;
  if (opts.impact && have.spec && !have.spec.equals(want.spec)) {
    const before = docOf(have.spec, p.rel);
    const after = docOf(want.spec, p.rel);
    if (before && after) impact = await consumerImpact(consumer.path, before, after, { copyDir: dir, basePath: p.basePath, mock: opts.mock ?? null });
  }
  if (isChangedHere(have.state) && !opts.force) return { ...base, action: 'kept', impact };
  const action: SpecCopyAction = have.spec ? 'updated' : 'created';
  if (opts.dryRun) return { ...base, action, impact };
  await fs.mkdir(path.dirname(p.dest), { recursive: true });
  if (!have.spec?.equals(want.spec)) await fs.writeFile(p.dest, want.spec);
  if (want.client && !have.client?.equals(want.client)) await fs.writeFile(p.clientDest, want.client);
  await record(p, want, consumer.path, source);
  return { ...base, action, impact };
}

/** Ubah `apiSpec` di prototyper.json (isi mentah dipertahankan agar file tetap ringkas). */
async function writeSpecField(p: ResolvedPrototype, value: SpecManifest | undefined): Promise<Manifest> {
  const file = path.join(p.path, MANIFEST_FILE);
  const raw = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^﻿/, '')) as Record<string, unknown>;
  if (value === undefined) delete raw.apiSpec;
  else raw.apiSpec = value;
  const m = parseManifest(raw, file);
  await writeManifest(p.path, raw, { overwrite: true });
  return m;
}

export interface SpecUseResult {
  id: string;
  apiSpec: string;
  dir: string;
  file: string;
  client: string | null;
  action: SpecCopyAction;
  state: SpecCopyState;
  agentFiles: AgentFileResult[];
}

/**
 * Pasang API Spec ke prototype: salin file spec, catat di prototyper.json, lalu perbarui petunjuk
 * agent. Aman diulang (idempoten); salinan yang diubah di prototype ini tidak ditimpa tanpa `force`.
 */
export async function useApiSpec(
  registry: Registry,
  id: string,
  specId: string,
  opts: { dir?: string; home?: string; force?: boolean } = {},
): Promise<SpecUseResult> {
  const list = await registry.list();
  const spec = requireSpec(list, specId);
  const p = requireValid(list, id);
  if (p.id === spec.id) throw new AppError('BAD_REQUEST', t('useSelf'));
  if (isApiSpec(p.manifest)) throw new AppError('BAD_REQUEST', t('specCannotUseSpec', { id: p.id }));
  const dir = toPosix(opts.dir?.trim() || p.manifest.apiSpec?.dir || SPEC_DEFAULT_DIR);

  const value: SpecManifest = { use: spec.id, ...(dir !== SPEC_DEFAULT_DIR ? { dir } : {}) };
  const m = await writeSpecField(p, value); // validasi dir (relatif, tanpa "..") sebelum menyalin
  const r = await copySpec(spec, { ...p, manifest: m }, dir, { force: opts.force === true });
  const copied = { file: r.file, client: r.client, action: r.action, state: r.state };
  const agentFiles = await syncAgentFiles(p.path, m, { home: opts.home ?? registry.home });
  return { id: p.id, apiSpec: spec.id, dir, ...copied, agentFiles };
}

export interface SpecSyncResult {
  id: string;
  apiSpec: string;
  file: string | null;
  client: string | null;
  /** Yang dilakukan (atau, dengan dryRun, yang akan dilakukan). */
  action: SpecCopyAction | null;
  /** Status salinan sebelum disinkron; null bila gagal. */
  state: SpecCopyState | null;
  /** `info.version` salinan sebelum sinkron dan spec yang disalin. */
  fromVersion: string | null;
  toVersion: string | null;
  /** Perubahan spec bagi pemakai ini + endpoint terdampak yang dipakainya (lihat apiimpact.ts). */
  impact: ConsumerImpact | null;
  /** Komentar otomatis di pemakai untuk endpoint terdampak (bukan dryRun, salinan benar-benar diperbarui). */
  notice: SpecChangeNotice | null;
  dryRun: boolean;
  error: string | null;
}

export interface SpecSyncOptions {
  force?: boolean;
  /** Tampilkan dampak per pemakai tanpa menyalin atau membuat komentar. */
  dryRun?: boolean;
  /** false = jangan beri komentar otomatis ke pemakai yang terdampak. */
  notify?: boolean;
  /** Request mock terbaru per prototype (daemon), untuk mendeteksi operasi yang dipakai. */
  mockLog?: (id: string) => MockEntry[] | null;
}

/**
 * Salin ulang spec. `id` boleh prototype pemakai (hanya itu) atau API Spec (semua pemakainya);
 * tanpa id = semua pemakai. Salinan yang diubah di prototype pemakai dilewati (`kept`) kecuali `force`.
 * Setiap hasil berisi dampak perubahan; pemakai yang memakai endpoint yang berubah (breaking/perlu
 * dicek) mendapat komentar giliran agent, kecuali `dryRun` atau `notify: false`.
 */
export async function syncApiSpec(registry: Registry, id?: string, opts: SpecSyncOptions = {}): Promise<SpecSyncResult[]> {
  const list = await registry.list();
  let targets: ResolvedPrototype[];
  if (id) {
    const p = requireValid(list, id);
    if (isApiSpec(p.manifest)) targets = list.filter((c) => c.manifest?.apiSpec?.use === p.id);
    else if (p.manifest.apiSpec?.use) targets = [p];
    else if (p.manifest.apiSpec?.local) {
      throw new AppError('BAD_REQUEST', t('localNothingToSync', { id: p.id, file: p.manifest.apiSpec.local }));
    } else throw new AppError('BAD_REQUEST', t('notUsingSpecYet', { id: p.id }));
  } else {
    targets = list.filter((c) => c.manifest?.apiSpec?.use);
  }
  const out: SpecSyncResult[] = [];
  const dryRun = opts.dryRun === true;
  for (const c of targets) {
    const m = c.manifest as Manifest;
    const use = m.apiSpec?.use ?? '';
    try {
      const spec = requireSpec(list, use);
      const dir = apiSpecDir(m);
      const r = await copySpec(spec, c, dir, { force: opts.force === true, dryRun, impact: true, mock: opts.mockLog?.(c.id) ?? null });
      let notice: SpecChangeNotice | null = null;
      if (!dryRun && opts.notify !== false && r.action === 'updated' && r.impact?.affected.length) {
        notice = await notifySpecChange(c.path, { id: c.id, dir }, use, r.impact).catch(() => null);
      }
      out.push({ id: c.id, apiSpec: use, ...r, notice, dryRun, error: null });
    } catch (err) {
      out.push({
        id: c.id,
        apiSpec: use,
        file: null,
        client: null,
        action: null,
        state: null,
        fromVersion: null,
        toVersion: null,
        impact: null,
        notice: null,
        dryRun,
        error: errorMessage(err),
      });
    }
  }
  return out;
}

export interface SpecDetachResult {
  id: string;
  /** Id API Spec yang dilepas; null bila yang dilepas spec sendiri (local). */
  apiSpec: string | null;
  /** Folder salinan yang dibiarkan; null untuk local. */
  dir: string | null;
  /** File spec sendiri yang dilepas (file tidak disentuh). */
  local: string | null;
  agentFiles: AgentFileResult[];
}

/** Lepas API Spec dari prototype: hapus `apiSpec` dari manifest. Tidak ada file yang dihapus. */
export async function detachApiSpec(registry: Registry, id: string, opts: { home?: string } = {}): Promise<SpecDetachResult> {
  const p = requireValid(await registry.list(), id);
  const a = p.manifest.apiSpec;
  if (!a?.use && !a?.local) {
    throw new AppError('BAD_REQUEST', isApiSpec(p.manifest) ? t('isSpecChangeRole', { id: p.id }) : t('notUsingSpec', { id: p.id }));
  }
  const m = await writeSpecField(p, undefined);
  const agentFiles = await syncAgentFiles(p.path, m, { home: opts.home ?? registry.home });
  return {
    id: p.id,
    apiSpec: a.use ?? null,
    dir: a.use ? apiSpecDir(p.manifest) : null,
    local: a.local ? toPosix(a.local) : null,
    agentFiles,
  };
}

// ---------- Spec sendiri (apiSpec.local) ----------
// Prototype yang sudah punya file OpenAPI sendiri cukup mencatat lokasinya, agar agent memakainya
// (petunjuk di AGENTS.md) dan Web UI menampilkan endpointnya. Tidak ada yang disalin.

export interface SpecLocalStatus {
  id: string;
  name: string;
  file: string;
  exists: boolean;
  error: string | null;
  operations: number;
  /** Celah open yang dicatat mock (lihat apigaps.ts). */
  gaps: number;
}

export async function specLocalStatus(p: Valid): Promise<SpecLocalStatus> {
  const r = await readSpec(p.path, p.manifest.apiSpec?.local ?? '');
  const gaps = await countOpenGaps(p.path);
  return { id: p.id, name: p.manifest.name, file: r.file, exists: r.exists, error: r.error, operations: r.summary?.operations.length ?? 0, gaps };
}

/** Semua prototype yang mencatat spec sendiri. */
export async function listLocalApiSpecs(registry: Registry): Promise<SpecLocalStatus[]> {
  const out: SpecLocalStatus[] = [];
  for (const p of await registry.list()) {
    if (p.manifest?.apiSpec?.local) out.push(await specLocalStatus(p as Valid));
  }
  return out;
}

export interface SpecLocalResult extends SpecLocalStatus {
  /** Id API Spec bersama yang digantikan, bila sebelumnya memakai satu. */
  replaced: string | null;
  agentFiles: AgentFileResult[];
}

/** Catat file spec milik prototype sendiri (menggantikan `use` bila ada). */
export async function setLocalApiSpec(registry: Registry, id: string, file: string, opts: { home?: string } = {}): Promise<SpecLocalResult> {
  const p = requireValid(await registry.list(), id);
  if (isApiSpec(p.manifest)) throw new AppError('BAD_REQUEST', t('alreadySpec', { id: p.id }));
  const local = toPosix(file.trim());
  if (!local) throw new AppError('BAD_REQUEST', t('localRequired'));
  const m = await writeSpecField(p, { local }); // validasi path (relatif, .yaml/.yml/.json)
  const st = await specLocalStatus({ ...p, manifest: m });
  const agentFiles = await syncAgentFiles(p.path, m, { home: opts.home ?? registry.home });
  return { ...st, replaced: p.manifest.apiSpec?.use ?? null, agentFiles };
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.prototyper', 'dist', 'build', '.next', '.vite', 'coverage']);
const SPEC_EXT = /\.(ya?ml|json)$/i;
const SPEC_MARK = /^\s*["']?(openapi|swagger)["']?\s*:/m;

/**
 * Tebak file spec OpenAPI di folder prototype: file .yaml/.yml/.json yang berisi field `openapi`
 * (atau `swagger`) di tingkat atas. Maks. 4 tingkat; `skip` = folder yang dilewati (mis. salinan).
 */
export async function detectSpecCandidates(dir: string, opts: { skip?: string[]; limit?: number } = {}): Promise<string[]> {
  const skip = new Set((opts.skip ?? []).map(toPosix));
  const limit = opts.limit ?? 12;
  const found: string[] = [];
  let checked = 0;
  async function walk(rel: string, depth: number): Promise<void> {
    if (depth > 4 || checked > 300) return;
    let entries;
    try {
      entries = await fs.readdir(path.join(dir, ...rel.split('/').filter(Boolean)), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith('.') || skip.has(r)) continue;
        await walk(r, depth + 1);
      } else if (e.isFile() && SPEC_EXT.test(e.name) && !/^(package|package-lock|tsconfig|jsconfig|prototyper)\.json$/i.test(e.name)) {
        checked++;
        const head = await readHead(path.join(dir, ...r.split('/')));
        if (SPEC_MARK.test(head)) found.push(r);
      }
    }
  }
  await walk('', 1);
  const byDepth = (a: string, b: string) => a.split('/').length - b.split('/').length || a.localeCompare(b);
  return found.sort(byDepth).slice(0, limit);
}

async function readHead(file: string): Promise<string> {
  const fh = await fs.open(file, 'r').catch(() => null);
  if (!fh) return '';
  try {
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await fh.close();
  }
}

// ---------- Ringkasan spec untuk satu prototype (Web UI / CLI `api show`) ----------

export interface PrototypeSpec {
  id: string;
  role: 'source' | 'use' | 'local';
  /** Id API Spec yang dipakai (role use). */
  apiSpec: string | null;
  file: string;
  exists: boolean;
  error: string | null;
  spec: SpecSummary | null;
}

/** Spec yang berlaku untuk sebuah prototype: miliknya, salinannya, atau spec sendiri. */
export async function prototypeSpec(registry: Registry, id: string): Promise<PrototypeSpec> {
  const list = await registry.list();
  const p = requireValid(list, id);
  const a = p.manifest.apiSpec;
  let role: PrototypeSpec['role'];
  let file: string;
  if (a?.source) {
    role = 'source';
    file = apiSpecFile(p.manifest);
  } else if (a?.local) {
    role = 'local';
    file = toPosix(a.local);
  } else if (a?.use) {
    role = 'use';
    const st = await specConsumerStatus(list, p);
    // API Spec tidak terdaftar: tebak nama salinan dari nama default.
    file = st.file ?? path.posix.join(apiSpecDir(p.manifest), SPEC_DEFAULT_FILE);
  } else {
    throw new AppError('BAD_REQUEST', t('noSpec', { id: p.id }));
  }
  const r = await readSpec(p.path, file);
  return { id: p.id, role, apiSpec: a?.use ?? null, file: r.file, exists: r.exists, error: r.error, spec: r.summary };
}

// ---------- Halaman dokumentasi API Spec ----------
// docs.js & docs.css berasal dari template; API Spec lama memakai salinan versi lama. File yang tidak
// ada dianggap sengaja diganti (halaman docs sendiri) dan tidak dibuat ulang kecuali diminta.

export const DOCS_FILES = ['docs.js', 'docs.css'] as const;
export type DocsFileState = 'ok' | 'outdated' | 'missing';

async function docsFiles(dir: string): Promise<Array<{ file: string; state: DocsFileState; want: string }>> {
  const tpl = apiSpecTemplateFiles('');
  const out = [];
  for (const file of DOCS_FILES) {
    const want = tpl[file] ?? '';
    const have = await readOrNull(path.join(dir, file));
    out.push({ file, want, state: (!have ? 'missing' : have.toString('utf8') === want ? 'ok' : 'outdated') as DocsFileState });
  }
  return out;
}

export interface SpecDocsResult {
  id: string;
  files: Array<{ file: string; action: 'created' | 'updated' | 'unchanged' | 'skipped' }>;
}

/**
 * Perbarui halaman dokumentasi API Spec ke template versi ini (docs.js, docs.css). openapi.yaml dan
 * index.html tidak disentuh. File yang tidak ada dilewati kecuali `create: true`.
 */
export async function updateSpecDocs(registry: Registry, id: string, opts: { create?: boolean } = {}): Promise<SpecDocsResult> {
  const p = requireSpec(await registry.list(), id);
  const files: SpecDocsResult['files'] = [];
  for (const f of await docsFiles(p.path)) {
    if (f.state === 'ok') files.push({ file: f.file, action: 'unchanged' });
    else if (f.state === 'missing' && !opts.create) files.push({ file: f.file, action: 'skipped' });
    else {
      await fs.writeFile(path.join(p.path, f.file), f.want, 'utf8');
      files.push({ file: f.file, action: f.state === 'missing' ? 'created' : 'updated' });
    }
  }
  return { id: p.id, files };
}
