import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

type Comment = { id: string; status?: string; createdAt?: string; replies: { id: string; createdAt?: string; editedAt?: string }[] };
type Tabs = { tabs: string[]; active: string | null; seen: Record<string, string> };
type M = {
  MAX_TABS: number;
  emptyTabs: () => Tabs;
  parseTabs: (raw: string) => Tabs;
  openTab: (st: Tabs, cid: string | null) => Tabs;
  closeTab: (st: Tabs, cid: string) => Tabs;
  closeOtherTabs: (st: Tabs) => Tabs;
  closeAllTabs: (st: Tabs) => Tabs;
  pruneTabs: (st: Tabs, ids: Set<string>) => Tabs;
  markSeen: (st: Tabs, comments: Comment[]) => Tabs;
  isUnread: (st: Tabs, c: Comment) => boolean;
  LIST_PAGE: number;
  pageOf: <T>(items: T[], limit?: number) => { shown: T[]; more: number; next: number };
};
let m: M;

beforeAll(async () => {
  m = (await import(pathToFileURL(path.resolve('web', 'cmtabs.js')).href)) as M;
});

const cmt = (id: string, n = 0): Comment => ({
  id,
  status: 'open',
  createdAt: '2026-12-01T00:00:00Z',
  replies: Array.from({ length: n }, (_, i) => ({ id: `${id}-r${i + 1}`, createdAt: `2026-12-01T00:0${i + 1}:00Z` })),
});

describe('tab percakapan komentar (web/cmtabs.js)', () => {
  it('buka tab: menambah di kanan, membuka ulang hanya mengaktifkan, null = tab Daftar', () => {
    let st = m.openTab(m.emptyTabs(), 'c1');
    st = m.openTab(st, 'c2');
    expect(st).toMatchObject({ tabs: ['c1', 'c2'], active: 'c2' });
    st = m.openTab(st, 'c1');
    expect(st).toMatchObject({ tabs: ['c1', 'c2'], active: 'c1' });
    st = m.openTab(st, null);
    expect(st).toMatchObject({ tabs: ['c1', 'c2'], active: null });
  });

  it('batas tab: tab tertua yang tidak aktif ditutup', () => {
    let st = m.emptyTabs();
    for (let i = 1; i <= m.MAX_TABS; i++) st = m.openTab(st, `c${i}`);
    st = m.openTab(st, 'c1'); // c1 aktif, jadi bukan yang dibuang
    st = m.openTab(st, 'cx');
    expect(st.tabs).toHaveLength(m.MAX_TABS);
    expect(st.tabs).toContain('c1');
    expect(st.tabs).not.toContain('c2');
    expect(st.active).toBe('cx');
  });

  it('tutup tab aktif pindah ke kanan, lalu kiri, lalu Daftar', () => {
    let st = ['c1', 'c2', 'c3'].reduce(m.openTab, m.emptyTabs());
    st = m.openTab(st, 'c2');
    st = m.closeTab(st, 'c2');
    expect(st).toMatchObject({ tabs: ['c1', 'c3'], active: 'c3' });
    st = m.closeTab(st, 'c3');
    expect(st).toMatchObject({ tabs: ['c1'], active: 'c1' });
    st = m.closeTab(st, 'c1');
    expect(st).toMatchObject({ tabs: [], active: null });
    // menutup tab yang tidak aktif tidak memindahkan tab aktif
    st = m.closeTab(m.openTab(m.openTab(m.emptyTabs(), 'a'), 'b'), 'a');
    expect(st).toMatchObject({ tabs: ['b'], active: 'b' });
  });

  it('menu dropdown: tutup tab lain / semua tab', () => {
    let st = ['c1', 'c2', 'c3'].reduce(m.openTab, m.emptyTabs());
    st = m.markSeen(m.openTab(st, 'c2'), [cmt('c1'), cmt('c2'), cmt('c3')]);
    expect(m.closeOtherTabs(st)).toMatchObject({ tabs: ['c2'], active: 'c2' });
    expect(Object.keys(m.closeOtherTabs(st).seen)).toEqual(['c2']);
    expect(m.closeOtherTabs(m.openTab(st, null))).toMatchObject({ tabs: [], active: null }); // dari tab Daftar
    expect(m.closeAllTabs(st)).toEqual(m.emptyTabs());
  });

  it('komentar yang dihapus: tabnya ikut tertutup', () => {
    let st = ['c1', 'c2', 'c3'].reduce(m.openTab, m.emptyTabs());
    st = m.openTab(st, 'c2');
    st = m.pruneTabs(st, new Set(['c1', 'c3']));
    expect(st).toMatchObject({ tabs: ['c1', 'c3'], active: 'c3' });
    expect(m.pruneTabs(st, new Set(['c1', 'c3']))).toBe(st); // tidak berubah = objek yang sama
  });

  it('penanda pesan baru di tab yang tidak sedang dilihat', () => {
    let st = m.openTab(m.openTab(m.emptyTabs(), 'c1'), 'c2');
    st = m.markSeen(st, [cmt('c1', 1), cmt('c2', 0)]);
    expect(m.isUnread(st, cmt('c1', 1))).toBe(false);
    // agent membalas c1 saat pengguna di tab c2
    expect(m.isUnread(st, cmt('c1', 2))).toBe(true);
    expect(m.isUnread(st, { ...cmt('c1', 1), status: 'resolved' })).toBe(true);
    // membuka tab c1 menandainya terbaca
    st = m.markSeen(m.openTab(st, 'c1'), [cmt('c1', 2), cmt('c2', 0)]);
    expect(m.isUnread(st, cmt('c1', 2))).toBe(false);
    // komentar yang tidak dibuka di tab tidak pernah ditandai
    expect(m.isUnread(st, cmt('c9', 3))).toBe(false);
  });

  it('daftar bertahap: LIST_PAGE kartu pertama, "Tampilkan lagi" menambah satu halaman', () => {
    const P = m.LIST_PAGE;
    const items = Array.from({ length: P * 2 + 3 }, (_, i) => i);
    expect(m.pageOf(items)).toEqual({ shown: items.slice(0, P), more: P + 3, next: P });
    expect(m.pageOf(items, P * 2)).toMatchObject({ more: 3, next: 3 });
    expect(m.pageOf(items, P * 3)).toMatchObject({ shown: items, more: 0, next: 0 });
    expect(m.pageOf(items.slice(0, 4))).toMatchObject({ more: 0 }); // sedikit komentar: tanpa tombol
    expect(m.pageOf(items, 0).shown).toHaveLength(P); // limit aneh → minimal satu halaman
    expect(m.pageOf(items, Number.NaN).shown).toHaveLength(P);
  });

  it('parseTabs: data tersimpan yang rusak/asing aman', () => {
    expect(m.parseTabs('bukan json')).toEqual(m.emptyTabs());
    expect(m.parseTabs('null')).toEqual(m.emptyTabs());
    expect(m.parseTabs(JSON.stringify({ tabs: ['c1', 'c1', 3, ''], active: 'c9', seen: { c1: 'k', c2: 'x' } })))
      .toEqual({ tabs: ['c1'], active: null, seen: { c1: 'k' } });
    const st = m.openTab(m.openTab(m.emptyTabs(), 'c1'), 'c2');
    expect(m.parseTabs(JSON.stringify(st))).toEqual(st);
  });
});
