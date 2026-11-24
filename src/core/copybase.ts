import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { readJsonFile, writeJsonAtomic } from './fsutil.js';

/**
 * Catatan isi yang terakhir disalin Prototyper ke prototype pemakai (desain sistem & API Spec):
 * sidik SHA-256 per file salinan. Dengan titik acuan ini status salinan bisa membedakan
 * "sumber berubah" (aman disinkron) dari "salinan diubah di prototype ini" (sinkron akan menimpa):
 *
 * | salinan vs catatan | sumber vs catatan | status     |
 * |--------------------|-------------------|------------|
 * | sama               | sama              | ok         |
 * | sama               | berubah           | outdated   |
 * | berubah            | sama              | modified   |
 * | berubah            | berubah           | conflict   |
 *
 * Salinan tanpa catatan (dibuat Prototyper versi lama, atau sumbernya diganti) yang berbeda dari
 * sumber dianggap `outdated`, seperti sebelumnya.
 */
export const COPIES_FILE = path.join('.prototyper', 'copies.json');

const entrySchema = z.object({
  /** Asal salinan, mis. "api-spec:toko-api" / "design-system:brand-ds". */
  source: z.string(),
  hash: z.string(),
  at: z.string(),
});
type CopyEntry = z.output<typeof entrySchema>;
const fileSchema = z.object({ version: z.literal(1), files: z.record(z.string(), entrySchema) });
type CopiesFile = z.output<typeof fileSchema>;

export type CopyState = 'ok' | 'outdated' | 'modified' | 'conflict' | 'missing' | 'source-missing';

export const hashContent = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

export const copySource = (kind: 'api-spec' | 'design-system', id: string): string => `${kind}:${id}`;

const keyOf = (rel: string) => rel.replace(/\\/g, '/').toLowerCase();

/** Catatan salinan prototype (file rusak/tidak ada = kosong). */
export async function readCopies(dir: string): Promise<Record<string, CopyEntry>> {
  try {
    const r = fileSchema.safeParse(await readJsonFile(path.join(dir, COPIES_FILE)));
    return r.success ? r.data.files : {};
  } catch {
    return {};
  }
}

const locks = new Map<string, Promise<unknown>>();

/** Catat isi yang baru disalin (atau yang sudah sama dengan sumber). Kunci per folder prototype. */
export function recordCopies(dir: string, source: string, files: Array<{ rel: string; content: Buffer }>): Promise<void> {
  if (!files.length) return Promise.resolve();
  const file = path.join(dir, COPIES_FILE);
  const key = path.resolve(file).toLowerCase();
  const run = async () => {
    const current: CopiesFile = { version: 1, files: await readCopies(dir) };
    const at = new Date().toISOString();
    let changed = false;
    for (const f of files) {
      const hash = hashContent(f.content);
      const k = keyOf(f.rel);
      const old = current.files[k];
      if (old?.hash === hash && old.source === source) continue;
      current.files[k] = { source, hash, at };
      changed = true;
    }
    if (changed) await writeJsonAtomic(file, current);
  };
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(run, run);
  locks.set(key, next.catch(() => {}));
  return next;
}

/**
 * Status satu file salinan. `want` = isi yang akan ditulis dari sumber sekarang (null = sumber
 * tidak ada), `have` = isi salinan sekarang (null = belum ada), `base` = catatan salinan terakhir.
 */
export function copyFileState(want: Buffer | null, have: Buffer | null, base: CopyEntry | undefined, source: string): CopyState {
  if (!want) return 'source-missing';
  if (!have) return 'missing';
  if (have.equals(want)) return 'ok';
  if (!base || base.source !== source) return 'outdated';
  const local = hashContent(have) !== base.hash;
  const upstream = hashContent(want) !== base.hash;
  return local ? (upstream ? 'conflict' : 'modified') : 'outdated';
}

export function baseEntry(copies: Record<string, CopyEntry>, rel: string): CopyEntry | undefined {
  return copies[keyOf(rel)];
}

/** Gabungan status beberapa file: perubahan lokal + sumber = conflict, lalu modified, missing, outdated. */
export function combineStates(states: CopyState[]): CopyState {
  const local = states.some((s) => s === 'modified' || s === 'conflict');
  const upstream = states.some((s) => s === 'outdated' || s === 'conflict');
  if (local) return upstream ? 'conflict' : 'modified';
  if (states.includes('source-missing')) return 'source-missing';
  if (states.includes('missing')) return 'missing';
  if (states.includes('outdated')) return 'outdated';
  return 'ok';
}

/** Salinan yang diubah di prototype pemakai (sinkron tanpa paksa tidak menimpanya). */
export const isChangedHere = (s: CopyState | null | undefined): boolean => s === 'modified' || s === 'conflict';
