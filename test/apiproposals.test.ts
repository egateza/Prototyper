import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prototyperSection } from '../src/core/agentfiles.js';
import { clearGaps, detectUnknown, gapLabel, GAPS_FILE, listGaps, normalizeGapPath, recordGap, setGapStatus } from '../src/core/apigaps.js';
import { listProposals, notifyProposalResolved, parseEndpoint, proposeApiChange, specContext } from '../src/core/apiproposals.js';
import { listApiSpecs, parseSpecText, setLocalApiSpec } from '../src/core/apispec.js';
import { AGENT_SOURCE, getComment, listComments, LOCAL_USER_SOURCE, readDecisions, reopenComment, resolveComment } from '../src/core/comments.js';
import { parseManifest } from '../src/core/manifest.js';
import { listOperations, type Obj } from '../src/core/openapi.js';
import { Registry } from '../src/core/registry.js';
import { createPrototype } from '../src/core/scaffold.js';
import { buildApp } from '../src/server/app.js';
import { EXAMPLES, testConfig, tmpDir } from './helpers.js';

const sembako = (): Obj => parseSpecText(readFileSync(path.join(EXAMPLES, 'sembako-api', 'openapi.yaml'), 'utf8'), 'openapi.yaml');
const op = (doc: Obj, method: string, p: string) => {
  const o = listOperations(doc).find((x) => x.method === method && x.path === p);
  if (!o) throw new Error(`${method} ${p} tidak ada`);
  return o;
};

async function setup() {
  const reg = new Registry(tmpDir());
  const workspace = tmpDir('prototyper-ws-');
  const spec = (await createPrototype(reg, { id: 'toko-api', template: 'api-spec', workspace })).prototype;
  const kasir = (await createPrototype(reg, { id: 'kasir', apiSpec: 'toko-api', workspace })).prototype;
  return { reg, workspace, spec, kasir };
}

describe('celah: deteksi & pencatatan', () => {
  it('segmen mirip id dinormalkan jadi {id}', () => {
    expect(normalizeGapPath('/produk/12/stok')).toBe('/produk/{id}/stok');
    expect(normalizeGapPath('/produk/p-1')).toBe('/produk/{id}');
    expect(normalizeGapPath('/trx/00000000-0000-4000-8000-000000000000')).toBe('/trx/{id}');
    expect(normalizeGapPath('/v1/gudang/')).toBe('/v1/gudang');
    expect(normalizeGapPath('/laporan/harian')).toBe('/laporan/harian');
  });

  it('parameter query & field body yang tidak ada di spec', () => {
    const doc = sembako();
    const q = new URLSearchParams('q=beras&urut=harga&_=123');
    expect(detectUnknown(doc, op(doc, 'GET', '/produk'), { query: q, contentType: undefined, body: undefined })).toEqual({ params: ['urut'], fields: [] });
    const body = Buffer.from(JSON.stringify({ nama: 'Telur', harga: 1, diskon: 5, gudang: 'A' }));
    const post = op(doc, 'POST', '/produk');
    expect(detectUnknown(doc, post, { query: new URLSearchParams(), contentType: 'application/json', body }).fields).toEqual(['diskon', 'gudang']);
    // JSON rusak / bukan JSON: tidak diperiksa.
    expect(detectUnknown(doc, post, { query: new URLSearchParams(), contentType: 'application/json', body: Buffer.from('{ rusak') }).fields).toEqual([]);
    expect(detectUnknown(doc, post, { query: new URLSearchParams(), contentType: 'text/plain', body: Buffer.from('{"x":1}') }).fields).toEqual([]);
    // Schema terbuka (additionalProperties) menerima field apa pun.
    const open = { openapi: '3.1.0', info: { title: 'X' }, paths: { '/a': { post: { requestBody: { content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } } } } } };
    expect(detectUnknown(open, op(open, 'POST', '/a'), { query: new URLSearchParams(), contentType: 'application/json', body: Buffer.from('{"x":1}') }).fields).toEqual([]);
  });

  it('kejadian yang sama digabung; diabaikan tetap diabaikan; label', async () => {
    const dir = tmpDir();
    await recordGap(dir, { kind: 'no-route', method: 'get', path: '/produk/1/stok', sample: '/produk/1/stok' });
    const g = await recordGap(dir, { kind: 'no-route', method: 'GET', path: '/produk/2/stok', sample: '/produk/2/stok?x=1' });
    expect(g).toMatchObject({ id: 'g1', path: '/produk/{id}/stok', count: 2, sample: '/produk/2/stok?x=1', status: 'open' });
    await recordGap(dir, { kind: 'unknown-field', method: 'POST', path: '/produk', names: ['diskon'], sample: '/produk' });
    const f = await recordGap(dir, { kind: 'unknown-field', method: 'POST', path: '/produk', names: ['diskon', 'gudang'], sample: '/produk' });
    expect(f.names).toEqual(['diskon', 'gudang']);
    expect(gapLabel(f)).toBe('POST /produk {diskon, gudang}');
    await setGapStatus(dir, 'g1', 'x', 'ignored');
    await recordGap(dir, { kind: 'no-route', method: 'GET', path: '/produk/3/stok', sample: '/produk/3/stok' });
    expect((await listGaps(dir, { status: 'all' })).find((x) => x.id === 'g1')).toMatchObject({ status: 'ignored', count: 3 });
    expect((await listGaps(dir)).map((x) => x.id)).toEqual(['g2']); // default: open + proposed
    await expect(setGapStatus(dir, 'g9', 'kasir', 'open')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await clearGaps(dir)).toBe(2);
    expect(await listGaps(dir, { status: 'all' })).toEqual([]);
  });
});

describe('usulan ke API Spec', () => {
  it('endpoint diparse; selain itu ditolak', () => {
    expect(parseEndpoint('get /produk/{id}/stok')).toEqual({ method: 'GET', path: '/produk/{id}/stok' });
    expect(parseEndpoint('/laporan')).toEqual({ path: '/laporan' });
    expect(parseEndpoint('')).toBeNull();
    for (const bad of ['produk', 'AMBIL /x', 'GET produk']) expect(() => parseEndpoint(bad), bad).toThrow();
  });

  it('pemakai mengajukan → komentar di API Spec giliran agent; celah ditandai; daftar dari kedua sisi', async () => {
    const { reg, spec, kasir } = await setup();
    await recordGap(kasir.path, { kind: 'no-route', method: 'GET', path: '/produk/p-1/stok', sample: '/produk/p-1/stok' });

    const a = await proposeApiChange(reg, 'kasir', { text: 'Halaman kasir perlu stok per gudang', gap: 'g1' }, AGENT_SOURCE);
    expect(a.apiSpec).toBe('toko-api');
    expect(a.comment).toMatchObject({
      id: 'c1',
      author: 'agent · kasir',
      role: 'user',
      waitingFor: 'agent',
      proposal: { from: 'kasir', method: 'GET', path: '/produk/{id}/stok', gap: 'g1' },
    });
    expect(a.comment.text).toContain('Halaman kasir perlu stok per gudang');
    expect(a.comment.text).toContain('GET /produk/{id}/stok');
    expect(a.gap).toMatchObject({ status: 'proposed', proposal: { spec: 'toko-api', comment: 'c1' } });

    // Operasi yang sudah ada: anchor ke elemen docs-nya, path template dari spec.
    const b = await proposeApiChange(reg, 'kasir', { text: 'Tambah field diskon', endpoint: 'POST /produk' }, LOCAL_USER_SOURCE);
    expect(b.comment.proposal).toEqual({ from: 'kasir', method: 'POST', path: '/produk', operationId: 'tambahProduk' });
    expect(b.comment.anchor).toMatchObject({ selector: '#op-tambahProduk' });
    expect(b.comment.author).toBe(LOCAL_USER_SOURCE.author);
    const c = await proposeApiChange(reg, 'kasir', { text: 'Filter kategori jamak', operationId: 'daftarProduk' }, AGENT_SOURCE);
    expect(c.comment.proposal).toMatchObject({ method: 'GET', path: '/produk', operationId: 'daftarProduk' });

    await expect(proposeApiChange(reg, 'kasir', { text: 'x', operationId: 'tidakAda' }, AGENT_SOURCE)).rejects.toThrow(/tidakAda/);
    await expect(proposeApiChange(reg, 'kasir', { text: '  ' }, AGENT_SOURCE)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(proposeApiChange(reg, 'toko-api', { text: 'x' }, AGENT_SOURCE)).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const fromSpec = await listProposals(reg, 'toko-api');
    expect(fromSpec.role).toBe('spec');
    expect(fromSpec.proposals.map((x) => x.id)).toEqual(['c1', 'c2', 'c3']);
    const fromUse = await listProposals(reg, 'kasir', { status: 'open' });
    expect(fromUse).toMatchObject({ role: 'consumer', apiSpec: 'toko-api' });
    expect(fromUse.proposals).toHaveLength(3);

    const info = (await listApiSpecs(reg)).find((x) => x.id === 'toko-api');
    expect(info?.proposals).toEqual({ open: 3, waitingUser: 0 });
    expect(info?.consumers[0]?.gaps).toBe(0); // g1 sudah diajukan

    // Komentar biasa di API Spec bukan usulan.
    expect((await listComments(spec.path)).filter((x) => x.proposal)).toHaveLength(3);
  });

  it('spec sendiri & tanpa spec tidak bisa mengajukan', async () => {
    const { reg, workspace } = await setup();
    await createPrototype(reg, { id: 'polos', workspace });
    await expect(proposeApiChange(reg, 'polos', { text: 'x' }, AGENT_SOURCE)).rejects.toThrow(/api use polos/);
    await setLocalApiSpec(reg, 'polos', 'openapi.yaml');
    await expect(proposeApiChange(reg, 'polos', { text: 'x' }, AGENT_SOURCE)).rejects.toThrow(/openapi\.yaml/);
  });

  it('usulan ditutup → peminta diberi komentar giliran agent; celah resolved; ditutup lagi = balasan', async () => {
    const { reg, spec, kasir } = await setup();
    await recordGap(kasir.path, { kind: 'no-route', method: 'GET', path: '/gudang', sample: '/gudang' });
    const { comment } = await proposeApiChange(reg, 'kasir', { text: 'Butuh daftar gudang', gap: 'g1' }, AGENT_SOURCE);
    expect(await notifyProposalResolved(reg, 'toko-api', comment)).toBeNull(); // belum ditutup

    const done = await resolveComment(spec.path, comment.id, { note: 'GET /gudang ditambahkan' });
    const n = await notifyProposalResolved(reg, 'toko-api', done);
    expect(n).toEqual({ prototype: 'kasir', comment: 'c1', gaps: ['g1'] });
    const notice = await getComment(kasir.path, 'c1');
    expect(notice).toMatchObject({ waitingFor: 'agent', author: 'prototyper', proposalResult: { spec: 'toko-api', comment: comment.id } });
    expect(notice.text).toContain('prototyper api sync kasir');
    expect(notice.text).toContain('GET /gudang ditambahkan');
    expect((await listGaps(kasir.path, { status: 'all' }))[0]?.status).toBe('resolved');
    // Keputusan tercatat di DECISIONS.md API Spec (alur komentar biasa).
    expect((await readDecisions(spec.path)).map((d) => d.id)).toEqual([comment.id]);

    await reopenComment(spec.path, comment.id);
    const again = await resolveComment(spec.path, comment.id, { note: 'Diganti GET /gudang?aktif=true' });
    expect(await notifyProposalResolved(reg, 'toko-api', again)).toMatchObject({ comment: 'c1' });
    const after = await getComment(kasir.path, 'c1');
    expect(after.replies.at(-1)?.text).toContain('aktif=true');
    expect((await listComments(kasir.path)).length).toBe(1);
  });

  it('comments context menyertakan bagian spec yang dirujuk', async () => {
    const { reg, spec, kasir } = await setup();
    const { comment } = await proposeApiChange(reg, 'kasir', { text: 'Tambah field diskon', endpoint: 'POST /produk' }, AGENT_SOURCE);
    const ctx = await specContext(reg, 'toko-api', comment);
    expect(ctx?.role).toBe('source');
    expect(ctx?.operations.map((o) => `${o.method} ${o.path}`)).toEqual(['POST /produk']);
    expect(ctx?.operations[0]?.operation).toHaveProperty('requestBody');
    expect(Object.keys(ctx?.schemas ?? {})).toEqual(expect.arrayContaining(['ProdukBaru', 'Produk']));

    const baru = (await proposeApiChange(reg, 'kasir', { text: 'Daftar gudang', endpoint: 'GET /gudang' }, AGENT_SOURCE)).comment;
    expect((await specContext(reg, 'toko-api', baru))?.missing).toEqual([{ method: 'GET', path: '/gudang' }]);

    // Pemakai: komentar yang menyebut operationId / path konkret.
    const { addComment } = await import('../src/core/comments.js');
    const c = await addComment(kasir.path, { text: 'Detail /produk/p-2 lambat; pakai daftarTransaksi juga' });
    const k = await specContext(reg, 'kasir', c);
    expect(k).toMatchObject({ role: 'use', apiSpec: 'toko-api', file: 'api/openapi.yaml' });
    expect(k?.operations.map((o) => o.operationId)).toEqual(['daftarTransaksi', 'detailProduk']);

    // Pemberitahuan di peminta: endpoint diambil dari usulan aslinya.
    const notice = await notifyProposalResolved(reg, 'toko-api', await resolveComment(spec.path, comment.id, {}));
    const nk = await specContext(reg, 'kasir', await getComment(kasir.path, notice?.comment ?? ''));
    expect(nk?.operations.map((o) => o.operationId)).toEqual(['tambahProduk']);
  });

  it('petunjuk agent: pemakai mengajukan, API Spec menangani usulan', () => {
    const use = prototyperSection(parseManifest({ id: 'kasir', name: 'K', type: 'static', apiSpec: { use: 'toko-api' } }), '', 'id');
    expect(use).toContain('prototyper api propose kasir');
    expect(use).toContain('prototyper api gaps kasir');
    const src = prototyperSection(parseManifest({ id: 'toko-api', name: 'T', type: 'static', apiSpec: { source: true } }), '', 'en');
    expect(src).toContain('`proposal`');
    expect(src).toContain('prototyper api proposals toko-api');
  });
});

describe('route & mock: dua arah', () => {
  let app: FastifyInstance;
  const config = testConfig();
  const post = (url: string, payload?: object, remoteAddress?: string) =>
    app.inject({ method: 'POST', url, ...(payload ? { payload } : {}), ...(remoteAddress ? { remoteAddress } : {}) });
  const get = (url: string) => app.inject({ method: 'GET', url });

  beforeAll(async () => {
    ({ app } = await buildApp({ config }));
  });
  afterAll(async () => {
    await app.close();
  });

  it('mock mencatat celah pemakai; ajukan, daftar, tutup, konteks', async () => {
    await post('/api/prototypes/new', { id: 'dua-api', template: 'api-spec' });
    await post('/api/prototypes/new', { id: 'dua-kasir', apiSpec: 'dua-api' });
    const kasir = (await get('/api/prototypes/dua-kasir')).json();
    const v = (await post('/api/prototypes/dua-kasir/start')).json();
    const base = `${v.url}/__api`;
    try {
      expect((await fetch(`${base}/produk/7/stok`)).status).toBe(404);
      expect((await fetch(`${base}/produk/8/stok`)).status).toBe(404);
      expect((await fetch(`${base}/produk?urut=harga`)).status).toBe(200);
      const created = await fetch(`${base}/produk`, { method: 'POST', body: JSON.stringify({ nama: 'X', diskon: 1 }), headers: { 'content-type': 'application/json' } });
      expect(created.status).toBe(201);
      const mock = (await get('/api/prototypes/dua-kasir/mock')).json();
      expect(mock.requests.at(-1)).toMatchObject({ match: 'ok', unknown: { params: [], fields: ['diskon'] } });
    } finally {
      await post('/api/prototypes/dua-kasir/stop');
    }
    // Pencatatan berjalan di belakang; tunggu sampai file berisi tiga celah.
    const file = path.join(kasir.path, GAPS_FILE);
    for (let i = 0; i < 50 && !(existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).gaps.length >= 3); i++) await new Promise((r) => setTimeout(r, 20));
    const gaps = (await get('/api/prototypes/dua-kasir/api-spec/gaps')).json();
    expect(gaps.role).toBe('use');
    expect(gaps.gaps.map((g: { kind: string; path: string; count: number }) => [g.kind, g.path, g.count])).toEqual([
      ['no-route', '/produk/{id}/stok', 2],
      ['unknown-param', '/produk', 1],
      ['unknown-field', '/produk', 1],
    ]);
    // API Spec: gabungan celah pemakainya, dengan asal.
    const agg = (await get('/api/prototypes/dua-api/api-spec/gaps')).json();
    expect(agg.gaps.every((g: { from: string }) => g.from === 'dua-kasir')).toBe(true);

    // Abaikan satu celah.
    const ign = await app.inject({ method: 'PATCH', url: '/api/prototypes/dua-kasir/api-spec/gaps/g2', payload: { status: 'ignored' } });
    expect(ign.json()).toMatchObject({ id: 'g2', status: 'ignored' });
    expect((await app.inject({ method: 'PATCH', url: '/api/prototypes/dua-kasir/api-spec/gaps/g2', payload: { status: 'x' } })).statusCode).toBe(400);

    // Ajukan hanya dari komputer ini.
    expect((await post('/api/prototypes/dua-kasir/api-spec/propose', { gap: 'g1' }, '192.168.1.5')).statusCode).toBe(403);
    const r = await post('/api/prototypes/dua-kasir/api-spec/propose', { text: 'Stok per gudang', gap: 'g1' });
    expect(r.statusCode).toBe(201);
    const cid = r.json().comment.id;
    expect(r.json().comment.author).toBe(LOCAL_USER_SOURCE.author);

    const list = (await get('/api/prototypes/dua-kasir/api-spec/proposals')).json();
    expect(list.proposals.map((c: { id: string }) => c.id)).toEqual([cid]);
    const specs = (await get('/api/api-specs')).json();
    expect(specs.apiSpecs[0]).toMatchObject({ proposals: { open: 1 } });
    expect(specs.apiSpecs[0].consumers[0].gaps).toBe(1); // g3 (field diskon) masih open

    const ctx = (await get(`/api/prototypes/dua-api/comments/${cid}/context`)).json();
    expect(ctx.spec.missing).toEqual([{ method: 'GET', path: '/produk/{id}/stok' }]);

    // Tutup usulan lewat route komentar → peminta diberi tahu.
    const res = (await post(`/api/prototypes/dua-api/comments/${cid}/resolve`, { note: 'Ditambahkan' })).json();
    expect(res).toMatchObject({ status: 'resolved', proposalNotice: { prototype: 'dua-kasir', gaps: ['g1'] } });
    const notices = (await get('/api/prototypes/dua-kasir/comments?waiting=agent')).json();
    expect(notices.comments[0]).toMatchObject({ proposalResult: { spec: 'dua-api', comment: cid } });

    expect((await app.inject({ method: 'DELETE', url: '/api/prototypes/dua-kasir/api-spec/gaps' })).json()).toEqual({ id: 'dua-kasir', cleared: 3 });
    expect((await get('/api/prototypes/dua-api/api-spec/proposals?status=open')).json().proposals).toEqual([]);
  });

  it('API Spec sendiri tidak mencatat celah (request dari tombol Coba)', async () => {
    const v = (await post('/api/prototypes/dua-api/start')).json();
    try {
      expect((await fetch(`${v.url}/__api/tidak-ada`)).status).toBe(404);
    } finally {
      await post('/api/prototypes/dua-api/stop');
    }
    const p = (await get('/api/prototypes/dua-api')).json();
    expect(existsSync(path.join(p.path, GAPS_FILE))).toBe(false);
    expect((await get('/api/prototypes/dua-api/api-spec/gaps')).json().gaps).toEqual([]);
  });
});

