import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listApiSpecs, syncApiSpec, useApiSpec } from '../src/core/apispec.js';
import { combineStates, COPIES_FILE, copyFileState, hashContent } from '../src/core/copybase.js';
import { listDesignSystems, syncDesignSystem } from '../src/core/designsystem.js';
import { Registry } from '../src/core/registry.js';
import { createPrototype } from '../src/core/scaffold.js';
import { buildApp } from '../src/server/app.js';
import { testConfig, tmpDir } from './helpers.js';

const buf = (s: string) => Buffer.from(s, 'utf8');
const read = (...p: string[]) => readFileSync(path.join(...p), 'utf8');

describe('status salinan tiga arah', () => {
  const src = 'api-spec:x';
  const base = (s: string, source = src) => ({ source, hash: hashContent(buf(s)), at: '' });
  it('membedakan sumber berubah, salinan diubah, dan keduanya', () => {
    expect(copyFileState(buf('a'), buf('a'), base('a'), src)).toBe('ok');
    expect(copyFileState(buf('b'), buf('a'), base('a'), src)).toBe('outdated');
    expect(copyFileState(buf('a'), buf('a2'), base('a'), src)).toBe('modified');
    expect(copyFileState(buf('b'), buf('a2'), base('a'), src)).toBe('conflict');
    expect(copyFileState(buf('a'), null, base('a'), src)).toBe('missing');
    expect(copyFileState(null, buf('a'), base('a'), src)).toBe('source-missing');
    // Tanpa catatan, atau catatan dari sumber lain: perilaku lama (berbeda = outdated).
    expect(copyFileState(buf('b'), buf('a2'), undefined, src)).toBe('outdated');
    expect(copyFileState(buf('b'), buf('a2'), base('a', 'api-spec:lain'), src)).toBe('outdated');
  });
  it('gabungan beberapa file', () => {
    expect(combineStates(['ok', 'ok'])).toBe('ok');
    expect(combineStates(['modified', 'ok'])).toBe('modified');
    expect(combineStates(['modified', 'outdated'])).toBe('conflict');
    expect(combineStates(['modified', 'missing'])).toBe('modified');
    expect(combineStates(['ok', 'missing'])).toBe('missing');
    expect(combineStates(['outdated', 'ok'])).toBe('outdated');
  });
});

async function setup() {
  const reg = new Registry(tmpDir());
  const workspace = tmpDir('prototyper-ws-');
  const spec = (await createPrototype(reg, { id: 'toko-api', template: 'api-spec', workspace })).prototype;
  const ds = (await createPrototype(reg, { id: 'brand-ds', template: 'design-system', workspace })).prototype;
  const kasir = (await createPrototype(reg, { id: 'kasir', apiSpec: 'toko-api', designSystem: 'brand-ds', workspace })).prototype;
  return { reg, spec, ds, kasir };
}

describe('API Spec: salinan yang diubah di pemakai', () => {
  it('modified tidak ditimpa sync; conflict; --force menimpa', async () => {
    const { reg, spec, kasir } = await setup();
    const status = async () => (await listApiSpecs(reg))[0]?.consumers[0];
    expect(await status()).toMatchObject({ state: 'ok', outdated: false, changedHere: false });

    // Sumber berubah → outdated, aman disinkron.
    appendFileSync(path.join(spec.path, 'openapi.yaml'), '# catatan sumber\n');
    expect(await status()).toMatchObject({ state: 'outdated', outdated: true, changedHere: false });
    expect((await syncApiSpec(reg, 'kasir'))[0]).toMatchObject({ action: 'updated', state: 'outdated' });
    expect(await status()).toMatchObject({ state: 'ok' });

    // Salinan diubah di pemakai → modified; sync tidak menimpanya.
    const copy = path.join(kasir.path, 'api', 'openapi.yaml');
    appendFileSync(copy, '# diubah di kasir\n');
    expect(await status()).toMatchObject({ state: 'modified', outdated: false, changedHere: true });
    expect((await syncApiSpec(reg, 'toko-api'))[0]).toMatchObject({ action: 'kept', state: 'modified' });
    expect(read(copy)).toContain('# diubah di kasir');
    // Memasang ulang API Spec yang sama juga tidak menimpa.
    expect((await useApiSpec(reg, 'kasir', 'toko-api')).action).toBe('kept');

    // Sumber ikut berubah → conflict.
    appendFileSync(path.join(spec.path, 'openapi.yaml'), '# sumber lagi\n');
    expect(await status()).toMatchObject({ state: 'conflict', outdated: false, changedHere: true });
    expect((await syncApiSpec(reg, 'kasir'))[0]?.action).toBe('kept');

    // --force menimpa dan menjadi titik acuan baru.
    expect((await syncApiSpec(reg, 'kasir', { force: true }))[0]).toMatchObject({ action: 'updated', state: 'conflict' });
    expect(read(copy)).not.toContain('# diubah di kasir');
    expect(await status()).toMatchObject({ state: 'ok', changedHere: false });

    // client.js yang diedit tangan juga terhitung "diubah di sini".
    appendFileSync(path.join(kasir.path, 'api', 'client.js'), '// tambahan\n');
    expect(await status()).toMatchObject({ state: 'modified' });
  });

  it('salinan lama tanpa catatan: catatan dibuat saat masih sama, lalu perubahan terdeteksi', async () => {
    const { reg, kasir } = await setup();
    rmSync(path.join(kasir.path, COPIES_FILE));
    const status = async () => (await listApiSpecs(reg))[0]?.consumers[0];
    expect(await status()).toMatchObject({ state: 'ok' }); // mencatat titik acuan
    expect(JSON.parse(read(kasir.path, COPIES_FILE)).files['api/openapi.yaml']).toMatchObject({ source: 'api-spec:toko-api' });
    appendFileSync(path.join(kasir.path, 'api', 'openapi.yaml'), '# x\n');
    expect(await status()).toMatchObject({ state: 'modified' });

    // Tanpa catatan dan sudah berbeda: dianggap outdated (perilaku lama) dan ditimpa sync.
    rmSync(path.join(kasir.path, COPIES_FILE));
    expect(await status()).toMatchObject({ state: 'outdated' });
    expect((await syncApiSpec(reg, 'kasir'))[0]?.action).toBe('updated');
  });
});

describe('desain sistem: salinan yang diubah di pemakai', () => {
  it('file yang diubah dilewati, file lain tetap diperbarui', async () => {
    const { reg, ds, kasir } = await setup();
    const consumer = async () => (await listDesignSystems(reg))[0]?.consumers[0];
    expect(await consumer()).toMatchObject({ state: 'ok', changedHere: false });

    appendFileSync(path.join(kasir.path, 'design-system', 'tokens.css'), '/* lokal */\n');
    appendFileSync(path.join(ds.path, 'components.css'), '/* sumber */\n');
    const c = await consumer();
    expect(c).toMatchObject({ state: 'conflict', outdated: true, changedHere: true });
    expect(c?.files).toEqual([
      { file: 'design-system/tokens.css', state: 'modified' },
      { file: 'design-system/components.css', state: 'outdated' },
    ]);

    const r = (await syncDesignSystem(reg, 'brand-ds'))[0];
    expect(r?.files.map((f) => f.action)).toEqual(['kept', 'updated']);
    expect(read(kasir.path, 'design-system', 'tokens.css')).toContain('/* lokal */');
    expect(read(kasir.path, 'design-system', 'components.css')).toContain('/* sumber */');
    expect(await consumer()).toMatchObject({ state: 'modified', outdated: false });

    expect((await syncDesignSystem(reg, 'kasir', { force: true }))[0]?.files.map((f) => f.action)).toEqual(['updated', 'unchanged']);
    expect(await consumer()).toMatchObject({ state: 'ok' });
  });
});

describe('route sync { force }', () => {
  let app: FastifyInstance;
  const config = testConfig();
  beforeAll(async () => {
    ({ app } = await buildApp({ config }));
  });
  afterAll(async () => {
    await app.close();
  });

  it('tanpa force melewati, dengan force menimpa', async () => {
    const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, ...(payload ? { payload } : {}) });
    await post('/api/prototypes/new', { id: 'rt-api', template: 'api-spec' });
    await post('/api/prototypes/new', { id: 'rt-kasir', apiSpec: 'rt-api' });
    const kasir = (await app.inject({ method: 'GET', url: '/api/prototypes/rt-kasir' })).json();
    writeFileSync(path.join(kasir.path, 'api', 'openapi.yaml'), 'openapi: 3.1.0\ninfo: { title: Lokal }\npaths: {}\n');
    const specs = (await app.inject({ method: 'GET', url: '/api/api-specs' })).json();
    expect(specs.apiSpecs[0].consumers[0]).toMatchObject({ state: 'modified', changedHere: true });
    expect((await post('/api/prototypes/rt-api/api-spec/sync')).json().results[0].action).toBe('kept');
    expect((await post('/api/prototypes/rt-kasir/api-spec/sync', { force: true })).json().results[0].action).toBe('updated');
  });
});
