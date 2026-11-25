import { promises as fs } from 'node:fs';
import path from 'node:path';
import { clientFunctions } from './apiclient.js';
import { describeChange, diffSpecs, opKey, severityLabel, type ChangeSeverity, type SpecChange, type SpecDiff } from './apidiff.js';
import type { MockEntry } from './apimock.js';
import { addComment, listComments, replyComment, type Source } from './comments.js';
import { defineMessages, getProcessLocale } from './i18n.js';
import { listOperations, type Obj } from './openapi.js';

/**
 * Dampak perubahan API Spec pada satu prototype pemakai (ROADMAP #6 tahap D): perbedaan salinan
 * lama vs spec baru (apidiff.ts) digabung dengan **operasi yang benar-benar dipakai** prototype itu.
 * Pemakaian dicari dari:
 * - kode prototype: panggilan fungsi `client.js` (nama dari operationId) dan path endpoint yang
 *   disebut di string (`'/__api/produk'`, `` `${base}/produk/${id}` ``); method diambil dari
 *   `method: 'POST'` di dekatnya, tanpa itu GET;
 * - log mock (bila daemon berjalan): request yang cocok dengan operasi.
 * Folder salinan (`api/`), node_modules, build, dan folder tersembunyi dilewati.
 */

export type UsageVia = 'client' | 'path' | 'mock';

export interface UsageRef {
  /** Relatif ke folder prototype (posix). */
  file: string;
  line: number;
}

export interface OperationUse {
  via: UsageVia[];
  /** Contoh lokasi pemakaian di kode (maks. 3). */
  refs: UsageRef[];
}

const CODE_EXT = /\.(html?|[cm]?[jt]sx?|vue|svelte|astro)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', '.prototyper', 'dist', 'build', '.next', '.vite', 'coverage', 'out']);
export const USAGE_LIMITS = { files: 1500, bytes: 1_000_000, refs: 3 } as const;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HTTP_WORDS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'].join('|');
/** `method: 'POST'` (fetch) atau `axios.post(` / `http.put(` di dekat path. */
const METHOD_HINT = new RegExp(String.raw`method\s*:\s*['"\x60](${HTTP_WORDS})['"\x60]|\b(?:axios|https?|api|client|ky|\$http)\.(${HTTP_WORDS})\s*\(`, 'i');

/** Regex path endpoint di string kode. Segmen `{param}` = isi apa pun / `${…}`; segmen param terakhir boleh berupa "/" saja ('/produk/' + id). */
function pathPattern(p: string, basePath: string): RegExp | null {
  const segs = p.split('/').filter(Boolean);
  if (!segs.length) return null;
  const PARAM = String.raw`(?:\$\{[^}]*\}|[^/\s'"\x60?#)]+)`;
  const body = segs
    .map((s, i) => {
      if (/^\{[^}]*\}$/.test(s)) return i === segs.length - 1 ? `(?:/${PARAM}/?|/)` : `/${PARAM}`;
      // Segmen campuran ("file.{ext}"): bagian {..} jadi param.
      return `/${s.split(/(\{[^}]*\})/).map((x) => (/^\{[^}]*\}$/.test(x) ? PARAM : escapeRe(x))).join('')}`;
    })
    .join('');
  const before = [String.raw`['"\x60}]`, ...(basePath ? [escapeRe(basePath)] : [])].join('|');
  return new RegExp(`(?<=${before})${body}(?=['"\\x60?#]|\\$\\{)`, 'g');
}

/** Regex pemanggilan fungsi client: `daftarProduk(`, `api.daftarProduk`, `import { daftarProduk }`. */
function namePattern(name: string): RegExp {
  const n = escapeRe(name);
  return new RegExp(String.raw`(?<![\w$.])${n}\s*\(|\.${n}(?![\w$])|[{,]\s*${n}\s*(?:[,}]|as\b)`);
}

async function codeFiles(dir: string, skip: Set<string>): Promise<string[]> {
  const out: string[] = [];
  async function walk(rel: string, depth: number): Promise<void> {
    if (depth > 8 || out.length >= USAGE_LIMITS.files) return;
    let entries;
    try {
      entries = await fs.readdir(path.join(dir, ...rel.split('/').filter(Boolean)), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith('.') || skip.has(r.toLowerCase())) continue;
        await walk(r, depth + 1);
      } else if (e.isFile() && CODE_EXT.test(e.name)) {
        out.push(r);
        if (out.length >= USAGE_LIMITS.files) return;
      }
    }
  }
  await walk('', 0);
  return out;
}

export interface UsageScanOptions {
  /** Folder salinan spec (dilewati), relatif ke folder prototype. */
  copyDir: string;
  /** Path dasar mock, mis. "/__api". */
  basePath: string;
  /** Request mock terbaru prototype ini (dari daemon); undefined bila tidak tersedia. */
  mock?: MockEntry[] | null;
}

/**
 * Operasi di `doc` (spec yang dipakai kode sekarang, yaitu salinan lama) yang dipakai prototype.
 * Kunci = opKey ("GET /produk/{}").
 */
export async function scanUsage(dir: string, doc: Obj, opts: UsageScanOptions): Promise<Map<string, OperationUse>> {
  const used = new Map<string, OperationUse>();
  const mark = (key: string, via: UsageVia, ref?: UsageRef) => {
    let u = used.get(key);
    if (!u) used.set(key, (u = { via: [], refs: [] }));
    if (!u.via.includes(via)) u.via.push(via);
    if (ref && u.refs.length < USAGE_LIMITS.refs && !u.refs.some((r) => r.file === ref.file && r.line === ref.line)) u.refs.push(ref);
  };

  const named = clientFunctions(doc).map((x) => ({ key: opKey(x.op.method, x.op.path), re: namePattern(x.name) }));
  const byPath = new Map<string, string[]>();
  for (const o of listOperations(doc)) {
    const list = byPath.get(o.path) ?? [];
    list.push(o.method);
    byPath.set(o.path, list);
  }
  const paths = [...byPath.entries()]
    .map(([p, methods]) => ({ p, methods, re: pathPattern(p, opts.basePath) }))
    .filter((x): x is { p: string; methods: string[]; re: RegExp } => x.re !== null);

  const skip = new Set([opts.copyDir.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()]);
  for (const file of await codeFiles(dir, skip)) {
    let text: string;
    try {
      const st = await fs.stat(path.join(dir, ...file.split('/')));
      if (st.size > USAGE_LIMITS.bytes) continue;
      text = await fs.readFile(path.join(dir, ...file.split('/')), 'utf8');
    } catch {
      continue;
    }
    const starts = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    const lineOf = (idx: number) => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if ((starts[mid] ?? 0) <= idx) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };

    for (const n of named) {
      const m = n.re.exec(text);
      if (m) mark(n.key, 'client', { file, line: lineOf(m.index) });
    }
    for (const x of paths) {
      x.re.lastIndex = 0;
      for (let m = x.re.exec(text); m; m = x.re.exec(text)) {
        const line = lineOf(m.index);
        // Method di sekitar path menentukan operasi; tanpa itu GET. Yang dilihat: awal baris sampai
        // path (`axios.post(`) dan teks sesudahnya sampai akhir pernyataan (opsi `fetch(…, { method })`).
        const after = text.slice(m.index, m.index + 240);
        const end = after.search(/;|\bfetch\s*\(|\n\s*\n/);
        const near = text.slice(starts[line - 1] ?? 0, m.index) + (end === -1 ? after : after.slice(0, end));
        const explicit = METHOD_HINT.exec(near);
        const method = (explicit?.[1] ?? explicit?.[2] ?? 'get').toUpperCase();
        const target = x.methods.includes(method) ? method : x.methods.length === 1 && !explicit ? x.methods[0] : null;
        if (target) mark(opKey(target, x.p), 'path', { file, line });
      }
    }
  }

  for (const e of opts.mock ?? []) {
    if (e.match === 'ok' && e.route) mark(opKey(e.method, e.route), 'mock');
  }
  return used;
}

// ---------- Dampak ----------

export interface ImpactedOperation {
  /** "GET /produk/{id}" (path spec baru, atau lama bila endpoint dihapus). */
  endpoint: string;
  method: string;
  path: string;
  operationId: string | null;
  /** Tingkat terberat perubahan di operasi ini. */
  severity: ChangeSeverity;
  changes: SpecChange[];
  /** null = tidak terdeteksi dipakai prototype ini. */
  used: OperationUse | null;
}

export interface ConsumerImpact {
  fromVersion: string | null;
  toVersion: string | null;
  /** Jumlah perubahan per tingkat (seluruh spec). */
  counts: Record<ChangeSeverity, number>;
  truncated: boolean;
  /** Operasi yang berubah: yang dipakai & breaking dulu. */
  operations: ImpactedOperation[];
  /** Endpoint yang dipakai prototype ini dan punya perubahan breaking/warning. */
  affected: string[];
  /** Jumlah operasi (spec lama) yang terdeteksi dipakai. */
  usedOperations: number;
}

const RANK: Record<ChangeSeverity, number> = { breaking: 0, warning: 1, safe: 2 };

export function buildImpact(diff: SpecDiff, usage: Map<string, OperationUse>): ConsumerImpact {
  const ops = new Map<string, ImpactedOperation>();
  for (const c of diff.changes) {
    const key = opKey(c.method, c.path);
    let o = ops.get(key);
    if (!o) {
      o = { endpoint: `${c.method} ${c.path}`, method: c.method, path: c.path, operationId: c.operationId, severity: c.severity, changes: [], used: usage.get(key) ?? null };
      ops.set(key, o);
    }
    o.changes.push(c);
    if (RANK[c.severity] < RANK[o.severity]) o.severity = c.severity;
  }
  const operations = [...ops.values()].sort((a, b) => Number(!a.used) - Number(!b.used) || RANK[a.severity] - RANK[b.severity]);
  return {
    fromVersion: diff.fromVersion,
    toVersion: diff.toVersion,
    counts: diff.counts,
    truncated: diff.truncated,
    operations,
    affected: operations.filter((o) => o.used && o.severity !== 'safe').map((o) => o.endpoint),
    usedOperations: usage.size,
  };
}

/** Diff + pemindaian pemakaian untuk satu pemakai. */
export async function consumerImpact(dir: string, oldDoc: Obj, newDoc: Obj, opts: UsageScanOptions): Promise<ConsumerImpact> {
  const diff = diffSpecs(oldDoc, newDoc);
  // Tanpa perubahan yang perlu dicek, pemindaian kode tidak diperlukan.
  const needsScan = diff.changes.some((c) => c.severity !== 'safe');
  const usage = needsScan ? await scanUsage(dir, oldDoc, opts) : new Map<string, OperationUse>();
  return buildImpact(diff, usage);
}

// ---------- Komentar otomatis di pemakai ----------

/** Teks awet di folder prototype: bahasa proses/pengaturan. */
const w = defineMessages({
  id: {
    title: 'API Spec "{spec}" berubah{versions} dan memengaruhi endpoint yang dipakai prototype ini:',
    usedAt: 'dipakai di {refs}',
    usedMock: 'dipanggil lewat mock',
    more: '- … dan {n} perubahan lain di endpoint ini',
    moreOps: '… dan {n} endpoint terdampak lain (lihat `prototyper api sync {id} --dry-run` sebelum sinkron berikutnya)',
    steps: 'Salinan `{dir}/` (spec + `client.js`) sudah diperbarui. Sesuaikan kode & tampilan yang memakai endpoint di atas, periksa hasilnya, lalu laporkan dengan `prototyper comments reply`. Bila perubahan ini tidak cocok untuk tampilan, ajukan ke API Spec: `prototyper api propose {id} "…"`. Definisi terbaru: `prototyper comments context {id} <id-komentar>`.',
    again: 'API Spec "{spec}" berubah lagi{versions}:',
  },
  en: {
    title: 'API Spec "{spec}" changed{versions} and affects endpoints this prototype uses:',
    usedAt: 'used in {refs}',
    usedMock: 'called through the mock',
    more: '- … and {n} more changes to this endpoint',
    moreOps: '… and {n} more affected endpoints (see `prototyper api sync {id} --dry-run` before the next sync)',
    steps: 'The copy in `{dir}/` (spec + `client.js`) has been updated. Adjust the code & UI that use the endpoints above, check the result, then report with `prototyper comments reply`. If a change does not fit the UI, propose it to the API Spec: `prototyper api propose {id} "…"`. Latest definitions: `prototyper comments context {id} <comment-id>`.',
    again: 'API Spec "{spec}" changed again{versions}:',
  },
});

export const NOTICE_LIMITS = { operations: 8, changes: 6 } as const;

const versions = (i: ConsumerImpact) => (i.fromVersion || i.toVersion ? ` (${i.fromVersion ?? '?'} → ${i.toVersion ?? '?'})` : '');

/** Daftar Markdown endpoint terdampak yang dipakai. */
function affectedList(i: ConsumerImpact, l: ReturnType<typeof getProcessLocale>): string[] {
  const lines: string[] = [];
  const ops = i.operations.filter((o) => o.used && o.severity !== 'safe');
  for (const o of ops.slice(0, NOTICE_LIMITS.operations)) {
    const where = o.used?.refs.length
      ? w.in(l, 'usedAt', { refs: o.used.refs.map((r) => `\`${r.file}:${r.line}\``).join(', ') })
      : o.used?.via.includes('mock') ? w.in(l, 'usedMock') : '';
    lines.push(`- **\`${o.endpoint}\`**${o.operationId ? ` (${o.operationId})` : ''}${where ? ` — ${where}` : ''}`);
    const shown = o.changes.filter((c) => c.severity !== 'safe');
    for (const c of shown.slice(0, NOTICE_LIMITS.changes)) lines.push(`  - ${severityLabel(c.severity, l)}: ${describeChange(c, l)}`);
    if (shown.length > NOTICE_LIMITS.changes) lines.push(`  ${w.in(l, 'more', { n: shown.length - NOTICE_LIMITS.changes })}`);
  }
  return lines;
}

export interface SpecChangeNotice {
  /** Komentar di prototype pemakai. */
  comment: string;
  /** true = balasan di komentar perubahan yang masih open, bukan komentar baru. */
  replied: boolean;
}

/**
 * Beri tahu prototype pemakai lewat komentar (giliran agent) bahwa spec yang baru disinkron
 * memengaruhi endpoint yang dipakainya. Komentar perubahan yang masih open untuk API Spec yang sama
 * mendapat balasan. null bila tidak ada endpoint terdampak.
 */
export async function notifySpecChange(
  dir: string,
  consumer: { id: string; dir: string },
  specId: string,
  impact: ConsumerImpact,
): Promise<SpecChangeNotice | null> {
  if (!impact.affected.length) return null;
  const l = getProcessLocale();
  const list = affectedList(impact, l);
  const extra = impact.affected.length - NOTICE_LIMITS.operations;
  if (extra > 0) list.push(w.in(l, 'moreOps', { n: extra, id: consumer.id }));
  const src: Source = { author: 'prototyper', role: 'user', fixed: true };

  const existing = (await listComments(dir, { status: 'open' })).find((c) => c.specChange?.spec === specId);
  if (existing) {
    const text = [w.in(l, 'again', { spec: specId, versions: versions(impact) }), '', ...list].join('\n');
    await replyComment(dir, existing.id, { text }, src);
    return { comment: existing.id, replied: true };
  }
  const text = [
    w.in(l, 'title', { spec: specId, versions: versions(impact) }),
    '',
    ...list,
    '',
    w.in(l, 'steps', { dir: consumer.dir, id: consumer.id }),
  ].join('\n');
  const c = await addComment(
    dir,
    {
      text,
      page: '/',
      specChange: { spec: specId, fromVersion: impact.fromVersion, toVersion: impact.toVersion, operations: impact.affected.slice(0, 20) },
    },
    src,
  );
  return { comment: c.id, replied: false };
}
