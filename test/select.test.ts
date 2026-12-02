import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

type Opt = { label: string; disabled?: boolean };
type M = {
  moveIndex: (options: Opt[], from: number, dir: 1 | -1 | 'first' | 'last') => number;
  typeahead: (options: Opt[], from: number, text: string) => number;
};
let m: M;

beforeAll(async () => {
  m = (await import(pathToFileURL(path.resolve('web', 'select.js')).href)) as M;
});

const opts: Opt[] = [
  { label: 'Tanpa desain sistem' },
  { label: 'Sembako DS', disabled: true },
  { label: 'ERP - Pelangi Indodata' },
  { label: 'SpeakUP Design System' },
];

describe('dropdown pengganti <select> (web/select.js)', () => {
  it('panah melewati opsi disabled dan berhenti di ujung', () => {
    expect(m.moveIndex(opts, 0, 1)).toBe(2);
    expect(m.moveIndex(opts, 2, -1)).toBe(0);
    expect(m.moveIndex(opts, 3, 1)).toBe(3); // ujung bawah: tetap
    expect(m.moveIndex(opts, 0, -1)).toBe(0);
    expect(m.moveIndex(opts, -1, 'first')).toBe(0);
    expect(m.moveIndex(opts, 0, 'last')).toBe(3);
    expect(m.moveIndex([{ label: 'x', disabled: true }], -1, 'first')).toBe(-1);
  });

  it('ketik huruf awal untuk lompat (berputar, abaikan disabled & huruf besar-kecil)', () => {
    expect(m.typeahead(opts, 0, 's')).toBe(3); // "Sembako DS" disabled → SpeakUP
    expect(m.typeahead(opts, 3, 't')).toBe(0); // berputar ke awal
    expect(m.typeahead(opts, 0, 'erp')).toBe(2);
    expect(m.typeahead(opts, 0, 'zzz')).toBe(-1);
  });
});
