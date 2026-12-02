import type { Registry, ResolvedPrototype } from './registry.js';

/**
 * Mention project di komentar: `@<id>` (id prototype/desain sistem/API Spec). Project yang di-mention
 * menjadi referensi agent: ikut tampil di data komentar (`mentions`) dan foldernya boleh dibaca agent.
 *
 * Aturan sintaks: `@` di awal teks atau setelah karakter yang bukan huruf/angka/`@`/`/`/`.`/`-`
 * (jadi alamat email `a@b.com` dan path `x/@y` tidak terhitung), diikuti id yang valid. Bagian kode
 * Markdown (`…` dan blok ```) diabaikan.
 */
const MENTION_RE = /(^|[^\w@/.-])@([a-z0-9][a-z0-9-]{1,62})(?![\w-])/g;

export type MentionKind = 'prototype' | 'design-system' | 'api-spec';

export interface Mention {
  id: string;
  name: string;
  path: string;
  kind: MentionKind;
}

/** Buang kode Markdown (blok ``` / ~~~ dan `inline`) agar contoh kode tidak dianggap mention. */
function stripCode(text: string): string {
  const keep: string[] = [];
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const f = line.match(/^\s*(```|~~~)/)?.[1];
    if (fence) { if (f === fence) fence = null; continue; }
    if (f) { fence = f; continue; }
    keep.push(line);
  }
  return keep.join('\n').replace(/(`+)[\s\S]*?\1/g, ' ');
}

/** Id unik (urutan kemunculan) yang di-mention dalam teks. Belum dicek ke registry. */
export function mentionIds(text: string | null | undefined): string[] {
  if (!text) return [];
  const out = new Set<string>();
  for (const m of stripCode(text).matchAll(MENTION_RE)) out.add(m[2]!);
  return [...out];
}

/** Mention di komentar beserta balasannya. */
export function commentMentionIds(c: { text: string; replies?: readonly { text: string }[] }): string[] {
  return [...new Set([c.text, ...(c.replies ?? []).map((r) => r.text)].flatMap((t) => mentionIds(t)))];
}

export function mentionKind(p: ResolvedPrototype): MentionKind {
  if (p.manifest?.designSystem?.source === true) return 'design-system';
  if (p.manifest?.apiSpec?.source === true) return 'api-spec';
  return 'prototype';
}

/**
 * Cocokkan id dengan registry: id yang tidak terdaftar dan prototype itu sendiri (`selfId`) dilewati.
 * `all` = hasil `registry.list()` bila sudah ada (hindari membaca ulang registry per komentar).
 */
export async function resolveMentions(
  registry: Registry,
  ids: readonly string[],
  selfId?: string,
  all?: readonly ResolvedPrototype[],
): Promise<Mention[]> {
  const wanted = ids.filter((id) => id !== selfId);
  if (!wanted.length) return [];
  const byId = new Map((all ?? (await registry.list())).map((p) => [p.id, p]));
  const out: Mention[] = [];
  for (const id of wanted) {
    const p = byId.get(id);
    if (p) out.push({ id: p.id, name: p.manifest?.name ?? p.id, path: p.path, kind: mentionKind(p) });
  }
  return out;
}

/** Tambahkan `mentions` (hanya bila ada) ke tiap komentar. Registry dibaca sekali. */
export async function withMentions<T extends { text: string; replies?: readonly { text: string }[] }>(
  registry: Registry,
  selfId: string,
  comments: T[],
): Promise<(T & { mentions?: Mention[] })[]> {
  const idsPer = comments.map((c) => commentMentionIds(c));
  if (!idsPer.some((ids) => ids.length)) return comments;
  const all = await registry.list();
  return Promise.all(comments.map(async (c, i) => {
    const mentions = await resolveMentions(registry, idsPer[i]!, selfId, all);
    return mentions.length ? { ...c, mentions } : c;
  }));
}
