import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  copyHeader,
  detachApiSpec,
  detectSpecCandidates,
  listApiSpecs,
  listLocalApiSpecs,
  parseSpecText,
  prototypeSpec,
  setLocalApiSpec,
  SPEC_JSON_PATH,
  SPEC_MARKDOWN_PATH,
  updateSpecDocs,
  summarizeSpec,
  syncApiSpec,
  useApiSpec,
} from '../src/core/apispec.js';
import { prototyperSection } from '../src/core/agentfiles.js';
import { loadManifest, parseManifest } from '../src/core/manifest.js';
import { Registry } from '../src/core/registry.js';
import { createPrototype } from '../src/core/scaffold.js';
import { buildApp } from '../src/server/app.js';
import { kindLabel } from '../src/tray/popup.js';
import type { PrototypeView } from '../src/core/views.js';
import { copyExample, testConfig, tmpDir } from './helpers.js';

const read = (...p: string[]) => readFileSync(path.join(...p), 'utf8');

async function setup() {
  const reg = new Registry(tmpDir());
  const workspace = tmpDir('prototyper-ws-');
  const spec = await createPrototype(reg, { id: 'toko-api', name: 'Toko API', template: 'api-spec', workspace });
  return { reg, workspace, spec };
}

describe('manifest apiSpec', () => {
  const base = { id: 'x-proto', name: 'X', type: 'static' };
  it('menerima source, use + dir, dan local', () => {
    expect(parseManifest({ ...base, apiSpec: { source: true, file: 'spec/api.json' } }).apiSpec?.file).toBe('spec/api.json');
    expect(parseManifest({ ...base, apiSpec: { use: 'toko-api', dir: 'kontrak' } }).apiSpec?.dir).toBe('kontrak');
    expect(parseManifest({ ...base, apiSpec: { local: 'docs/openapi.yml' } }).apiSpec?.local).toBe('docs/openapi.yml');
  });
  it('menolak kombinasi peran, field yang salah tempat, dan file bukan spec', () => {
    for (const bad of [
      {},
      { source: true, use: 'toko-api' },
      { use: 'toko-api', local: 'a.yaml' },
      { use: 'toko-api', file: 'openapi.yaml' },
      { source: true, dir: 'api' },
      { local: 'spec.txt' },
      { local: '../luar.yaml' },
      { use: 'Bukan Id' },
    ]) {
      expect(() => parseManifest({ ...base, apiSpec: bad }), JSON.stringify(bad)).toThrow();
    }
  });
});

describe('membaca spec', () => {
  it('YAML dan JSON; ringkasan operasi dan skema', () => {
    const yaml = 'openapi: 3.1.0\ninfo: { title: T, version: "1.2" }\npaths:\n  /a:\n    get: { operationId: ambil, summary: Ambil, tags: [X] }\n    post: { deprecated: true }\n    parameters: []\ncomponents: { schemas: { A: { type: object } } }\n';
    const s = summarizeSpec(parseSpecText(yaml, 'openapi.yaml'));
    expect(s).toMatchObject({ openapi: '3.1.0', title: 'T', version: '1.2', schemas: ['A'] });
    expect(s.operations).toEqual([
      { method: 'GET', path: '/a', operationId: 'ambil', summary: 'Ambil', tags: ['X'], deprecated: false },
      { method: 'POST', path: '/a', operationId: null, summary: null, tags: [], deprecated: true },
    ]);
    const json = summarizeSpec(parseSpecText('\uFEFF{"openapi":"3.0.3","info":{"title":"J"},"paths":{}}', 'api.json'));
    expect(json).toMatchObject({ title: 'J', version: null, operations: [] });
  });
  it('menolak YAML rusak, bukan objek, dan bukan OpenAPI 3', () => {
    expect(() => parseSpecText('a: [1, 2', 'x.yaml')).toThrow(expect.objectContaining({ code: 'INVALID_SPEC' }));
    expect(() => parseSpecText('- 1\n- 2\n', 'x.yaml')).toThrow(expect.objectContaining({ code: 'INVALID_SPEC' }));
    expect(() => summarizeSpec({ swagger: '2.0', info: { title: 'x' }, paths: {} })).toThrow(/OpenAPI 3/);
    expect(() => summarizeSpec({ openapi: '3.1.0', info: {}, paths: [] })).toThrow(expect.objectContaining({ details: expect.arrayContaining([expect.stringMatching(/title/), expect.stringMatching(/paths/)]) }));
  });
  it('header salinan hanya untuk YAML', () => {
    expect(copyHeader('api/openapi.yaml', 'toko-api', 'kasir')).toMatch(/^# .*toko-api.*prototyper api sync kasir.*\n$/);
    expect(copyHeader('api/openapi.json', 'toko-api', 'kasir')).toBe('');
  });
});

describe('template api-spec', () => {
  it('membuat openapi.yaml valid + halaman dokumentasi di folder API Spec', async () => {
    const reg = new Registry(tmpDir());
    const workspace = tmpDir('prototyper-ws-');
    const apiWorkspace = tmpDir('prototyper-api-');
    const r = await createPrototype(reg, { id: 'pisah-api', template: 'api-spec', workspace, apiWorkspace });
    expect(r.prototype.path).toBe(path.join(apiWorkspace, 'pisah-api'));
    expect(r.files).toEqual(expect.arrayContaining(['openapi.yaml', 'index.html', 'docs.js', 'docs.css', 'AGENTS.md']));
    expect((await loadManifest(r.prototype.path)).apiSpec).toEqual({ source: true });
    const spec = await prototypeSpec(reg, 'pisah-api');
    expect(spec).toMatchObject({ role: 'source', file: 'openapi.yaml', error: null });
    expect(spec.spec?.operations.length).toBeGreaterThanOrEqual(5);
    expect(spec.spec?.operations.every((o) => o.operationId && o.summary)).toBe(true);
    expect(read(r.prototype.path, 'docs.js')).toContain(SPEC_JSON_PATH);
    const agents = read(r.prototype.path, 'AGENTS.md');
    expect(agents).toContain('### API Spec');
    expect(agents).toContain('prototyper api sync pisah-api');
  });

  it('new --api-spec memasang spec; menolak api-spec + apiSpec dan spec yang tidak ada', async () => {
    const { reg, workspace } = await setup();
    const r = await createPrototype(reg, { id: 'kasir', apiSpec: 'toko-api', workspace });
    expect(r.apiSpec).toMatchObject({ apiSpec: 'toko-api', dir: 'api', file: 'api/openapi.yaml', action: 'created' });
    expect(r.files).toContain('api/openapi.yaml');
    expect(r.prototype.manifest?.apiSpec).toEqual({ use: 'toko-api' });
    expect(read(workspace, 'kasir', 'api', 'openapi.yaml')).toMatch(/^# .*toko-api/);
    expect(read(workspace, 'kasir', 'AGENTS.md')).toContain('Jangan mengedit file di `api/`');
    await expect(createPrototype(reg, { id: 'api-2', template: 'api-spec', apiSpec: 'toko-api', workspace })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(createPrototype(reg, { id: 'pakai', apiSpec: 'tidak-ada', workspace })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(createPrototype(reg, { id: 'pakai', apiSpec: 'kasir', workspace })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(existsSync(path.join(workspace, 'pakai'))).toBe(false);
  });

  it('bisa sekaligus memakai desain sistem', async () => {
    const { reg, workspace } = await setup();
    await createPrototype(reg, { id: 'brand-ds', template: 'design-system', workspace });
    const r = await createPrototype(reg, { id: 'dua-dua', apiSpec: 'toko-api', designSystem: 'brand-ds', workspace });
    expect(r.prototype.manifest).toMatchObject({ apiSpec: { use: 'toko-api' }, designSystem: { use: 'brand-ds' } });
    const agents = read(workspace, 'dua-dua', 'AGENTS.md');
    expect(agents).toContain('### Desain sistem');
    expect(agents).toContain('### API Spec');
  });
});

describe('use / sync / detach', () => {
  it('idempoten, dir kustom, status outdated, sync per pemakai dan per spec', async () => {
    const { reg, workspace, spec } = await setup();
    await createPrototype(reg, { id: 'satu', workspace });
    await createPrototype(reg, { id: 'dua', apiSpec: 'toko-api', workspace });
    const a = await useApiSpec(reg, 'satu', 'toko-api', { dir: 'kontrak' });
    expect(a).toMatchObject({ file: 'kontrak/openapi.yaml', action: 'created' });
    const b = await useApiSpec(reg, 'satu', 'toko-api');
    expect(b).toMatchObject({ dir: 'kontrak', action: 'unchanged' }); // dir lama dipertahankan
    expect((await loadManifest(path.join(workspace, 'satu'))).apiSpec).toEqual({ use: 'toko-api', dir: 'kontrak' });

    await expect(useApiSpec(reg, 'toko-api', 'toko-api')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(useApiSpec(reg, 'satu', 'satu')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(useApiSpec(reg, 'satu', 'tidak-ada')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(useApiSpec(reg, 'satu', 'toko-api', { dir: '../luar' })).rejects.toMatchObject({ code: 'INVALID_MANIFEST' });

    let [info] = await listApiSpecs(reg);
    expect(info).toMatchObject({ id: 'toko-api', file: 'openapi.yaml', exists: true, error: null, title: 'Toko API', version: '0.1.0' });
    expect(info?.consumers.map((c) => [c.id, c.state])).toEqual([['satu', 'ok'], ['dua', 'ok']]);

    const file = path.join(spec.prototype.path, 'openapi.yaml');
    writeFileSync(file, read(file).replace('version: 0.1.0', 'version: 0.2.0'));
    [info] = await listApiSpecs(reg);
    expect(info?.consumers.every((c) => c.state === 'outdated' && c.outdated)).toBe(true);

    const one = await syncApiSpec(reg, 'satu');
    expect(one).toMatchObject([{ id: 'satu', apiSpec: 'toko-api', file: 'kontrak/openapi.yaml', client: 'kontrak/client.js', action: 'updated', state: 'outdated', error: null, fromVersion: '0.1.0', toVersion: '0.2.0', notice: null }]);
    const all = await syncApiSpec(reg, 'toko-api');
    expect(all.map((r) => [r.id, r.action])).toEqual([['satu', 'unchanged'], ['dua', 'updated']]);
    expect(read(workspace, 'dua', 'api', 'openapi.yaml')).toContain('version: 0.2.0');
    expect((await prototypeSpec(reg, 'dua')).spec?.version).toBe('0.2.0');

    const d = await detachApiSpec(reg, 'dua');
    expect(d).toMatchObject({ id: 'dua', apiSpec: 'toko-api', dir: 'api', local: null });
    expect((await loadManifest(path.join(workspace, 'dua'))).apiSpec).toBeUndefined();
    expect(existsSync(path.join(workspace, 'dua', 'api', 'openapi.yaml'))).toBe(true);
    expect(read(workspace, 'dua', 'AGENTS.md')).not.toContain('### API Spec');
    await expect(syncApiSpec(reg, 'dua')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(detachApiSpec(reg, 'toko-api')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('salinan spec JSON tanpa header; file sumber hilang = source-missing', async () => {
    const reg = new Registry(tmpDir());
    const workspace = tmpDir('prototyper-ws-');
    const s = await createPrototype(reg, { id: 'json-api', template: 'api-spec', workspace });
    const raw = JSON.parse(read(s.prototype.path, 'prototyper.json'));
    writeFileSync(path.join(s.prototype.path, 'prototyper.json'), JSON.stringify({ ...raw, apiSpec: { source: true, file: 'spec/api.json' } }));
    mkdirSync(path.join(s.prototype.path, 'spec'));
    const json = '{"openapi":"3.1.0","info":{"title":"JSON"},"paths":{}}';
    writeFileSync(path.join(s.prototype.path, 'spec', 'api.json'), json);
    await createPrototype(reg, { id: 'pemakai', workspace });
    const r = await useApiSpec(reg, 'pemakai', 'json-api');
    expect(r.file).toBe('api/api.json');
    expect(read(workspace, 'pemakai', 'api', 'api.json')).toBe(json);
    expect((await prototypeSpec(reg, 'pemakai')).spec?.title).toBe('JSON');

    writeFileSync(path.join(s.prototype.path, 'spec', 'api.json'), '{ rusak');
    const [info] = await listApiSpecs(reg);
    expect(info?.error).toBeTruthy();
    await import('node:fs/promises').then((fs) => fs.rm(path.join(s.prototype.path, 'spec', 'api.json')));
    const [gone] = await listApiSpecs(reg);
    expect(gone).toMatchObject({ exists: false, consumers: [{ id: 'pemakai', state: 'source-missing', outdated: false }] });
    expect(await syncApiSpec(reg, 'pemakai')).toMatchObject([{ id: 'pemakai', apiSpec: 'json-api', file: 'api/api.json', client: null, action: 'source-missing', state: 'source-missing', error: null }]);
  });
});

describe('halaman docs API Spec', () => {
  it('docs lama terdeteksi dan diperbarui; openapi.yaml & index.html tidak disentuh; file hilang dilewati', async () => {
    const { reg, spec } = await setup();
    const dir = spec.prototype.path;
    expect((await listApiSpecs(reg))[0]?.docsOutdated).toBe(false);
    writeFileSync(path.join(dir, 'docs.js'), '// versi lama\n');
    writeFileSync(path.join(dir, 'index.html'), '<p>kustom</p>');
    const yaml = read(dir, 'openapi.yaml');
    expect((await listApiSpecs(reg))[0]?.docsOutdated).toBe(true);
    const r = await updateSpecDocs(reg, 'toko-api');
    expect(r.files).toEqual([{ file: 'docs.js', action: 'updated' }, { file: 'docs.css', action: 'unchanged' }]);
    expect(read(dir, 'docs.js')).toContain('data-search');
    expect(read(dir, 'index.html')).toBe('<p>kustom</p>');
    expect(read(dir, 'openapi.yaml')).toBe(yaml);
    expect((await listApiSpecs(reg))[0]?.docsOutdated).toBe(false);

    await import('node:fs/promises').then((fs) => fs.rm(path.join(dir, 'docs.css')));
    expect((await listApiSpecs(reg))[0]?.docsOutdated).toBe(false); // file hilang = halaman docs sendiri
    expect((await updateSpecDocs(reg, 'toko-api')).files[1]).toEqual({ file: 'docs.css', action: 'skipped' });
    expect((await updateSpecDocs(reg, 'toko-api', { create: true })).files[1]).toEqual({ file: 'docs.css', action: 'created' });
    await createPrototype(reg, { id: 'biasa', workspace: tmpDir('prototyper-ws-') });
    await expect(updateSpecDocs(reg, 'biasa')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('spec sendiri (local)', () => {
  it('kandidat, catat, menggantikan use, status, dan lepas', async () => {
    const { reg, workspace } = await setup();
    const r0 = await createPrototype(reg, { id: 'punya-sendiri', apiSpec: 'toko-api', workspace });
    const dir = r0.prototype.path;
    mkdirSync(path.join(dir, 'docs'));
    writeFileSync(path.join(dir, 'docs', 'openapi.yml'), 'openapi: 3.0.0\ninfo:\n  title: Sendiri\npaths:\n  /x:\n    get: {}\n');
    writeFileSync(path.join(dir, 'data.json'), '{"bukan":"spec"}');
    writeFileSync(path.join(dir, 'swagger.json'), '{\n  "swagger": "2.0"\n}');
    mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
    writeFileSync(path.join(dir, 'node_modules', 'x', 'openapi.yaml'), 'openapi: 3.0.0\n');
    expect(await detectSpecCandidates(dir, { skip: ['api'] })).toEqual(['swagger.json', 'docs/openapi.yml']);
    expect(await detectSpecCandidates(dir)).toContain('api/openapi.yaml');

    const r = await setLocalApiSpec(reg, 'punya-sendiri', 'docs\\openapi.yml');
    expect(r).toMatchObject({ file: 'docs/openapi.yml', exists: true, error: null, operations: 1, replaced: 'toko-api' });
    expect((await loadManifest(dir)).apiSpec).toEqual({ local: 'docs/openapi.yml' });
    expect(read(dir, 'AGENTS.md')).toContain('`docs/openapi.yml`');
    expect(await listLocalApiSpecs(reg)).toMatchObject([{ id: 'punya-sendiri', operations: 1 }]);
    const [info] = await listApiSpecs(reg);
    expect(info?.consumers).toEqual([]);
    expect(await prototypeSpec(reg, 'punya-sendiri')).toMatchObject({ role: 'local', spec: { title: 'Sendiri' } });

    await expect(syncApiSpec(reg, 'punya-sendiri')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(setLocalApiSpec(reg, 'toko-api', 'x.yaml')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(setLocalApiSpec(reg, 'punya-sendiri', '  ')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(setLocalApiSpec(reg, 'punya-sendiri', 'catatan.txt')).rejects.toMatchObject({ code: 'INVALID_MANIFEST' });

    const d = await detachApiSpec(reg, 'punya-sendiri');
    expect(d).toMatchObject({ apiSpec: null, dir: null, local: 'docs/openapi.yml' });
    expect(existsSync(path.join(dir, 'docs', 'openapi.yml'))).toBe(true);
    await expect(prototypeSpec(reg, 'punya-sendiri')).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('petunjuk agent & label', () => {
  const m = (apiSpec: unknown) => parseManifest({ id: 'kasir', name: 'Kasir', type: 'static', apiSpec });
  it('bagian API Spec per peran, dalam bahasa yang diminta', () => {
    expect(prototyperSection(m({ source: true }), '/h', 'id')).toContain('Prototype ini adalah **API Spec**');
    expect(prototyperSection(m({ use: 'toko-api', dir: 'kontrak' }), '/h', 'en')).toContain('copy of its spec file (OpenAPI) is in `kontrak/`');
    expect(prototyperSection(m({ local: 'docs/openapi.yaml' }), '/h', 'id')).toContain('spec API sendiri (OpenAPI) di `docs/openapi.yaml`');
    expect(prototyperSection(parseManifest({ id: 'kasir', name: 'Kasir', type: 'static' }), '/h', 'id')).not.toContain('API Spec');
  });
  it('tray memberi label API Spec', () => {
    const v = (manifest: unknown) => ({ manifest }) as unknown as PrototypeView;
    expect(kindLabel(v({ apiSpec: { source: true } })).text).toBe('API Spec');
    expect(kindLabel(v({ apiSpec: { use: 'x-y' } })).text).not.toBe('API Spec');
  });
});

describe('contoh examples/sembako-api', () => {
  it('spec valid, semua operasi lengkap, dan bisa dipasang ke hello-static', async () => {
    const reg = new Registry(tmpDir());
    const s = await reg.add(copyExample('sembako-api'));
    expect(s.manifest?.apiSpec).toEqual({ source: true });
    const spec = await prototypeSpec(reg, 'sembako-api');
    expect(spec.error).toBeNull();
    expect(spec.spec?.operations.every((o) => o.operationId && o.summary)).toBe(true);
    const hello = await reg.add(copyExample('hello-static'));
    const r = await useApiSpec(reg, 'hello-static', 'sembako-api');
    expect(r.action).toBe('created');
    expect(read(hello.path, 'api', 'openapi.yaml')).toContain('daftarProduk');
  });
});

describe('API HTTP API Spec', () => {
  let app: FastifyInstance;
  const config = testConfig();

  beforeAll(async () => {
    ({ app } = await buildApp({ config }));
  });
  afterAll(async () => {
    await app.close();
  });

  it('new dengan apiSpec, list, show, sync, use, local, dan detach', async () => {
    const mk = await app.inject({ method: 'POST', url: '/api/prototypes/new', payload: { id: 'http-api', template: 'api-spec' } });
    expect(mk.statusCode).toBe(201);
    expect(mk.json().path).toBe(path.join(config.apiWorkspace, 'http-api'));
    const p = await app.inject({ method: 'POST', url: '/api/prototypes/new', payload: { id: 'http-pakai', apiSpec: 'http-api' } });
    expect(p.statusCode).toBe(201);
    expect(p.json()).toMatchObject({ apiSpec: { apiSpec: 'http-api', file: 'api/openapi.yaml' }, manifest: { apiSpec: { use: 'http-api' } } });

    const list = (await app.inject({ method: 'GET', url: '/api/api-specs' })).json();
    expect(list).toMatchObject({ apiSpecs: [{ id: 'http-api', consumers: [{ id: 'http-pakai', outdated: false }] }], locals: [] });

    const show = (await app.inject({ method: 'GET', url: '/api/prototypes/http-pakai/api-spec' })).json();
    expect(show).toMatchObject({ role: 'use', apiSpec: 'http-api', file: 'api/openapi.yaml' });
    expect(show.spec.operations.length).toBeGreaterThan(0);

    const sync = await app.inject({ method: 'POST', url: '/api/prototypes/http-api/api-spec/sync' });
    expect(sync.json().results).toMatchObject([{ id: 'http-pakai', apiSpec: 'http-api', file: 'api/openapi.yaml', client: 'api/client.js', action: 'unchanged', state: 'ok', error: null }]);

    await app.inject({ method: 'POST', url: '/api/prototypes/new', payload: { id: 'http-lain' } });
    const use = await app.inject({ method: 'PUT', url: '/api/prototypes/http-lain/api-spec', payload: { id: 'http-api', dir: 'kontrak' } });
    expect(use.statusCode).toBe(200);
    expect(use.json()).toMatchObject({ file: 'kontrak/openapi.yaml', prototype: { manifest: { apiSpec: { use: 'http-api', dir: 'kontrak' } } } });
    expect((await app.inject({ method: 'PUT', url: '/api/prototypes/http-lain/api-spec', payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/prototypes/http-lain/api-spec', payload: { local: ['a.yaml'] } })).statusCode).toBe(400);

    // Perangkat LAN tidak boleh mengubah API Spec (hanya loopback).
    const lan = await app.inject({ method: 'PUT', url: '/api/prototypes/http-lain/api-spec', remoteAddress: '192.168.1.5', payload: { id: 'http-api' } });
    expect(lan.statusCode).toBe(403);

    const cands = (await app.inject({ method: 'GET', url: '/api/prototypes/http-lain/api-spec/candidates' })).json();
    expect(cands).toEqual({ id: 'http-lain', candidates: [] }); // folder salinan dilewati

    const del = await app.inject({ method: 'DELETE', url: '/api/prototypes/http-lain/api-spec' });
    expect(del.json()).toMatchObject({ apiSpec: 'http-api', prototype: { manifest: {} } });
    expect(del.json().prototype.manifest.apiSpec).toBeUndefined();

    const loc = await app.inject({ method: 'PUT', url: '/api/prototypes/http-lain/api-spec', payload: { local: 'kontrak/openapi.yaml' } });
    expect(loc.json()).toMatchObject({ file: 'kontrak/openapi.yaml', exists: true, prototype: { manifest: { apiSpec: { local: 'kontrak/openapi.yaml' } } } });
    expect((await app.inject({ method: 'GET', url: '/api/api-specs' })).json().locals).toMatchObject([{ id: 'http-lain' }]);
    expect((await app.inject({ method: 'GET', url: '/api/health' })).json().apiWorkspace).toBe(config.apiWorkspace);
  });

  it(`server static menyajikan spec sebagai JSON di ${SPEC_JSON_PATH}`, async () => {
    await app.inject({ method: 'POST', url: '/api/prototypes/new', payload: { id: 'jalan-api', template: 'api-spec' } });
    const started = await app.inject({ method: 'POST', url: '/api/prototypes/jalan-api/start' });
    expect(started.statusCode).toBe(200);
    const url = started.json().url as string;
    try {
      const res = await fetch(new URL(SPEC_JSON_PATH, url));
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const doc = (await res.json()) as { openapi: string; paths: Record<string, unknown> };
      expect(doc.openapi).toBe('3.1.0');
      expect(Object.keys(doc.paths)).toContain('/produk');
      const mdRes = await fetch(new URL(SPEC_MARKDOWN_PATH, url));
      expect(mdRes.status).toBe(200);
      expect(await mdRes.text()).toContain('export function renderMarkdown');
      expect((await app.inject({ method: 'POST', url: '/api/prototypes/jalan-api/api-spec/docs' })).json()).toMatchObject({
        id: 'jalan-api', files: [{ file: 'docs.js', action: 'unchanged' }, { file: 'docs.css', action: 'unchanged' }],
      });

      const file = path.join(config.apiWorkspace, 'jalan-api', 'openapi.yaml');
      for (const text of ['openapi: 2.0\n', 'a: [1, 2']) {
        writeFileSync(file, text); // bukan OpenAPI 3 / YAML rusak: pesan error untuk halaman dokumentasi
        const bad = await fetch(new URL(SPEC_JSON_PATH, url));
        expect(bad.status).toBe(422);
        expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('INVALID_SPEC');
      }
      await import('node:fs/promises').then((fs) => fs.rm(file));
      expect((await fetch(new URL(SPEC_JSON_PATH, url))).status).toBe(404);
    } finally {
      await app.inject({ method: 'POST', url: '/api/prototypes/jalan-api/stop' });
    }
  });
});
