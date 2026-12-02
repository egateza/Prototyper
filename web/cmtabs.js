// Tab percakapan komentar di Web UI: tab "Daftar" (active = null) + satu tab per komentar yang dibuka.
// Fungsi murni (tanpa DOM) agar bisa diuji; app.js menyimpan keadaannya per prototype di localStorage.
// Keadaan: { tabs: string[] (id komentar, urutan tab), active: string | null, seen: { [cid]: kunci pesan terakhir } }

/** Batas tab terbuka; membuka yang berikutnya menutup tab tertua yang tidak aktif. */
export const MAX_TABS = 8;

export const emptyTabs = () => ({ tabs: [], active: null, seen: {} });

/** Baca keadaan tersimpan (JSON); data rusak/asing → keadaan kosong. */
export function parseTabs(raw) {
  let v;
  try { v = JSON.parse(raw); } catch { return emptyTabs(); }
  if (!v || typeof v !== 'object') return emptyTabs();
  const tabs = [...new Set(Array.isArray(v.tabs) ? v.tabs.filter((x) => typeof x === 'string' && x) : [])].slice(-MAX_TABS);
  const seen = {};
  if (v.seen && typeof v.seen === 'object') for (const k of tabs) if (typeof v.seen[k] === 'string') seen[k] = v.seen[k];
  return { tabs, active: tabs.includes(v.active) ? v.active : null, seen };
}

/** Kunci pesan terakhir sebuah komentar: berubah bila ada balasan baru atau isi diedit. */
export function lastKey(c) {
  const last = c.replies?.length ? c.replies[c.replies.length - 1] : c;
  return `${c.replies?.length ?? 0}|${last.id ?? ''}|${last.editedAt ?? last.createdAt ?? ''}|${c.status ?? ''}`;
}

/** Buka (atau pindah ke) tab komentar cid. null = kembali ke tab Daftar. */
export function openTab(st, cid) {
  if (!cid) return { ...st, active: null };
  let tabs = st.tabs.includes(cid) ? [...st.tabs] : [...st.tabs, cid];
  while (tabs.length > MAX_TABS) {
    const drop = tabs.find((x) => x !== cid && x !== st.active) ?? tabs.find((x) => x !== cid);
    tabs = tabs.filter((x) => x !== drop);
  }
  return { tabs, active: cid, seen: pick(st.seen, tabs) };
}

/** Tutup tab cid; bila tab itu aktif, pindah ke tetangga kanan, lalu kiri, lalu Daftar. */
export function closeTab(st, cid) {
  if (!st.tabs.includes(cid)) return st;
  return keepTabs(st, st.tabs.filter((x) => x !== cid));
}

/** Tutup semua tab kecuali yang aktif (di tab Daftar: tutup semua). */
export function closeOtherTabs(st) {
  return keepTabs(st, st.active ? [st.active] : []);
}

/** Tutup semua tab percakapan; kembali ke tab Daftar. */
export const closeAllTabs = (st) => keepTabs(st, []);

/** Buang tab untuk komentar yang sudah tidak ada (mis. dihapus). */
export function pruneTabs(st, ids) {
  const tabs = st.tabs.filter((x) => ids.has(x));
  if (tabs.length === st.tabs.length) return st;
  return keepTabs(st, tabs);
}

/** Tandai komentar aktif sudah dibaca; tab lain yang baru dibuka juga dianggap terbaca sejak saat itu. */
export function markSeen(st, comments) {
  let seen = st.seen;
  for (const c of comments) {
    if (!st.tabs.includes(c.id)) continue;
    if (c.id === st.active || seen[c.id] === undefined) {
      const k = lastKey(c);
      if (seen[c.id] !== k) seen = { ...seen, [c.id]: k };
    }
  }
  return seen === st.seen ? st : { ...st, seen };
}

/** Ada pesan baru di tab yang tidak sedang dilihat. */
export const isUnread = (st, c) => c.id !== st.active && st.seen[c.id] !== undefined && st.seen[c.id] !== lastKey(c);

function keepTabs(st, tabs) {
  const i = st.tabs.indexOf(st.active);
  let active = st.active;
  if (active && !tabs.includes(active)) {
    // tetangga terdekat yang masih ada (kanan dulu)
    active = st.tabs.slice(i + 1).find((x) => tabs.includes(x)) ?? st.tabs.slice(0, i).reverse().find((x) => tabs.includes(x)) ?? null;
  }
  return { tabs, active, seen: pick(st.seen, tabs) };
}

// ---------- Daftar komentar bertahap ("Tampilkan lagi") ----------
/** Jumlah kartu di tab Daftar per langkah. */
export const LIST_PAGE = 10;

/** Potong daftar ke `limit` kartu pertama; `next` = jumlah yang ditambahkan tombol "Tampilkan lagi". */
export function pageOf(items, limit = LIST_PAGE) {
  const n = Math.max(LIST_PAGE, Number.isFinite(limit) ? Math.floor(limit) : LIST_PAGE);
  const shown = items.slice(0, n);
  const more = items.length - shown.length;
  return { shown, more, next: Math.min(more, LIST_PAGE) };
}

function pick(seen, tabs) {
  const out = {};
  for (const k of tabs) if (seen[k] !== undefined) out[k] = seen[k];
  return out;
}
