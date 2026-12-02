// Tag prototype di Web UI (dialog Baru): aturan sama dengan normalizeTags di src/core/scaffold.ts
// (ada tes yang memastikan keduanya sejalan). Fungsi murni tanpa DOM.

export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

/** Rapikan satu tag: tanpa spasi di tepi & awalan "#", spasi di tengah jadi "-". '' = tidak valid. */
export const cleanTag = (raw) => String(raw ?? '').trim().replace(/^#+/, '').trim().replace(/\s+/g, '-').slice(0, MAX_TAG_LENGTH);

/** Tambahkan teks ketikan (boleh beberapa, dipisah koma) ke daftar; duplikat (abaikan huruf besar-kecil) dibuang. */
export function addTags(tags, raw) {
  const out = [...tags];
  const seen = new Set(out.map((x) => x.toLowerCase()));
  for (const part of String(raw ?? '').split(',')) {
    const tag = cleanTag(part);
    if (!tag || seen.has(tag.toLowerCase()) || out.length >= MAX_TAGS) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
  }
  return out;
}

/** Saran tag: tag yang sudah dipakai prototype lain, belum dipilih, urut dari yang paling sering. */
export function tagSuggestions(prototypes, chosen) {
  const taken = new Set(chosen.map((x) => x.toLowerCase()));
  const count = new Map();
  for (const p of prototypes) {
    for (const tag of p.tags ?? []) {
      const key = tag.toLowerCase();
      if (taken.has(key)) continue;
      const cur = count.get(key);
      count.set(key, { tag: cur?.tag ?? tag, n: (cur?.n ?? 0) + 1 });
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).map((x) => x.tag);
}
