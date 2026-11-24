import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prototyperSection } from '../src/core/agentfiles.js';
import { generateClient, toIdentifier } from '../src/core/apiclient.js';
import {
  buildMockResponse,
  matchRoute,
  MOCK_INFO_PATH,
  MockLog,
  parsePrefs,
  sampleFromSchema,
  similarEndpoints,
  type MockEntry,
} from '../src/core/apimock.js';
import { apiSpecTemplateFiles } from '../src/core/apispectemplate.js';
import { listApiSpecs, mockConfig, parseSpecText, syncApiSpec, useApiSpec } from '../src/core/apispec.js';
import { parseManifest } from '../src/core/manifest.js';
import { listOperations, type Obj } from '../src/core/openapi.js';
import { Registry } from '../src/core/registry.js';
import { createPrototype } from '../src/core/scaffold.js';
import { buildApp } from '../src/server/app.js';
import { EXAMPLES, testConfig, tmpDir } from './helpers.js';

const read = (...p: string[]) => readFileSync(path.join(...p), 'utf8');
const sembako = (): Obj => parseSpecText(read(EXAMPLES, 'sembako-api', 'openapi.yaml'), 'openapi.yaml');
const op = (doc: Obj, method: string, p: string) => {
  const o = listOperations(doc).find((x) => x.method === method && x.path === p);
  if (!o) throw new Error(`${method} ${p} tidak ada`);
  return o;
};

describe('manifest apiSpec.mock', () => {
  const base = { id: 'x-proto', name: 'X', type: 'static', apiSpec: { use: 'toko-api' } };
  it('default aktif di /__api; false mematikan; basePath & delayMs', () => {
    expect(mockConfig(parseManifest(base))).toEqual({ basePath: '/__api', delayMs: 0 });
    expect(mockConfig(parseManifest({ ...base, apiSpec: { use: 'toko-api', mock: false } }))).toBeNull();
    const m = parseManifest({ ...base, apiSpec: { use: 'toko-api', mock: { basePath: '/api/v1/', delayMs: 300 } } });
    expect(mockConfig(m)).toEqual({ basePath: '/api/v1', delayMs: 300 });
    expect(mockConfig(parseManifest({ id: 'x-proto', name: 'X', type: 'static' }))).toBeNull();
  });
  it('menolak basePath yang tidak aman', () => {
    for (const basePath of ['', '/', 'api', '/a/../b', '/__prototyper', '/__prototyper/x', '/a b', '/a?x']) {
      expect(() => parseManifest({ ...base, apiSpec: { use: 'toko-api', mock: { basePath } } }), basePath).toThrow();
    }
    expect(() => parseManifest({ ...base, apiSpec: { use: 'toko-api', mock: { delayMs: -1 } } })).toThrow();
    expect(() => parseManifest({ ...base, apiSpec: { use: 'toko-api', mock: { lain: 1 } } })).toThrow();
  });
});

describe('petunjuk agent', () => {
  const base = { id: 'x-proto', name: 'X' };
  it('pemakai static: client.js + mock; command & mock: false tanpa baris mock', () => {
    const use = prototyperSection(parseManifest({ ...base, type: 'static', apiSpec: { use: 'toko-api', mock: { basePath: '/v1' } } }), '', 'id');
    expect(use).toContain('`api/client.js`');
    expect(use).toContain('**mock API** `/v1/…`');
    expect(use).toContain('prototyper api mock x-proto');
    const off = prototyperSection(parseManifest({ ...base, type: 'static', apiSpec: { use: 'toko-api', mock: false } }), '', 'en');
    expect(off).toContain('`api/client.js`');
    expect(off).not.toContain('mock API');
    const cmd = prototyperSection(parseManifest({ ...base, type: 'command', command: { run: 'npm run dev' }, apiSpec: { use: 'toko-api' } }), '', 'id');
    expect(cmd).not.toContain('mock API');
    const src = prototyperSection(parseManifest({ ...base, type: 'static', apiSpec: { source: true } }), '', 'id');
    expect(src).toContain('**mock API** di `/__api/…`');
  });
});

describe('mock: pencocokan & respons', () => {
  it('path literal lebih diutamakan daripada parameter; slash di akhir diterima', () => {
    const doc = {
      openapi: '3.1.0',
      info: { title: 'X' },
      paths: { '/produk/{id}': { get: {} }, '/produk/baru': { get: {} }, '/produk': { get: {}, post: {} } },
    };
    expect(matchRoute(doc, '/produk/baru')?.path).toBe('/produk/baru');
    expect(matchRoute(doc, '/produk/p-1')?.path).toBe('/produk/{id}');
    expect(matchRoute(doc, '/produk/')?.path).toBe('/produk');
    expect(matchRoute(doc, '/produk/a/b')).toBeNull();
    expect([...(matchRoute(doc, '/produk')?.ops.keys() ?? [])]).toEqual(['GET', 'POST']);
  });

  it('Prefer dan query __*', () => {
    const q = new URLSearchParams();
    expect(parsePrefs('code=404, example="kosong"; delay=50', q)).toEqual({ code: 404, example: 'kosong', delay: 50 });
    expect(parsePrefs('return=minimal', new URLSearchParams('__code=500&__example=a'))).toEqual({ code: 500, example: 'a', delay: null });
    expect(parsePrefs('code=abc, delay=-1', q)).toEqual({ code: null, example: null, delay: null });
  });

  it('memakai example, examples bernama, status lain, dan $ref respons', () => {
    const doc = sembako();
    const list = buildMockResponse(doc, op(doc, 'GET', '/produk'), { code: null, example: null, delay: null });
    expect(list).toMatchObject({ status: 200, contentType: 'application/json; charset=utf-8', example: 'example', warning: null });
    expect(JSON.parse(list.body)).toHaveLength(3);

    const nf = buildMockResponse(doc, op(doc, 'GET', '/produk/{id}'), { code: 404, example: null, delay: null });
    expect(nf.status).toBe(404);
    expect(JSON.parse(nf.body)).toEqual({ pesan: 'Produk tidak ditemukan' });

    const undocumented = buildMockResponse(doc, op(doc, 'GET', '/produk'), { code: 500, example: null, delay: null });
    expect(undocumented).toMatchObject({ status: 500, body: '', contentType: null });
    expect(undocumented.warning).toBeTruthy();

    const named: Obj = {
      openapi: '3.1.0',
      info: { title: 'X' },
      paths: {
        '/a': {
          get: {
            responses: {
              '200': { content: { 'application/json': { examples: { isi: { value: [1] }, kosong: { $ref: '#/components/examples/Kosong' } } } } },
              '204': { description: 'kosong' },
            },
          },
        },
      },
      components: { examples: { Kosong: { value: [] } } },
    };
    const a = op(named, 'GET', '/a');
    expect(buildMockResponse(named, a, { code: null, example: null, delay: null })).toMatchObject({ body: '[1]', example: 'isi' });
    expect(buildMockResponse(named, a, { code: null, example: 'kosong', delay: null })).toMatchObject({ body: '[]', example: 'kosong' });
    const missing = buildMockResponse(named, a, { code: null, example: 'tidak-ada', delay: null });
    expect(missing).toMatchObject({ body: '[1]', example: 'isi' });
    expect(missing.warning).toBeTruthy();
    expect(buildMockResponse(named, a, { code: 204, example: null, delay: null })).toMatchObject({ status: 204, body: '' });
  });

  it('tanpa contoh: isi dibuat dari schema (allOf, enum, format, $ref)', () => {
    const doc = sembako();
    expect(sampleFromSchema(doc, { $ref: '#/components/schemas/Produk' })).toEqual({
      id: 'string',
      nama: 'string',
      kategori: 'beras',
      harga: 0,
      stok: 0,
      satuan: 'kg',
    });
    expect(sampleFromSchema(doc, { type: 'array', items: { type: 'string', format: 'date' } })).toEqual(['2026-01-01']);
    expect(sampleFromSchema(doc, { type: ['null', 'integer'], minimum: 5 })).toBe(5);
  });

  it('endpoint mirip untuk pesan 404', () => {
    const doc = sembako();
    expect(similarEndpoints(doc, 'GET', '/produks')[0]).toBe('GET /produk');
    expect(similarEndpoints(doc, 'GET', '/produk/p-1/stok')).toContain('GET /produk/{id}');
    expect(similarEndpoints(doc, 'POST', '/transaksi/x')[0]).toBe('POST /transaksi');
    expect(similarEndpoints(doc, 'GET', '/zzzzzzzzzzzzzzzzzzzz')).toEqual([]);
    expect(similarEndpoints(doc, 'GET', '/produk', 2)).toHaveLength(2);
  });

  it('halaman docs: tombol Coba memakai mock (info dari server, form dibuat saat dibuka)', () => {
    const js = apiSpecTemplateFiles('x')['docs.js'] ?? '';
    expect(js).toContain(MOCK_INFO_PATH);
    expect(js).toContain('function tryForm(o)');
    expect(js).toContain('async function sendTry(f)');
    expect(js).toContain(String.raw`path.matchAll(/\{([^}]+)\}/g)`); // escape di template literal benar
    expect(apiSpecTemplateFiles('x')['docs.css']).toContain('.try-form');
    // contoh di repo sama dengan template
    expect(read(EXAMPLES, 'sembako-api', 'docs.js')).toBe(js);
  });

  it('MockLog menyimpan maks. N entri dan memancarkan event', () => {
    const log = new MockLog(2);
    const seen: MockEntry[] = [];
    log.on('entry', (e: MockEntry) => seen.push(e));
    const e = (url: string): MockEntry => ({ ts: '', method: 'GET', url, status: 200, match: 'ok', route: null, operationId: null, example: null, warning: null, ms: 0 });
    for (const u of ['/a', '/b', '/c']) log.push(e(u));
    expect(log.tail().map((x) => x.url)).toEqual(['/b', '/c']);
    expect(seen).toHaveLength(3);
    log.clear();
    expect(log.tail()).toEqual([]);
  });
});

describe('client.js', () => {
  it('nama fungsi dari operationId, parameter path/body/query, typedef', () => {
    const code = generateClient(sembako(), { spec: 'sembako-api', consumer: 'kasir', basePath: '/__api', file: 'api/client.js', locale: 'id' });
    expect(code).toContain('prototyper api sync kasir');
    expect(code).toContain('let baseUrl = "/__api";');
    expect(code).toContain('export function daftarProduk(query, options)');
    expect(code).toContain('export function tambahProduk(body, options)');
    expect(code).toContain('export function detailProduk(id, options)');
    expect(code).toContain('`/produk/${encodeURIComponent(id)}`');
    expect(code).toContain('@typedef {object} ProdukBaru');
    expect(code).toContain('@property {Kategori} kategori');
    expect(code).toContain("@typedef {\"beras\" | \"minyak\" | \"gula\" | \"telur\" | \"lainnya\"} Kategori");
    expect(code).toContain('@returns {Promise<Array<Produk>>}');
    expect(code).toContain('@param {{ q?: string, kategori?: Kategori }} [query]');
    // deterministik
    expect(generateClient(sembako(), { spec: 'sembako-api', consumer: 'kasir', basePath: '/__api', file: 'api/client.js', locale: 'id' })).toBe(code);
  });

  it('nama tanpa operationId & identifier aman', () => {
    expect(toIdentifier('get /produk/ id ')).toBe('getProdukId');
    expect(toIdentifier('list-items')).toBe('listItems');
    expect(toIdentifier('1abc')).toBe('_1abc');
    expect(toIdentifier('order.item', { pascal: true })).toBe('OrderItem');
    const code = generateClient(
      { openapi: '3.1.0', info: { title: 'X' }, paths: { '/a/{a-b}': { get: {}, delete: { operationId: 'delete' } } } },
      { spec: 's', consumer: 'c', basePath: '/__api', file: 'api/client.js' },
    );
    expect(code).toContain('export function getAAB(aB, options)');
    expect(code).toContain('export function delete_(aB, options)');
  });

  it('modul hasil generate bisa diimpor dan memanggil fetch dengan Prefer', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'client.mjs');
    writeFileSync(file, generateClient(sembako(), { spec: 's', consumer: 'c', basePath: '/__api', file: 'api/client.js' }));
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const notFound = url.includes('p-9');
      return new Response(JSON.stringify(notFound ? { pesan: 'x' } : [{ id: 'p-1' }]), {
        status: notFound ? 404 : 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const c = (await import(pathToFileURL(file).href)) as Record<string, (...a: unknown[]) => Promise<unknown>> & {
        setBaseUrl: (u: string) => void;
      };
      expect(await c.daftarProduk!({ kategori: 'beras', q: undefined })).toEqual([{ id: 'p-1' }]);
      expect(calls[0]?.url).toBe('/__api/produk?kategori=beras');
      await c.tambahProduk!({ nama: 'x' }, { example: 'kosong', code: 201 });
      expect(calls[1]?.init).toMatchObject({ method: 'POST', body: '{"nama":"x"}' });
      expect((calls[1]?.init.headers as Record<string, string>).Prefer).toBe('code=201, example=kosong');
      c.setBaseUrl('https://api.contoh.id/v1/');
      await expect(c.detailProduk!('p-9')).rejects.toMatchObject({ name: 'ApiError', status: 404, body: { pesan: 'x' } });
      expect(calls[2]?.url).toBe('https://api.contoh.id/v1/produk/p-9');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('api use membuat client.js; client diubah tangan = modified; basePath berubah = outdated', async () => {
    const reg = new Registry(tmpDir());
    const workspace = tmpDir('prototyper-ws-');
    await createPrototype(reg, { id: 'toko-api', template: 'api-spec', workspace });
    await createPrototype(reg, { id: 'kasir', workspace });
    const r = await useApiSpec(reg, 'kasir', 'toko-api');
    expect(r).toMatchObject({ file: 'api/openapi.yaml', client: 'api/client.js', action: 'created' });
    const clientFile = path.join(workspace, 'kasir', 'api', 'client.js');
    expect(read(clientFile)).toContain('export function daftarProduk');

    writeFileSync(clientFile, '// diubah');
    expect((await listApiSpecs(reg))[0]?.consumers[0]).toMatchObject({ state: 'modified', changedHere: true, client: 'api/client.js' });
    expect((await syncApiSpec(reg, 'kasir'))[0]).toMatchObject({ action: 'kept' });
    expect((await syncApiSpec(reg, 'kasir', { force: true }))[0]).toMatchObject({ action: 'updated' });
    expect(read(clientFile)).toContain('export function daftarProduk');
    expect(read(workspace, 'kasir', 'api', 'openapi.yaml')).toContain('openapi:'); // spec tidak ditulis ulang

    const mf = path.join(workspace, 'kasir', 'prototyper.json');
    const raw = JSON.parse(read(mf));
    writeFileSync(mf, JSON.stringify({ ...raw, apiSpec: { use: 'toko-api', mock: { basePath: '/api' } } }));
    expect((await listApiSpecs(reg))[0]?.consumers[0]?.state).toBe('outdated');
    await syncApiSpec(reg, 'kasir');
    expect(read(clientFile)).toContain('let baseUrl = "/api";');
  });
});

describe('mock server di prototype static', () => {
  let app: FastifyInstance;
  const config = testConfig();
  const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, ...(payload ? { payload } : {}) });

  beforeAll(async () => {
    ({ app } = await buildApp({ config }));
  });
  afterAll(async () => {
    await app.close();
  });

  it('pemakai: /__api dari contoh spec, Prefer/query, 404/405, log request, client.js', async () => {
    await post('/api/prototypes/new', { id: 'mock-api', template: 'api-spec' });
    await post('/api/prototypes/new', { id: 'mock-kasir', apiSpec: 'mock-api' });
    const v = (await post('/api/prototypes/mock-kasir/start')).json();
    expect(v.status).toBe('running');
    const base = `${v.url}/__api`;
    try {
      const list = await fetch(`${base}/produk?kategori=beras`);
      expect(list.status).toBe(200);
      expect(list.headers.get('cache-control')).toBe('no-store');
      expect(list.headers.get('x-prototyper-operation')).toBe('daftarProduk');
      expect(((await list.json()) as unknown[]).length).toBeGreaterThan(0);

      const created = await fetch(`${base}/produk`, { method: 'POST', body: '{ rusak', headers: { 'content-type': 'application/json' } });
      expect(created.status).toBe(201); // body tidak divalidasi

      const nf = await fetch(`${base}/produk/p-9`, { headers: { Prefer: 'code=404' } });
      expect(nf.status).toBe(404);
      expect(await nf.json()).toHaveProperty('pesan');
      expect((await fetch(`${base}/produk/p-9?__code=404`)).status).toBe(404);

      const none = await fetch(`${base}/tidak-ada`);
      expect(none.status).toBe(404);
      expect(((await none.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
      // Pesan 404 menyebut id prototype dan endpoint yang mirip.
      const typo = (await (await fetch(`${base}/prodk/p-1`)).json()) as { error: { message: string; details?: string[] } };
      expect(typo.error.message).toContain('prototyper api show mock-kasir');
      expect(typo.error.details?.[0]).toBe('GET /produk/{id}');

      const info = await fetch(`${v.url}${MOCK_INFO_PATH}`);
      expect(await info.json()).toEqual({ basePath: '/__api', delayMs: 0 });
      const wrong = await fetch(`${base}/produk/p-1`, { method: 'DELETE' });
      expect(wrong.status).toBe(405);
      expect(wrong.headers.get('allow')).toBe('GET');

      const client = await fetch(`${v.url}/api/client.js`);
      expect(client.status).toBe(200);
      expect(await client.text()).toContain('export function daftarProduk');

      const mock = (await app.inject({ method: 'GET', url: '/api/prototypes/mock-kasir/mock' })).json();
      expect(mock).toMatchObject({ enabled: true, basePath: '/__api', delayMs: 0, url: base });
      expect(mock.requests.map((e: MockEntry) => [e.method, e.url, e.status, e.match])).toEqual([
        ['GET', '/produk?kategori=beras', 200, 'ok'],
        ['POST', '/produk', 201, 'ok'],
        ['GET', '/produk/p-9', 404, 'ok'],
        ['GET', '/produk/p-9', 404, 'ok'],
        ['GET', '/tidak-ada', 404, 'no-route'],
        ['GET', '/prodk/p-1', 404, 'no-route'],
        ['DELETE', '/produk/p-1', 405, 'no-method'],
      ]);
      expect(mock.requests[0]).toMatchObject({ route: '/produk', operationId: 'daftarProduk', example: 'example' });

      // Hanya loopback yang boleh mengosongkan log.
      const lan = await app.inject({ method: 'DELETE', url: '/api/prototypes/mock-kasir/mock/requests', remoteAddress: '192.168.1.5' });
      expect(lan.statusCode).toBe(403);
      expect((await app.inject({ method: 'DELETE', url: '/api/prototypes/mock-kasir/mock/requests' })).json()).toEqual({ id: 'mock-kasir', cleared: true });
      expect((await app.inject({ method: 'GET', url: '/api/prototypes/mock-kasir/mock' })).json().requests).toEqual([]);
    } finally {
      await post('/api/prototypes/mock-kasir/stop');
    }
  });

  it('API Spec sendiri melayani mock; mock: false dan basePath + delay kustom', async () => {
    const v = (await post('/api/prototypes/mock-api/start')).json();
    try {
      expect((await fetch(`${v.url}/__api/transaksi`)).status).toBe(200);
    } finally {
      await post('/api/prototypes/mock-api/stop');
    }

    const mf = path.join(config.apiWorkspace, 'mock-api', 'prototyper.json');
    const raw = JSON.parse(read(mf));
    writeFileSync(mf, JSON.stringify({ ...raw, apiSpec: { source: true, mock: { basePath: '/v1', delayMs: 120 } } }));
    const w = (await post('/api/prototypes/mock-api/start')).json();
    try {
      const t0 = Date.now();
      expect((await fetch(`${w.url}/v1/produk`)).status).toBe(200);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(100);
      expect((await fetch(`${w.url}/__api/produk`)).status).toBe(404);
    } finally {
      await post('/api/prototypes/mock-api/stop');
    }

    writeFileSync(mf, JSON.stringify({ ...raw, apiSpec: { source: true, mock: false } }));
    const x = (await post('/api/prototypes/mock-api/start')).json();
    try {
      expect((await fetch(`${x.url}/__api/produk`)).status).toBe(404);
      expect((await fetch(`${x.url}${MOCK_INFO_PATH}`)).status).toBe(404); // halaman docs: tanpa tombol Coba
      expect((await app.inject({ method: 'GET', url: '/api/prototypes/mock-api/mock' })).json()).toMatchObject({ enabled: false, reason: 'disabled', url: null });
    } finally {
      await post('/api/prototypes/mock-api/stop');
    }
  });
});
