import { readFileSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { cleanAttachments, removeUnreferenced } from './attachments.js';
import { AppError, errorMessage } from './errors.js';
import { readJsonFile, writeJsonAtomic } from './fsutil.js';
import { defineMessages, getProcessLocale, type Locale } from './i18n.js';

/** Pesan error untuk peminta (bahasa request). */
const t = defineMessages({
  id: {
    fieldRequired: '{field} wajib diisi',
    fieldTooLong: '{field} terlalu panjang (maks. {max} karakter)',
    fieldQuestion: 'pertanyaan',
    badRole: 'role harus "user" atau "agent"',
    optionsNotArray: 'options harus berupa array teks',
    optionEmpty: 'setiap opsi harus berupa teks yang tidak kosong',
    optionTooLong: 'opsi terlalu panjang (maks. {max} karakter)',
    optionCount: 'jumlah opsi harus {min}-{max}',
    optionDuplicate: 'opsi tidak boleh kembar',
    anchorNotObject: 'anchor harus objek { selector, tag?, text?, quote?, html? }',
    anchorSelectorRequired: 'anchor.selector wajib diisi',
    anchorSelectorTooLong: 'anchor.selector terlalu panjang (maks. 1000 karakter)',
    whyResolved: 'sudah selesai',
    whyByAgent: 'ditulis agent',
    whyWorked: 'sudah dikerjakan agent',
    verbEdit: 'diedit',
    verbDelete: 'dihapus',
    commentLocked: 'Komentar {id} {why}, jadi tidak bisa {verb}. Tambahkan balasan bila ada perubahan.',
    commentWorking: 'Komentar {id} sedang dikerjakan agent, jadi tidak bisa {verb}. Tunggu selesai atau hentikan agent dulu.',
    fileCorrupt: '{file} rusak: {error}',
    unknownFormat: 'format tidak dikenal',
    fileNotJson: '{file} bukan JSON yang valid: {error}',
    commentNotFound: 'Komentar "{id}" tidak ditemukan',
    commentNotFoundArchive: 'Komentar "{id}" tidak ditemukan (bila sudah diarsipkan, pakai --include-archive)',
    questionAndAnswer: 'Balasan tidak bisa sekaligus pertanyaan dan jawaban',
    attachmentsPlainOnly: 'Lampiran hanya untuk komentar dan balasan biasa',
    answerToInvalid: 'answerTo harus id balasan pertanyaan',
    pickOne: 'Pilih minimal satu opsi',
    questionNotFound: 'Pertanyaan "{qid}" tidak ditemukan di komentar {id}',
    unknownOptions: 'Opsi tidak dikenal: {options}',
    singleChoice: 'Pertanyaan ini hanya boleh satu pilihan',
    replyNotFound: 'Balasan "{rid}" tidak ditemukan di komentar {id}',
    whyReplyResolved: 'komentarnya sudah selesai',
    whyReplyChoice: 'berupa pertanyaan/jawaban berpilihan',
    whyReplyAnswered: 'sudah ditanggapi agent',
    replyLocked: 'Balasan {rid} {why}, jadi tidak bisa {verb}. Tambahkan balasan baru bila ada perubahan.',
    replyWorking: 'Komentar {id} sedang dikerjakan agent, jadi balasannya tidak bisa {verb}. Tunggu selesai atau hentikan agent dulu.',
  },
  en: {
    fieldRequired: '{field} is required',
    fieldTooLong: '{field} is too long (max. {max} characters)',
    fieldQuestion: 'question',
    badRole: 'role must be "user" or "agent"',
    optionsNotArray: 'options must be an array of text',
    optionEmpty: 'every option must be non-empty text',
    optionTooLong: 'option is too long (max. {max} characters)',
    optionCount: 'number of options must be {min}-{max}',
    optionDuplicate: 'options must not be duplicated',
    anchorNotObject: 'anchor must be an object { selector, tag?, text?, quote?, html? }',
    anchorSelectorRequired: 'anchor.selector is required',
    anchorSelectorTooLong: 'anchor.selector is too long (max. 1000 characters)',
    whyResolved: 'is already resolved',
    whyByAgent: 'was written by the agent',
    whyWorked: 'was already handled by the agent',
    verbEdit: 'edited',
    verbDelete: 'deleted',
    commentLocked: 'Comment {id} {why}, so it cannot be {verb}. Add a reply if something changed.',
    commentWorking: 'The agent is working on comment {id}, so it cannot be {verb}. Wait until it finishes or stop the agent first.',
    fileCorrupt: '{file} is corrupt: {error}',
    unknownFormat: 'unknown format',
    fileNotJson: '{file} is not valid JSON: {error}',
    commentNotFound: 'Comment "{id}" not found',
    commentNotFoundArchive: 'Comment "{id}" not found (if it was archived, use --include-archive)',
    questionAndAnswer: 'A reply cannot be both a question and an answer',
    attachmentsPlainOnly: 'Attachments are only for comments and plain replies',
    answerToInvalid: 'answerTo must be the id of a question reply',
    pickOne: 'Choose at least one option',
    questionNotFound: 'Question "{qid}" not found in comment {id}',
    unknownOptions: 'Unknown options: {options}',
    singleChoice: 'This question allows only one choice',
    replyNotFound: 'Reply "{rid}" not found in comment {id}',
    whyReplyResolved: 'belongs to a resolved comment',
    whyReplyChoice: 'is a multiple-choice question/answer',
    whyReplyAnswered: 'was already answered by the agent',
    replyLocked: 'Reply {rid} {why}, so it cannot be {verb}. Add a new reply if something changed.',
    replyWorking: 'The agent is working on comment {id}, so its replies cannot be {verb}. Wait until it finishes or stop the agent first.',
  },
});

/**
 * Teks yang ditulis ke file awet di folder prototype (DECISIONS.md, nama penulis default):
 * bahasa proses (pengaturan), lihat `getProcessLocale`. Pembaca file ini (`parseDecision`) tidak
 * bergantung pada bahasa, jadi file campuran (sebagian Indonesia, sebagian Inggris) tetap terbaca.
 */
const w = defineMessages({
  id: {
    decisionsTitle: '# Keputusan',
    decisionsIntro: 'Dicatat otomatis oleh Prototyper setiap komentar diselesaikan atau dibuka lagi (append-only).',
    decisionsFormat: 'Format: `tanggal · komentar · halaman · elemen · permintaan → hasil`.',
    image: '(gambar)',
    reopened: '↺ dibuka lagi',
    undone: '↺ perubahan agent dibatalkan{report}{reopened}',
    undoneReopened: ', dibuka lagi',
    defaultUser: 'pengguna',
    localUser: 'Pengguna (PC ini)',
  },
  en: {
    decisionsTitle: '# Decisions',
    decisionsIntro: 'Recorded automatically by Prototyper whenever a comment is resolved or reopened (append-only).',
    decisionsFormat: 'Format: `date · comment · page · element · request → outcome`.',
    image: '(image)',
    reopened: '↺ reopened',
    undone: '↺ agent changes undone{report}{reopened}',
    undoneReopened: ', reopened',
    defaultUser: 'user',
    localUser: 'User (this PC)',
  },
});

/**
 * Komentar disimpan di folder prototype (`.prototyper/comments.json`), bukan di PROTOTYPER_HOME,
 * agar agent mana pun bisa membacanya langsung tanpa Prototyper berjalan.
 */
export const COMMENTS_FILE = path.join('.prototyper', 'comments.json');
/** Log keputusan (append-only): satu baris tiap komentar diselesaikan/dibuka lagi. */
export const DECISIONS_FILE = path.join('.prototyper', 'DECISIONS.md');
/** Komentar resolved yang sudah lama dipindah ke sini, satu file per bulan (`YYYY-MM.json`). */
export const ARCHIVE_DIR = path.join('.prototyper', 'comments-archive');
/** Default `comments.archiveDays` di manifest. 0 = tidak pernah diarsipkan. */
export const DEFAULT_ARCHIVE_DAYS = 30;

const MAX_TEXT = 5000;
const MAX_OPTION = 200;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 8;
const MAX_HTML = 2000;

/** Siapa yang menulis: pengguna (Web UI) atau agent (CLI). Menentukan giliran "menunggu siapa". */
export type Role = 'user' | 'agent';

/** Data lama (sebelum ada `role`) disimpulkan dari nama penulis. */
const withRole = (v: unknown) => {
  if (v && typeof v === 'object' && !('role' in v)) {
    const author = (v as { author?: unknown }).author;
    return { ...v, role: author === 'agent' ? 'agent' : 'user' };
  }
  return v;
};

const replySchema = z.preprocess(
  withRole,
  z.object({
    id: z.string(),
    author: z.string(),
    role: z.enum(['user', 'agent']),
    text: z.string(),
    createdAt: z.string(),
    /** Ada bila balasan ini pertanyaan berpilihan. */
    options: z.array(z.string()).optional(),
    /** Boleh memilih lebih dari satu opsi. */
    multi: z.boolean().optional(),
    /** Ada bila balasan ini jawaban atas pertanyaan berpilihan (id balasan pertanyaan). */
    answerTo: z.string().optional(),
    /** Opsi yang dipilih (teks opsi). */
    choices: z.array(z.string()).optional(),
    /** Gambar lampiran: path relatif terhadap folder prototype, mis. ".prototyper/attachments/ab12….png". */
    attachments: z.array(z.string()).optional(),
    /** Waktu teks balasan terakhir diedit pengguna. */
    editedAt: z.string().optional(),
    /** id perangkat terpasang (HP) yang menulis; nama di `author` mengikuti nama perangkat saat ini. */
    deviceId: z.string().optional(),
  }),
);

/** Elemen yang dikomentari (dari klik/blok teks di pratinjau). */
const anchorSchema = z.object({
  /** Selector CSS elemen. */
  selector: z.string(),
  /** Nama tag, mis. "button". */
  tag: z.string().optional(),
  /** Cuplikan teks elemen. */
  text: z.string().optional(),
  /** Teks yang diblok pengguna (bila komentar dibuat dari seleksi teks). */
  quote: z.string().optional(),
  /** Potongan outerHTML saat komentar dibuat, agar tetap bermakna bila selector usang. */
  html: z.string().optional(),
});
export type CommentAnchor = z.output<typeof anchorSchema>;

/**
 * Usulan perubahan API dari prototype pemakai (komentar di API Spec, `prototyper api propose`).
 * Diisi Prototyper sendiri (apiproposals.ts), tidak lewat route komentar biasa.
 */
const proposalSchema = z.object({
  /** Id prototype peminta. */
  from: z.string(),
  /** Endpoint yang diminta/diubah, mis. "GET" + "/produk/{id}/stok". */
  method: z.string().optional(),
  path: z.string().optional(),
  /** Operasi yang sudah ada di spec (bila usulan mengubah operasi itu). */
  operationId: z.string().optional(),
  /** id celah (`.prototyper/api-gaps.json` peminta) asal usulan. */
  gap: z.string().optional(),
  /** Salinan spec yang diubah di prototype peminta (relatif ke foldernya), bila usulan berisi perubahan salinan. */
  copy: z.string().optional(),
  /**
   * Potongan OpenAPI usulan (`{ paths, components? }`): selama usulan open, mock peminta menjawab
   * endpoint di dalamnya (apimock.ts `mergeDrafts`).
   */
  draft: z.record(z.string(), z.unknown()).optional(),
});
export type CommentProposal = z.output<typeof proposalSchema>;

/** Komentar pemberitahuan di prototype peminta setelah usulannya ditutup di API Spec. */
const proposalResultSchema = z.object({ spec: z.string(), comment: z.string() });
export type CommentProposalResult = z.output<typeof proposalResultSchema>;

/**
 * Komentar otomatis di prototype pemakai saat `api sync` membawa perubahan yang memengaruhi
 * endpoint yang dipakainya (apiimpact.ts). `operations` = "GET /produk/{id}" (path spec baru/lama).
 */
const specChangeSchema = z.object({
  spec: z.string(),
  fromVersion: z.string().nullable().default(null),
  toVersion: z.string().nullable().default(null),
  operations: z.array(z.string()).default([]),
});
export type CommentSpecChange = z.output<typeof specChangeSchema>;

const commentSchema = z.preprocess(
  withRole,
  z.object({
    id: z.string(),
    /** Halaman/path di prototype, mis. "/" atau "/kasir". */
    page: z.string(),
    author: z.string(),
    role: z.enum(['user', 'agent']),
    text: z.string(),
    status: z.enum(['open', 'resolved']),
    createdAt: z.string(),
    updatedAt: z.string(),
    resolvedAt: z.string().nullable().default(null),
    resolvedBy: z.string().nullable().default(null),
    /** Catatan penyelesaian, mis. ringkasan perubahan dari agent. */
    resolution: z.string().nullable().default(null),
    replies: z.array(replySchema).default([]),
    anchor: anchorSchema.optional(),
    /** Gambar lampiran: path relatif terhadap folder prototype, mis. ".prototyper/attachments/ab12….png". */
    attachments: z.array(z.string()).optional(),
    /** Waktu teks komentar terakhir diedit pengguna. */
    editedAt: z.string().optional(),
    /** id perangkat terpasang (HP) yang menulis; nama di `author` mengikuti nama perangkat saat ini. */
    deviceId: z.string().optional(),
    /** Nomor balasan terbesar yang pernah dipakai (diisi saat balasan dihapus, agar id tidak dipakai ulang). */
    replySeq: z.number().int().min(0).optional(),
    proposal: proposalSchema.optional(),
    proposalResult: proposalResultSchema.optional(),
    specChange: specChangeSchema.optional(),
  }),
);

const fileSchema = z.object({
  version: z.literal(1),
  nextId: z.number().int().min(1),
  comments: z.array(commentSchema),
});

type StoredComment = z.output<typeof commentSchema>;
type StoredReply = z.output<typeof replySchema>;
type CommentsFile = z.output<typeof fileSchema>;

export interface QuestionAnswer {
  /** id balasan yang berisi jawaban. */
  replyId: string;
  author: string;
  choices: string[];
  text: string;
  createdAt: string;
}

/**
 * Balasan seperti di file, ditambah `answer` (dihitung) untuk pertanyaan berpilihan dan `editable`
 * (balasan biasa dari pengguna yang belum ditanggapi agent).
 */
export type CommentReply = StoredReply & { answer?: QuestionAnswer | null; editable: boolean };

/** Komentar seperti di file, ditambah field turunan untuk UI dan agent. */
export type Comment = Omit<StoredComment, 'replies'> & {
  replies: CommentReply[];
  /** Untuk komentar open: giliran siapa (penulis entri terakhir menentukan). null bila sudah selesai. */
  waitingFor: Role | null;
  /** id pertanyaan berpilihan yang belum dijawab. */
  pendingQuestions: string[];
  /** Boleh diedit/dihapus: open, ditulis pengguna, dan belum ada balasan agent. */
  editable: boolean;
  /** true bila komentar dibaca dari arsip (`comments-archive/`). */
  archived?: true;
};
export type CommentStatus = Comment['status'];

export interface CommentCounts {
  open: number;
  resolved: number;
  /** Komentar open yang menunggu jawaban/keputusan pengguna. */
  waitingUser: number;
}

export interface Source {
  author: string;
  role: Role;
  /** Perangkat terpasang (HP) asal tulisan; nama `author` diperbarui bila perangkat diganti namanya. */
  deviceId?: string;
  /** true = `author`/`role` dari body diabaikan (perangkat terpasang tidak boleh mengaku sebagai orang/agent lain). */
  fixed?: boolean;
}

/** Penulis default (CLI/API tanpa `author`); namanya mengikuti bahasa pengaturan saat ditulis (disimpan di file). */
export const USER_SOURCE: Source = {
  get author() {
    return w.in(getProcessLocale(), 'defaultUser');
  },
  role: 'user',
};
/** Penulis dari Web UI di komputer tempat Prototyper berjalan. */
export const LOCAL_USER_SOURCE: Source = {
  get author() {
    return w.in(getProcessLocale(), 'localUser');
  },
  role: 'user',
};
export const AGENT_SOURCE: Source = { author: 'agent', role: 'agent' };

export function commentsPath(dir: string): string {
  return path.join(dir, COMMENTS_FILE);
}

function cleanText(v: unknown, field = 'text'): string {
  if (typeof v !== 'string' || !v.trim()) throw new AppError('BAD_REQUEST', t('fieldRequired', { field }));
  const s = v.trim();
  if (s.length > MAX_TEXT) throw new AppError('BAD_REQUEST', t('fieldTooLong', { field, max: MAX_TEXT }));
  return s;
}

function optionalText(v: unknown, field = 'text'): string {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return '';
  return cleanText(v, field);
}

function source(input: { author?: unknown; role?: unknown }, def: Source): Source {
  if (def.fixed) return { author: def.author, role: def.role, ...(def.deviceId ? { deviceId: def.deviceId } : {}) };
  const author = typeof input.author === 'string' && input.author.trim() ? input.author.trim().slice(0, 80) : def.author;
  if (input.role !== undefined && input.role !== 'user' && input.role !== 'agent') {
    throw new AppError('BAD_REQUEST', t('badRole'));
  }
  return { author, role: (input.role as Role | undefined) ?? def.role, ...(def.deviceId ? { deviceId: def.deviceId } : {}) };
}

const deviceOf = (src: Source) => (src.deviceId ? { deviceId: src.deviceId } : {});

/** Ganti `author` tulisan dari perangkat terpasang dengan nama perangkat saat ini (mis. setelah diganti nama). */
export function withDeviceNames<T extends { author: string; deviceId?: string; replies: { author: string; deviceId?: string }[] }>(
  comments: T[],
  nameOf: (deviceId: string) => string | undefined,
): T[] {
  const fix = <E extends { author: string; deviceId?: string }>(e: E): E => {
    const n = e.deviceId ? nameOf(e.deviceId) : undefined;
    return n && n !== e.author ? { ...e, author: n } : e;
  };
  return comments.map((c) => ({ ...fix(c), replies: c.replies.map(fix) }));
}

function cleanOptions(v: unknown): string[] {
  if (!Array.isArray(v)) throw new AppError('BAD_REQUEST', t('optionsNotArray'));
  const opts = v.map((o) => (typeof o === 'string' ? o.trim() : ''));
  if (opts.some((o) => !o)) throw new AppError('BAD_REQUEST', t('optionEmpty'));
  if (opts.some((o) => o.length > MAX_OPTION)) throw new AppError('BAD_REQUEST', t('optionTooLong', { max: MAX_OPTION }));
  if (opts.length < MIN_OPTIONS || opts.length > MAX_OPTIONS) {
    throw new AppError('BAD_REQUEST', t('optionCount', { min: MIN_OPTIONS, max: MAX_OPTIONS }));
  }
  if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) throw new AppError('BAD_REQUEST', t('optionDuplicate'));
  return opts;
}

function clip(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : undefined;
}

/** Validasi anchor dari klien. undefined/null = komentar tanpa elemen. */
export function cleanAnchor(v: unknown): CommentAnchor | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw new AppError('BAD_REQUEST', t('anchorNotObject'));
  const a = v as Record<string, unknown>;
  const selector = typeof a.selector === 'string' ? a.selector.trim() : '';
  if (!selector) throw new AppError('BAD_REQUEST', t('anchorSelectorRequired'));
  if (selector.length > 1000) throw new AppError('BAD_REQUEST', t('anchorSelectorTooLong'));
  const tag = clip(a.tag, 40);
  const text = clip(a.text, 300);
  const quote = clip(a.quote, 1000);
  const html = clip(a.html, MAX_HTML);
  return { selector, ...(tag ? { tag } : {}), ...(text ? { text } : {}), ...(quote ? { quote } : {}), ...(html ? { html } : {}) };
}

/** Normalkan path halaman: selalu diawali "/", tanpa origin. */
export function normalizePage(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) return '/';
  let p = v.trim();
  try {
    if (/^https?:\/\//i.test(p)) {
      const u = new URL(p);
      p = `${u.pathname}${u.search}${u.hash}`;
    }
  } catch {
    /* biarkan apa adanya */
  }
  if (!p.startsWith('/')) p = `/${p}`;
  return p.slice(0, 500);
}

/** Tambahkan field turunan: jawaban tiap pertanyaan, pertanyaan tertunda, dan giliran. */
function decorate(c: StoredComment): Comment {
  const answers = new Map<string, QuestionAnswer>();
  for (const r of c.replies) {
    if (r.answerTo) {
      answers.set(r.answerTo, { replyId: r.id, author: r.author, choices: r.choices ?? [], text: r.text, createdAt: r.createdAt });
    }
  }
  const replies: CommentReply[] = c.replies.map((r) => ({
    ...r,
    ...(r.options ? { answer: answers.get(r.id) ?? null } : {}),
    editable: replyUntouched(c, r),
  }));
  const pendingQuestions = c.status === 'open' ? replies.filter((r) => r.options && !r.answer).map((r) => r.id) : [];
  const lastRole = (c.replies[c.replies.length - 1] ?? c).role;
  const waitingFor: Role | null = c.status !== 'open' ? null : lastRole === 'agent' ? 'user' : 'agent';
  return { ...c, replies, waitingFor, pendingQuestions, editable: untouched(c) };
}

/** Komentar yang belum dikerjakan agent: open, ditulis pengguna, tanpa balasan agent. */
function untouched(c: StoredComment): boolean {
  return c.status === 'open' && c.role === 'user' && !c.replies.some((r) => r.role === 'agent');
}

const replyIndex = (id: string) => Number(/-r(\d+)$/.exec(id)?.[1] ?? 0);

/** id balasan berikutnya; tidak memakai ulang nomor balasan yang sudah dihapus. */
function nextReplyId(c: StoredComment): string {
  const max = Math.max(c.replySeq ?? 0, c.replies.length, ...c.replies.map((r) => replyIndex(r.id)));
  return `${c.id}-r${max + 1}`;
}

/** Balasan biasa dari pengguna di komentar open yang belum ditanggapi agent (tidak ada balasan agent sesudahnya). */
function replyUntouched(c: StoredComment, r: StoredReply): boolean {
  if (c.status !== 'open' || r.role !== 'user' || r.options || r.answerTo) return false;
  const i = c.replies.indexOf(r);
  return i >= 0 && !c.replies.slice(i + 1).some((x) => x.role === 'agent');
}

export interface EditGuard {
  /** true bila komentar sedang dikerjakan agent (run berjalan); dicek di dalam kunci file. */
  working?: (c: Comment) => boolean;
  /** Lewati pemeriksaan (CLI `comments rm --force`). */
  force?: boolean;
}

type Verb = 'verbEdit' | 'verbDelete';

function assertEditable(c: StoredComment, guard: EditGuard, verbKey: Verb): void {
  if (guard.force) return;
  const verb = t(verbKey);
  if (!untouched(c)) {
    const why = t(c.status !== 'open' ? 'whyResolved' : c.role !== 'user' ? 'whyByAgent' : 'whyWorked');
    throw new AppError('CONFLICT', t('commentLocked', { id: c.id, why, verb }));
  }
  if (guard.working?.(decorate(c))) {
    throw new AppError('CONFLICT', t('commentWorking', { id: c.id, verb }));
  }
}

// Tulis berurutan per file agar dua request bersamaan di daemon tidak saling menimpa.
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(key, next.catch(() => {}));
  return next;
}

function parseFile(data: unknown, file: string): CommentsFile {
  const r = fileSchema.safeParse(data);
  if (!r.success) throw new AppError('INTERNAL', t('fileCorrupt', { file, error: r.error.issues[0]?.message ?? t('unknownFormat') }));
  return r.data;
}

async function readFile(dir: string): Promise<CommentsFile> {
  const file = commentsPath(dir);
  let data: unknown;
  try {
    data = await readJsonFile(file);
  } catch (err) {
    throw new AppError('INTERNAL', t('fileNotJson', { file, error: errorMessage(err) }));
  }
  if (data === undefined) return { version: 1, nextId: 1, comments: [] };
  return parseFile(data, file);
}

function find(data: CommentsFile, id: string): StoredComment {
  const c = data.comments.find((x) => x.id === id);
  if (!c) throw new AppError('NOT_FOUND', t('commentNotFound', { id }));
  return c;
}

function countsOf(comments: StoredComment[]): CommentCounts {
  const open = comments.filter((c) => c.status === 'open');
  return {
    open: open.length,
    resolved: comments.length - open.length,
    waitingUser: open.filter((c) => decorate(c).waitingFor === 'user').length,
  };
}

/** Jumlah komentar (sinkron, dipakai di view). File rusak/tidak ada dianggap kosong. */
export function countComments(dir: string): CommentCounts {
  try {
    const file = commentsPath(dir);
    const raw = readFileSync(file, 'utf8').replace(/^﻿/, '');
    return countsOf(parseFile(JSON.parse(raw), file).comments);
  } catch {
    return { open: 0, resolved: 0, waitingUser: 0 };
  }
}

export interface ListFilter {
  status?: CommentStatus | 'all';
  page?: string;
  waitingFor?: Role;
  /** Sertakan komentar dari arsip (`comments-archive/`). */
  includeArchive?: boolean;
}

/** Komentar aktif, ditambah arsip bila diminta (yang ada di comments.json menang bila id kembar). */
async function pool(dir: string, includeArchive = false): Promise<Array<{ c: StoredComment; archived: boolean }>> {
  const live = (await readFile(dir)).comments.map((c) => ({ c, archived: false }));
  if (!includeArchive) return live;
  const ids = new Set(live.map((x) => x.c.id));
  const old = (await readArchive(dir)).filter((c) => !ids.has(c.id)).map((c) => ({ c, archived: true }));
  return [...old, ...live].sort((a, b) => a.c.createdAt.localeCompare(b.c.createdAt));
}

const decorateEntry = ({ c, archived }: { c: StoredComment; archived: boolean }): Comment =>
  archived ? { ...decorate(c), archived: true } : decorate(c);

/**
 * Daftar komentar dengan field turunan. Urutan: yang menunggu pengguna/agent sesuai filter,
 * selebihnya urutan pembuatan.
 */
export async function listComments(dir: string, filter: ListFilter = {}): Promise<Comment[]> {
  const page = filter.page !== undefined ? normalizePage(filter.page) : undefined;
  return (await pool(dir, filter.includeArchive))
    .filter(({ c }) => (!filter.status || filter.status === 'all' || c.status === filter.status) && (page === undefined || c.page === page))
    .map(decorateEntry)
    .filter((c) => !filter.waitingFor || c.waitingFor === filter.waitingFor);
}

export async function getComment(dir: string, id: string): Promise<Comment> {
  return decorate(find(await readFile(dir), id));
}

export interface RelatedComment extends Comment {
  /** true bila anchor-nya sama (selector sama) dengan komentar yang ditanyakan. */
  sameAnchor: boolean;
}

export interface CommentContext {
  comment: Comment;
  /** Komentar resolved di halaman yang sama; yang ber-anchor sama lebih dulu, lalu yang terbaru. */
  related: RelatedComment[];
  /** Baris DECISIONS.md untuk halaman ini / komentar terkait, urut kronologis (terbaru di akhir). */
  decisions: Decision[];
}

export const CONTEXT_LIMITS = { related: 10, decisions: 20 } as const;

/**
 * Konteks untuk mengerjakan satu komentar tanpa membaca seluruh comments.json: komentar beserta
 * thread, komentar selesai yang terkait, dan keputusan sebelumnya. Dibatasi agar hemat token.
 */
export async function commentContext(dir: string, id: string, opts: { includeArchive?: boolean } = {}): Promise<CommentContext> {
  const all = await pool(dir, opts.includeArchive);
  const self = all.find((x) => x.c.id === id);
  if (!self) throw new AppError('NOT_FOUND', t(opts.includeArchive ? 'commentNotFound' : 'commentNotFoundArchive', { id }));
  const c = self.c;
  const selector = c.anchor?.selector;
  const time = (x: StoredComment) => x.resolvedAt ?? x.updatedAt;
  const related = all
    .filter((x) => x.c.id !== id && x.c.status === 'resolved' && x.c.page === c.page)
    .map((x) => ({ x, same: !!selector && x.c.anchor?.selector === selector }))
    .sort((a, b) => Number(b.same) - Number(a.same) || time(b.x.c).localeCompare(time(a.x.c)))
    .slice(0, CONTEXT_LIMITS.related)
    .map(({ x, same }): RelatedComment => ({ ...decorateEntry(x), sameAnchor: same }));
  const ids = new Set([id, ...related.map((r) => r.id)]);
  const decisions = (await readDecisions(dir))
    .filter((d) => ids.has(d.id) || d.page === c.page)
    .slice(-CONTEXT_LIMITS.decisions);
  return { comment: decorateEntry(self), related, decisions };
}

// ---------- Arsip ----------

const archiveFileSchema = z.object({ version: z.literal(1), comments: z.array(commentSchema) });
const ARCHIVE_NAME = /^\d{4}-\d{2}\.json$/;

/**
 * `comments.archiveDays` dari prototyper.json. Dibaca longgar (tanpa validasi manifest penuh)
 * agar manifest yang sedang rusak tidak membuat komentar gagal disimpan.
 */
async function archiveDaysOf(dir: string): Promise<number> {
  try {
    const m = await readJsonFile<{ comments?: { archiveDays?: unknown } }>(path.join(dir, 'prototyper.json'));
    const v = m?.comments?.archiveDays;
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v;
  } catch {
    /* pakai default */
  }
  return DEFAULT_ARCHIVE_DAYS;
}

async function readArchiveFile(file: string): Promise<StoredComment[]> {
  let data: unknown;
  try {
    data = await readJsonFile(file);
  } catch (err) {
    throw new AppError('INTERNAL', t('fileNotJson', { file, error: errorMessage(err) }));
  }
  if (data === undefined) return [];
  const r = archiveFileSchema.safeParse(data);
  if (!r.success) throw new AppError('INTERNAL', t('fileCorrupt', { file, error: r.error.issues[0]?.message ?? t('unknownFormat') }));
  return r.data.comments;
}

/** Semua komentar di arsip, urut pembuatan. */
export async function readArchive(dir: string): Promise<StoredComment[]> {
  const root = path.join(dir, ARCHIVE_DIR);
  const names = (await fs.readdir(root).catch(() => [] as string[])).filter((n) => ARCHIVE_NAME.test(n)).sort();
  const all: StoredComment[] = [];
  for (const n of names) all.push(...(await readArchiveFile(path.join(root, n))));
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Pindahkan komentar resolved yang lebih tua dari `days` hari ke arsip bulanan (menurut resolvedAt). */
async function archiveOld(dir: string, data: CommentsFile, now: string, days: number): Promise<boolean> {
  if (days <= 0) return false;
  const limit = Date.parse(now) - days * 86_400_000;
  const old = data.comments.filter((c) => c.status === 'resolved' && c.resolvedAt && Date.parse(c.resolvedAt) < limit);
  if (!old.length) return false;
  const byMonth = new Map<string, StoredComment[]>();
  for (const c of old) {
    const month = (c.resolvedAt ?? c.createdAt).slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), c]);
  }
  // Arsip ditulis dulu; bila proses mati sebelum comments.json ditulis, duplikat diabaikan saat dibaca.
  for (const [month, list] of byMonth) {
    const file = path.join(dir, ARCHIVE_DIR, `${month}.json`);
    const ids = new Set(list.map((c) => c.id));
    const kept = (await readArchiveFile(file)).filter((c) => !ids.has(c.id));
    await writeJsonAtomic(file, { version: 1, comments: [...kept, ...list] });
  }
  const moved = new Set(old);
  data.comments = data.comments.filter((c) => !moved.has(c));
  return true;
}

// ---------- Log keputusan (DECISIONS.md) ----------

export interface Decision {
  /** YYYY-MM-DD (waktu lokal). */
  date: string;
  /** id komentar. */
  id: string;
  page: string;
  /** Selector anchor, null bila komentar tanpa elemen. */
  selector: string | null;
  text: string;
}

/** Kepala DECISIONS.md (ditulis sekali saat file dibuat, dalam bahasa pengaturan). */
export function decisionsHeader(locale: Locale = getProcessLocale()): string {
  return [w.in(locale, 'decisionsTitle'), '', w.in(locale, 'decisionsIntro'), w.in(locale, 'decisionsFormat'), '', ''].join('\n');
}
const SEP = ' · ';

export function decisionsPath(dir: string): string {
  return path.join(dir, DECISIONS_FILE);
}

const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, ' ').replaceAll(SEP, ' - ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

function localDate(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Balasan teks terakhir dari agent (bukan pertanyaan): biasanya ringkasan perubahan. */
function lastAgentReport(c: StoredComment): string | null {
  for (let i = c.replies.length - 1; i >= 0; i--) {
    const r = c.replies[i];
    if (r && r.role === 'agent' && !r.options && !r.answerTo && r.text) return r.text;
  }
  return null;
}

/**
 * Satu baris log untuk komentar `c`; `outcome` null = pakai catatan resolve / laporan agent terakhir.
 * Formatnya (pemisah ` · `, `→`) sama untuk semua bahasa sehingga `parseDecision` tidak bergantung bahasa.
 */
export function decisionLine(c: StoredComment, now: string, outcome: string | null = null): string {
  const result = outcome ?? c.resolution ?? lastAgentReport(c);
  const text = `${oneLine(c.text || (c.attachments?.length ? w.in(getProcessLocale(), 'image') : ''), 160)}${result ? ` → ${oneLine(result, 240)}` : ''}`;
  return `- ${[localDate(now), c.id, c.page, c.anchor ? oneLine(c.anchor.selector, 200) : '-', text].join(SEP)}`;
}

export function parseDecision(line: string): Decision | null {
  const m = /^-\s+(\d{4}-\d{2}-\d{2}) · (\S+) · (.*?) · (.*?) · (.*)$/.exec(line.trim());
  if (!m) return null;
  const [, date = '', id = '', page = '', selector = '', text = ''] = m;
  return { date, id, page, selector: selector === '-' ? null : selector, text };
}

/**
 * Semua baris keputusan, urut kronologis. File tidak ada = kosong. Kepala file (bahasa apa pun) dan
 * baris lain yang bukan keputusan dilewati, jadi file yang ditulis dengan bahasa lain tetap terbaca.
 */
export async function readDecisions(dir: string): Promise<Decision[]> {
  const raw = await fs.readFile(decisionsPath(dir), 'utf8').catch(() => '');
  return raw.split(/\r?\n/).map(parseDecision).filter((d): d is Decision => d !== null);
}

async function appendDecisions(dir: string, lines: string[]): Promise<void> {
  if (!lines.length) return;
  const file = decisionsPath(dir);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const exists = await fs.stat(file).then(() => true, () => false);
  await fs.appendFile(file, `${exists ? '' : decisionsHeader()}${lines.join('\n')}\n`, 'utf8');
}

// ---------- Tulis ----------

interface UpdateResult<T> {
  value: T;
  changed: boolean;
  /** Baris yang ditambahkan ke DECISIONS.md setelah comments.json ditulis. */
  decisions?: string[];
}

/**
 * Baca-ubah-tulis comments.json di bawah kunci; ditulis hanya bila `changed`. Setiap penulisan
 * juga memindahkan komentar resolved yang sudah lama ke arsip dan menambahkan log keputusan.
 */
function update<T>(dir: string, fn: (data: CommentsFile, now: string) => UpdateResult<T>): Promise<T> {
  const file = commentsPath(dir);
  return withLock(path.resolve(file).toLowerCase(), async () => {
    const data = await readFile(dir);
    const now = new Date().toISOString();
    const out = fn(data, now);
    if (out.changed) {
      await archiveOld(dir, data, now, await archiveDaysOf(dir));
      await writeJsonAtomic(file, data);
      await appendDecisions(dir, out.decisions ?? []);
    }
    return out.value;
  });
}

function mutate(dir: string, fn: (data: CommentsFile, now: string) => StoredComment, decision?: (c: StoredComment, now: string) => string | null): Promise<Comment> {
  return update(dir, (data, now) => {
    const c = fn(data, now);
    const line = decision?.(c, now);
    return { value: decorate(c), changed: true, ...(line ? { decisions: [line] } : {}) };
  });
}

export async function addComment(
  dir: string,
  input: {
    text: unknown;
    page?: unknown;
    author?: unknown;
    role?: unknown;
    anchor?: unknown;
    attachments?: unknown;
    /** Hanya dari kode Prototyper (apiproposals.ts), bukan dari body request. */
    proposal?: CommentProposal;
    proposalResult?: CommentProposalResult;
    specChange?: CommentSpecChange;
  },
  def: Source = USER_SOURCE,
): Promise<Comment> {
  const page = normalizePage(input.page);
  const src = source(input, def);
  const anchor = cleanAnchor(input.anchor);
  const attachments = await cleanAttachments(dir, input.attachments);
  // Dengan gambar, teks boleh kosong (mis. hanya menempel tangkapan layar).
  const text = attachments.length ? optionalText(input.text) : cleanText(input.text);
  return mutate(dir, (data, now) => {
    const c: StoredComment = {
      id: `c${data.nextId++}`,
      page,
      author: src.author,
      role: src.role,
      text,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
      resolvedBy: null,
      resolution: null,
      replies: [],
      ...(anchor ? { anchor } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...deviceOf(src),
      ...(input.proposal ? { proposal: input.proposal } : {}),
      ...(input.proposalResult ? { proposalResult: input.proposalResult } : {}),
      ...(input.specChange ? { specChange: input.specChange } : {}),
    };
    data.comments.push(c);
    return c;
  });
}

export interface ReplyInput {
  text?: unknown;
  author?: unknown;
  role?: unknown;
  /** Jadikan balasan ini pertanyaan berpilihan. */
  options?: unknown;
  multi?: unknown;
  /** Jawab pertanyaan berpilihan (id balasan pertanyaan). */
  answerTo?: unknown;
  choices?: unknown;
  /** Gambar lampiran (balasan biasa saja): path dari upload lampiran. */
  attachments?: unknown;
}

/**
 * Balas komentar. Tiga bentuk:
 * - balasan biasa: `text` dan/atau `attachments`;
 * - pertanyaan berpilihan: `text` + `options` (+ `multi`);
 * - jawaban: `answerTo` + `choices` (+ `text` opsional sebagai catatan).
 * Balasan teks tanpa `answerTo` saat ada pertanyaan tertunda = pertanyaan balik; pertanyaannya tetap terbuka.
 */
export async function replyComment(dir: string, id: string, input: ReplyInput, def: Source = USER_SOURCE): Promise<Comment> {
  const src = source(input, def);
  const isQuestion = input.options !== undefined;
  const isAnswer = input.answerTo !== undefined;
  if (isQuestion && isAnswer) throw new AppError('BAD_REQUEST', t('questionAndAnswer'));
  if ((isQuestion || isAnswer) && input.attachments !== undefined) throw new AppError('BAD_REQUEST', t('attachmentsPlainOnly'));

  if (isQuestion) {
    const text = cleanText(input.text, t('fieldQuestion'));
    const options = cleanOptions(input.options);
    const multi = input.multi === true;
    return mutate(dir, (data, now) => {
      const c = find(data, id);
      c.replies.push({ id: nextReplyId(c), author: src.author, role: src.role, text, createdAt: now, options, ...(multi ? { multi } : {}), ...deviceOf(src) });
      c.updatedAt = now;
      return c;
    });
  }

  if (isAnswer) {
    if (typeof input.answerTo !== 'string') throw new AppError('BAD_REQUEST', t('answerToInvalid'));
    const answerTo = input.answerTo;
    const text = optionalText(input.text);
    if (!Array.isArray(input.choices) || !input.choices.length) throw new AppError('BAD_REQUEST', t('pickOne'));
    const picked = input.choices.map((x) => (typeof x === 'string' ? x.trim() : ''));
    return mutate(dir, (data, now) => {
      const c = find(data, id);
      const q = c.replies.find((r) => r.id === answerTo);
      if (!q?.options) throw new AppError('NOT_FOUND', t('questionNotFound', { qid: answerTo, id: c.id }));
      const bad = picked.filter((p) => !q.options?.includes(p));
      if (bad.length) throw new AppError('BAD_REQUEST', t('unknownOptions', { options: bad.join(', ') }));
      const choices = q.options.filter((o) => picked.includes(o)); // urutan mengikuti opsi
      if (!q.multi && choices.length !== 1) throw new AppError('BAD_REQUEST', t('singleChoice'));
      c.replies.push({ id: nextReplyId(c), author: src.author, role: src.role, text, createdAt: now, answerTo, choices, ...deviceOf(src) });
      c.updatedAt = now;
      return c;
    });
  }

  const attachments = await cleanAttachments(dir, input.attachments);
  const text = attachments.length ? optionalText(input.text) : cleanText(input.text);
  return mutate(dir, (data, now) => {
    const c = find(data, id);
    c.replies.push({
      id: nextReplyId(c), author: src.author, role: src.role, text, createdAt: now,
      ...(attachments.length ? { attachments } : {}),
      ...deviceOf(src),
    });
    c.updatedAt = now;
    return c;
  });
}

export async function resolveComment(
  dir: string,
  id: string,
  input: { note?: unknown; author?: unknown } = {},
  def: Source = USER_SOURCE,
): Promise<Comment> {
  const note = typeof input.note === 'string' && input.note.trim() ? cleanText(input.note, 'note') : null;
  const { author } = source(input, def);
  return mutate(dir, (data, now) => {
    const c = find(data, id);
    c.status = 'resolved';
    c.resolvedAt = now;
    c.resolvedBy = author;
    c.resolution = note;
    c.updatedAt = now;
    return c;
  }, (c, now) => decisionLine(c, now));
}

export async function reopenComment(dir: string, id: string): Promise<Comment> {
  let wasResolved = false;
  return mutate(dir, (data, now) => {
    const c = find(data, id);
    wasResolved = c.status === 'resolved';
    c.status = 'open';
    c.resolvedAt = null;
    c.resolvedBy = null;
    c.resolution = null;
    c.updatedAt = now;
    return c;
  }, (c, now) => (wasResolved ? decisionLine(c, now, w.in(getProcessLocale(), 'reopened')) : null));
}

/**
 * Catat di komentar bahwa perubahan dari sebuah run agent dibatalkan. Komentar yang disentuh:
 * yang dibalas atau di-resolve agent dalam rentang waktu run, ditambah `ids` (komentar yang diminta
 * dikerjakan). Komentar yang di-resolve dalam run dibuka lagi. Balasan berperan agent sehingga
 * giliran kembali ke pengguna. Mengembalikan id komentar yang diberi balasan.
 */
export async function noteUndo(
  dir: string,
  run: { since: string; until: string; ids?: readonly string[] },
  text: string,
  author = 'prototyper',
): Promise<string[]> {
  const since = Date.parse(run.since);
  const until = Date.parse(run.until) + 2000; // balasan yang ditulis tepat saat proses keluar
  const inRun = (iso: string | null) => {
    const t = iso ? Date.parse(iso) : NaN;
    return t >= since && t <= until;
  };
  const wanted = new Set(run.ids ?? []);
  return update(dir, (data, now) => {
    const touched: string[] = [];
    const decisions: string[] = [];
    for (const c of data.comments) {
      const resolvedInRun = c.status === 'resolved' && inRun(c.resolvedAt);
      const repliedInRun = c.replies.some((r) => r.role === 'agent' && inRun(r.createdAt));
      if (!resolvedInRun && !repliedInRun && !wanted.has(c.id)) continue;
      if (resolvedInRun) {
        c.status = 'open';
        c.resolvedAt = null;
        c.resolvedBy = null;
        c.resolution = null;
      }
      if (c.status !== 'open') continue;
      // Dicatat sebelum balasan pembatalan ditambahkan, agar "hasil" = laporan agent yang dibatalkan.
      const report = lastAgentReport(c);
      const l = getProcessLocale();
      const outcome = w.in(l, 'undone', { report: report ? ` (${report})` : '', reopened: resolvedInRun ? w.in(l, 'undoneReopened') : '' });
      decisions.push(decisionLine(c, now, outcome));
      c.replies.push({ id: nextReplyId(c), author, role: 'agent', text, createdAt: now });
      c.updatedAt = now;
      touched.push(c.id);
    }
    return { value: touched, changed: touched.length > 0, decisions };
  });
}

/** Semua lampiran yang dirujuk komentar (beserta balasannya). */
export function attachmentsOf(comments: readonly StoredComment[]): string[] {
  return comments.flatMap((c) => [...(c.attachments ?? []), ...c.replies.flatMap((r) => r.attachments ?? [])]);
}

/**
 * Ubah teks komentar yang belum dikerjakan agent. Lampiran tetap; teks boleh kosong bila komentar
 * berlampiran. Balasan pengguna (bila ada) tidak ikut diubah.
 */
export async function editComment(dir: string, id: string, input: { text?: unknown }, guard: EditGuard = {}): Promise<Comment> {
  return update(dir, (data, now) => {
    const c = find(data, id);
    assertEditable(c, guard, 'verbEdit');
    const text = c.attachments?.length ? optionalText(input.text) : cleanText(input.text);
    if (text === c.text) return { value: decorate(c), changed: false };
    c.text = text;
    c.editedAt = now;
    c.updatedAt = now;
    return { value: decorate(c), changed: true };
  });
}

function findReply(c: StoredComment, rid: string): StoredReply {
  const r = c.replies.find((x) => x.id === rid);
  if (!r) throw new AppError('NOT_FOUND', t('replyNotFound', { rid, id: c.id }));
  return r;
}

function assertReplyEditable(c: StoredComment, r: StoredReply, guard: EditGuard, verbKey: Verb): void {
  if (guard.force) return;
  const verb = t(verbKey);
  if (!replyUntouched(c, r)) {
    const why = t(c.status !== 'open' ? 'whyReplyResolved'
      : r.role !== 'user' ? 'whyByAgent'
        : r.options || r.answerTo ? 'whyReplyChoice'
          : 'whyReplyAnswered');
    throw new AppError('CONFLICT', t('replyLocked', { rid: r.id, why, verb }));
  }
  if (guard.working?.(decorate(c))) {
    throw new AppError('CONFLICT', t('replyWorking', { id: c.id, verb }));
  }
}

/** Ubah teks balasan pengguna yang belum ditanggapi agent. Teks boleh kosong bila balasan berlampiran. */
export async function editReply(dir: string, id: string, rid: string, input: { text?: unknown }, guard: EditGuard = {}): Promise<Comment> {
  return update(dir, (data, now) => {
    const c = find(data, id);
    const r = findReply(c, rid);
    assertReplyEditable(c, r, guard, 'verbEdit');
    const text = r.attachments?.length ? optionalText(input.text) : cleanText(input.text);
    if (text === r.text) return { value: decorate(c), changed: false };
    r.text = text;
    r.editedAt = now;
    c.updatedAt = now;
    return { value: decorate(c), changed: true };
  });
}

/** Hapus balasan pengguna yang belum ditanggapi agent; gambar lampirannya ikut dihapus bila tidak dipakai lagi. */
export async function deleteReply(dir: string, id: string, rid: string, guard: EditGuard = {}): Promise<Comment> {
  let removed: StoredReply | null = null;
  let remaining: StoredComment[] = [];
  const out = await mutate(dir, (data, now) => {
    const c = find(data, id);
    const r = findReply(c, rid);
    assertReplyEditable(c, r, guard, 'verbDelete');
    c.replySeq = Math.max(c.replySeq ?? 0, c.replies.length, ...c.replies.map((x) => replyIndex(x.id)));
    c.replies = c.replies.filter((x) => x !== r);
    c.updatedAt = now;
    removed = r;
    remaining = data.comments;
    return c;
  });
  const files = (removed as StoredReply | null)?.attachments ?? [];
  if (files.length) {
    const keep = new Set(attachmentsOf([...remaining, ...(await readArchive(dir).catch(() => []))]));
    await removeUnreferenced(dir, files, keep).catch(() => {});
  }
  return out;
}

/** Hapus komentar yang belum dikerjakan agent (`guard.force` = komentar apa pun). */
export async function deleteComment(dir: string, id: string, guard: EditGuard = {}): Promise<Comment> {
  let remaining: StoredComment[] = [];
  const removed = await mutate(dir, (data) => {
    const c = find(data, id);
    assertEditable(c, guard, 'verbDelete');
    data.comments = data.comments.filter((x) => x !== c);
    remaining = data.comments;
    return c;
  });
  // Gambar komentar yang dihapus ikut dihapus, kecuali masih dipakai komentar lain (termasuk arsip).
  const files = attachmentsOf([removed]);
  if (files.length) {
    const keep = new Set(attachmentsOf([...remaining, ...(await readArchive(dir).catch(() => []))]));
    await removeUnreferenced(dir, files, keep).catch(() => {});
  }
  return removed;
}
