import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { describeChange, describeChangeLine, diffSpecs, opKey, type SpecChange } from '../src/core/apidiff.js';
import { buildImpact, scanUsage } from '../src/core/apiimpact.js';
import { draftOperations, notifyProposalResolved, parseDraft, proposalRequestLine, proposeApiChange, specContext } from '../src/core/apiproposals.js';
import { mergeDrafts } from '../src/core/apimock.js';
import { listApiSpecs, parseSpecText, syncApiSpec } from '../src/core/apispec.js';
import { AGENT_SOURCE, listComments, resolveComment } from '../src/core/comments.js';
import { listOperations, type Obj } from '../src/core/openapi.js';
import { detectUnknown } from '../src/core/apigaps.js';
import { Registry } from '../src/core/registry.js';
import { createPrototype } from '../src/core/scaffold.js';
import { buildApp } from '../src/server/app.js';
import { EXAMPLES, testConfig, tmpDir } from './helpers.js';

const SEMBAKO = readFileSync(path.join(EXAMPLES, 'sembako-api', 'openapi.yaml'), 'utf8');
const sembako = (): Obj => parseSpecText(SEMBAKO, 'openapi.yaml');
const clone = (o: Obj): Obj => structuredClone(o);
/** Akses dalam dokumen tanpa ribet tipe. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const at = (o: Obj): any => o;

const find = (changes: SpecChange[], q: Partial<SpecChange>) =>
  changes.filter((c) => Object.entries(q).every(([k, v]) => (c as unknown as Record<string, unknown>)[k] === v));

/** Ubah YAML spec di disk (komentar & format dipertahankan). */
function editYaml(file: string, fn: (doc: ReturnType<typeof parseDocument>) => void) {
  const doc = parseDocument(readFileSync(file, 'utf8'));
  fn(doc);
  writeFileSync(file, doc.toString());
}

describe('diffSpecs', () => {
  it('spec yang sama: tanpa perubahan', () => {
    const d = diffSpecs(sembako(), sembako());
    expect(d.changes).toEqual([]);
    expect(d.counts).toEqual({ breaking: 0, warning: 0, safe: 0 });
    expect(d.fromVersion).toBe(d.toVersion);
  });

  it('field respons dihapus = breaking di setiap operasi yang memakai skemanya; di request = perlu dicek', () => {
    const b = clone(sembako());
    delete at(b).components.schemas.ProdukBaru.properties.stok;
    at(b).info.version = '0.2.0';
    const d = diffSpecs(sembako(), b);
    expect(d.toVersion).toBe('0.2.0');
    const removed = find(d.changes, { kind: 'field-removed', name: 'stok' });
    const byOp = Object.fromEntries(removed.map((c) => [`${c.method} ${c.path} ${c.where}`, c.severity]));
    expect(byOp).toMatchObject({
      'GET /produk response 200': 'breaking',
      'GET /produk/{id} response 200': 'breaking',
      'POST /produk response 201': 'breaking',
      'POST /produk request': 'warning',
    });
    expect(d.changes[0]?.severity).toBe('breaking'); // breaking diurutkan dulu
    expect(describeChangeLine(find(removed, { method: 'GET', path: '/produk' })[0]!, 'id')).toBe('GET /produk: respons 200: field `stok` dihapus');
  });

  it('tipe berubah, enum, field wajib, parameter, endpoint baru/dihapus/usang, respons', () => {
    const a = sembako();
    const b = clone(a);
    const s = at(b).components.schemas;
    s.ProdukBaru.properties.harga = { type: 'string' };
    s.Kategori.enum.push('sayur');
    s.MetodeBayar.enum = s.MetodeBayar.enum.filter((x: string) => x !== 'transfer');
    s.ProdukBaru.properties.barcode = { type: 'string' };
    s.ProdukBaru.required.push('barcode');
    at(b).paths['/produk'].get.parameters.push({ name: 'toko', in: 'query', required: true, schema: { type: 'string' } });
    at(b).paths['/produk'].get.parameters = at(b).paths['/produk'].get.parameters.filter((p: { name: string }) => p.name !== 'q');
    at(b).paths['/transaksi'].get.deprecated = true;
    delete at(b).paths['/transaksi'].post;
    at(b).paths['/laporan'] = { get: { operationId: 'laporan', responses: { '200': { description: 'ok' } } } };
    delete at(b).paths['/produk/{id}'].get.responses['404'];

    const d = diffSpecs(a, b);
    const get = (q: Partial<SpecChange>) => find(d.changes, q);
    expect(get({ kind: 'type-changed', name: 'harga', method: 'GET', path: '/produk' })[0]).toMatchObject({ severity: 'breaking', from: 'integer', to: 'string' });
    // Nilai enum baru: respons perlu dicek (tampilan belum kenal), request aman.
    expect(get({ kind: 'enum-added', to: 'sayur', method: 'GET', path: '/produk', where: 'response 200' })[0]?.severity).toBe('warning');
    expect(get({ kind: 'enum-added', to: 'sayur', method: 'POST', path: '/produk', where: 'request' })[0]?.severity).toBe('safe');
    expect(get({ kind: 'enum-added', to: 'sayur', where: 'query', name: 'kategori' })[0]?.severity).toBe('safe');
    // Field baru yang wajib di request = breaking; di respons = aman.
    expect(get({ kind: 'field-added', name: 'barcode', method: 'POST', path: '/produk', where: 'request' })[0]?.severity).toBe('breaking');
    expect(get({ kind: 'field-added', name: 'barcode', method: 'GET', path: '/produk' })[0]?.severity).toBe('safe');
    expect(get({ kind: 'param-added', name: 'toko' })[0]?.severity).toBe('breaking');
    expect(get({ kind: 'param-removed', name: 'q' })[0]?.severity).toBe('warning');
    expect(get({ kind: 'operation-deprecated', method: 'GET', path: '/transaksi' })[0]?.severity).toBe('warning');
    expect(get({ kind: 'operation-removed', method: 'POST', path: '/transaksi' })[0]?.severity).toBe('breaking');
    expect(get({ kind: 'operation-added', path: '/laporan' })[0]?.severity).toBe('safe');
    expect(get({ kind: 'response-removed', name: '404' })[0]?.severity).toBe('safe');
    // Operasi yang dihapus tidak ikut dirinci per field (enum MetodeBayar di POST /transaksi).
    expect(get({ method: 'POST', path: '/transaksi' })).toHaveLength(1);
    // Nilai enum respons dihapus = aman (tampilan tidak akan menerimanya lagi).
    expect(get({ kind: 'enum-removed', from: 'transfer', method: 'GET', path: '/transaksi' })[0]?.severity).toBe('safe');
    expect(d.counts.breaking).toBeGreaterThan(0);
    expect(describeChange(get({ kind: 'type-changed', name: 'harga' })[0]!, 'en')).toBe('200 response: type of `harga` changed integer → string');
  });

  it('ganti nama parameter path dan nullable', () => {
    const a = sembako();
    const b = clone(a);
    at(b).paths['/produk/{produkId}'] = at(b).paths['/produk/{id}'];
    delete at(b).paths['/produk/{id}'];
    at(b).paths['/produk/{produkId}'].parameters[0].name = 'produkId';
    expect(diffSpecs(a, b).changes).toEqual([]);
    expect(opKey('get', '/produk/{id}')).toBe(opKey('GET', '/produk/{produkId}'));

    const c = clone(a);
    at(c).components.schemas.ProdukBaru.properties.harga = { type: ['integer', 'null'] };
    const n = find(diffSpecs(a, c).changes, { kind: 'type-changed', name: 'harga' });
    expect(find(n, { where: 'response 200', method: 'GET', path: '/produk' })[0]).toMatchObject({ severity: 'breaking', to: 'integer | null' });
    expect(find(n, { where: 'request' })[0]?.severity).toBe('safe');
  });

  it('skema rekursif tidak macet', () => {
    const node = { type: 'object', properties: { nama: { type: 'string' }, anak: { type: 'array', items: { $ref: '#/components/schemas/Node' } } } };
    const mk = (extra: Obj): Obj => ({
      openapi: '3.1.0',
      info: { title: 'X', version: '1' },
      paths: { '/n': { get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } } } } } } },
      components: { schemas: { Node: { ...node, properties: { ...node.properties, ...extra } } } },
    });
    const d = diffSpecs(mk({}), mk({ label: { type: 'string' } }));
    expect(d.changes.map((c) => `${c.kind}:${c.name}`)).toEqual(['field-added:label']);
  });
});

describe('scanUsage', () => {
  it('menemukan fungsi client, path di string (dengan method), dan log mock; folder salinan dilewati', async () => {
    const dir = tmpDir();
    mkdirSync(path.join(dir, 'api'), { recursive: true });
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
    writeFileSync(path.join(dir, 'api', 'client.js'), 'export async function buatTransaksi() {}\nfetch("/__api/transaksi")');
    writeFileSync(path.join(dir, 'node_modules', 'x', 'i.js'), 'tambahProduk()');
    writeFileSync(path.join(dir, 'src', 'main.js'), "import { daftarProduk } from '../api/client.js';\nconst rows = await daftarProduk();\n");
    writeFileSync(
      path.join(dir, 'index.html'),
      [
        '<script>',
        'const one = await fetch(`/__api/produk/${id}`);',
        "await fetch('/__api/transaksi', {",
        "  method: 'POST',",
        '});',
        '</script>',
      ].join('\n'),
    );
    const used = await scanUsage(dir, sembako(), { copyDir: 'api', basePath: '/__api', mock: [
      { ts: '', method: 'GET', url: '/transaksi', status: 200, match: 'ok', route: '/transaksi', operationId: 'daftarTransaksi', example: null, warning: null, ms: 1 },
      { ts: '', method: 'GET', url: '/x', status: 404, match: 'no-route', route: null, operationId: null, example: null, warning: null, ms: 1 },
    ] });
    expect([...used.keys()].sort()).toEqual(['GET /produk', 'GET /produk/{}', 'GET /transaksi', 'POST /transaksi']);
    expect(used.get('GET /produk')).toMatchObject({ via: ['client'], refs: [{ file: 'src/main.js', line: 1 }] });
    expect(used.get('GET /produk/{}')?.refs[0]).toEqual({ file: 'index.html', line: 2 });
    expect(used.get('POST /transaksi')?.via).toEqual(['path']);
    expect(used.get('GET /transaksi')?.via).toEqual(['mock']);
  });

  it('buildImpact: hanya endpoint terpakai dengan perubahan breaking/perlu dicek yang terdampak', () => {
    const b = clone(sembako());
    delete at(b).components.schemas.ProdukBaru.properties.stok;
    at(b).paths['/laporan'] = { get: { responses: { '200': { description: 'ok' } } } };
    const usage = new Map([['GET /produk', { via: ['client' as const], refs: [] }], ['GET /laporan', { via: ['path' as const], refs: [] }]]);
    const i = buildImpact(diffSpecs(sembako(), b), usage);
    expect(i.affected).toEqual(['GET /produk']);
    expect(i.operations[0]).toMatchObject({ endpoint: 'GET /produk', severity: 'breaking' });
    expect(i.operations.find((o) => o.endpoint === 'GET /produk/{id}')?.used).toBeNull();
  });
});

describe('api sync: dampak ke pemakai', () => {
  async function setup() {
    const reg = new Registry(tmpDir());
    const workspace = tmpDir('prototyper-ws-');
    const spec = (await createPrototype(reg, { id: 'toko-api', template: 'api-spec', workspace })).prototype;
    const kasir = (await createPrototype(reg, { id: 'kasir', apiSpec: 'toko-api', workspace })).prototype;
    const gudang = (await createPrototype(reg, { id: 'gudang', apiSpec: 'toko-api', workspace })).prototype;
    writeFileSync(path.join(kasir.path, 'app.js'), "import { daftarProduk } from './api/client.js';\nrender(await daftarProduk());\n");
    const specFile = path.join(spec.path, 'openapi.yaml');
    return { reg, spec, kasir, gudang, specFile };
  }

  it('dry-run, komentar otomatis hanya untuk pemakai yang terdampak, balasan untuk perubahan berikutnya, versi', async () => {
    const { reg, kasir, gudang, specFile } = await setup();
    const before = readFileSync(path.join(kasir.path, 'api', 'openapi.yaml'), 'utf8');
    editYaml(specFile, (d) => {
      d.deleteIn(['components', 'schemas', 'ProdukBaru', 'properties', 'stok']);
      d.setIn(['info', 'version'], '0.2.0');
    });

    const st = (await listApiSpecs(reg))[0]!.consumers.find((c) => c.id === 'kasir')!;
    expect(st).toMatchObject({ outdated: true, version: '0.1.0', latestVersion: '0.2.0' });

    const dry = await syncApiSpec(reg, 'toko-api', { dryRun: true });
    expect(readFileSync(path.join(kasir.path, 'api', 'openapi.yaml'), 'utf8')).toBe(before);
    const k = dry.find((r) => r.id === 'kasir')!;
    expect(k).toMatchObject({ dryRun: true, action: 'updated', fromVersion: '0.1.0', toVersion: '0.2.0', notice: null });
    expect(k.impact?.affected).toEqual(['GET /produk']);
    expect(k.impact?.counts.breaking).toBeGreaterThan(0);
    expect(dry.find((r) => r.id === 'gudang')?.impact?.affected).toEqual([]);
    expect(await listComments(kasir.path)).toHaveLength(0);

    const res = await syncApiSpec(reg, 'toko-api');
    const kr = res.find((r) => r.id === 'kasir')!;
    expect(kr.action).toBe('updated');
    expect(kr.notice).toMatchObject({ replied: false });
    expect(res.find((r) => r.id === 'gudang')?.notice).toBeNull();
    expect(await listComments(gudang.path)).toHaveLength(0);
    const [c] = await listComments(kasir.path);
    expect(c).toMatchObject({ author: 'prototyper', waitingFor: 'agent', specChange: { spec: 'toko-api', fromVersion: '0.1.0', toVersion: '0.2.0', operations: ['GET /produk'] } });
    expect(c!.text).toContain('`GET /produk`');
    expect(c!.text).toContain('`app.js:1`');
    expect(c!.text).toContain('field `stok`');
    expect((await listApiSpecs(reg))[0]!.consumers.find((x) => x.id === 'kasir')).toMatchObject({ outdated: false, version: '0.2.0' });

    // Konteks komentar menyertakan definisi terbaru endpoint terdampak.
    const ctx = await specContext(reg, 'kasir', c!);
    expect(ctx?.operations.map((o) => `${o.method} ${o.path}`)).toEqual(['GET /produk']);

    // Perubahan berikutnya: balasan di komentar yang sama, bukan komentar baru.
    editYaml(specFile, (d) => {
      d.setIn(['components', 'schemas', 'ProdukBaru', 'properties', 'harga', 'type'], 'string');
      d.setIn(['info', 'version'], '0.3.0');
    });
    const again = (await syncApiSpec(reg, 'kasir'))[0]!;
    expect(again.notice).toEqual({ comment: c!.id, replied: true });
    const after = await listComments(kasir.path);
    expect(after).toHaveLength(1);
    expect(after[0]!.replies.at(-1)?.text).toContain('0.2.0 → 0.3.0');
  });

  it('notify: false tidak membuat komentar; salinan yang diubah di pemakai tetap dihitung dampaknya', async () => {
    const { reg, kasir, specFile } = await setup();
    editYaml(specFile, (d) => d.deleteIn(['paths', '/produk', 'get']));
    const r = (await syncApiSpec(reg, 'kasir', { notify: false }))[0]!;
    expect(r.impact?.affected).toEqual(['GET /produk']);
    expect(r.notice).toBeNull();
    expect(await listComments(kasir.path)).toHaveLength(0);

    // Salinan diubah di pemakai → kept, dampak tetap terlihat (bila dipaksa).
    editYaml(specFile, (d) => d.setIn(['info', 'version'], '9.0.0'));
    const copy = path.join(kasir.path, 'api', 'openapi.yaml');
    writeFileSync(copy, `${readFileSync(copy, 'utf8')}\n# catatan lokal\n`);
    const kept = (await syncApiSpec(reg, 'kasir'))[0]!;
    expect(kept.action).toBe('kept');
    expect(kept.notice).toBeNull();
  });
});

describe('route sync dryRun', () => {
  let app: FastifyInstance;
  let reg: Registry;
  let specFile: string;
  beforeAll(async () => {
    const cfg = testConfig();
    ({ app } = await buildApp({ config: cfg }));
    reg = new Registry(cfg.home);
    const workspace = tmpDir('prototyper-ws-');
    const spec = (await createPrototype(reg, { id: 'toko-api', template: 'api-spec', workspace })).prototype;
    const kasir = (await createPrototype(reg, { id: 'kasir', apiSpec: 'toko-api', workspace })).prototype;
    writeFileSync(path.join(kasir.path, 'app.js'), "fetch('/__api/produk')\n");
    specFile = path.join(spec.path, 'openapi.yaml');
  });
  afterAll(() => app.close());

  it('{ dryRun: true } tidak menyalin; tanpa itu komentar dibuat', async () => {
    editYaml(specFile, (d) => d.deleteIn(['components', 'schemas', 'ProdukBaru', 'properties', 'satuan']));
    const dry = await app.inject({ method: 'POST', url: '/api/prototypes/toko-api/api-spec/sync', payload: { dryRun: true } });
    expect(dry.statusCode).toBe(200);
    const r = dry.json().results[0];
    expect(r).toMatchObject({ id: 'kasir', dryRun: true, action: 'updated', notice: null });
    expect(r.impact.affected).toEqual(['GET /produk']);
    const real = await app.inject({ method: 'POST', url: '/api/prototypes/toko-api/api-spec/sync', payload: {} });
    expect(real.json().results[0].notice).toMatchObject({ replied: false });
  });
});

describe('usulan dari salinan yang diubah di pemakai (api propose --copy)', () => {
  async function setup() {
    const reg = new Registry(tmpDir());
    const workspace = tmpDir('prototyper-ws-');
    const spec = (await createPrototype(reg, { id: 'toko-api', template: 'api-spec', workspace })).prototype;
    const kasir = (await createPrototype(reg, { id: 'kasir', apiSpec: 'toko-api', workspace })).prototype;
    return { reg, spec, kasir, copy: path.join(kasir.path, 'api', 'openapi.yaml') };
  }

  it('perbedaan salinan ikut terkirim; ditutup = peminta diarahkan ke sync --force', async () => {
    const { reg, spec, copy } = await setup();
    await expect(proposeApiChange(reg, 'kasir', { copy: true }, AGENT_SOURCE)).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    editYaml(copy, (d) => d.setIn(['components', 'schemas', 'ProdukBaru', 'properties', 'diskon'], { type: 'integer' }));
    const r = await proposeApiChange(reg, 'kasir', { copy: true }, AGENT_SOURCE);
    expect(r.comment.proposal).toEqual({ from: 'kasir', copy: 'api/openapi.yaml' }); // beberapa endpoint: tanpa endpoint tunggal
    expect(r.comment.text).toContain('GET /produk: respons 200: field `diskon` baru');
    expect(r.comment.text).toContain(path.join('kasir', 'api', 'openapi.yaml'));
    expect(r.comment.waitingFor).toBe('agent');

    const notice = await notifyProposalResolved(reg, 'toko-api', await resolveComment(spec.path, r.comment.id, { note: 'diskon ditambahkan' }));
    const [n] = await listComments((await reg.get('kasir'))!.path);
    expect(notice?.comment).toBe(n?.id);
    expect(n?.text).toContain('prototyper api sync kasir --force');
  });

  it('perbedaan di satu endpoint menempel ke operasinya; teks pengguna dipertahankan', async () => {
    const { reg, copy } = await setup();
    editYaml(copy, (d) => {
      const params = d.getIn(['paths', '/transaksi', 'get', 'parameters']) as { add: (v: unknown) => void };
      params.add({ name: 'kasir', in: 'query', schema: { type: 'string' } });
    });
    const r = await proposeApiChange(reg, 'kasir', { text: 'Filter per kasir', copy: true }, AGENT_SOURCE);
    expect(r.comment.proposal).toMatchObject({ method: 'GET', path: '/transaksi', operationId: 'daftarTransaksi', copy: 'api/openapi.yaml' });
    expect(r.comment.anchor?.selector).toBe('#op-daftarTransaksi');
    expect(r.comment.text.startsWith('Filter per kasir')).toBe(true);
    expect(r.comment.text).toContain('parameter query `kasir` baru');
  });
});

describe('celah: field body bersarang', () => {
  const opOf = (doc: Obj, method: string, p: string) => listOperations(doc).find((o) => o.method === method && o.path === p)!;
  const check = (doc: Obj, method: string, p: string, body: unknown) =>
    detectUnknown(doc, opOf(doc, method, p), { query: new URLSearchParams(), contentType: 'application/json', body: Buffer.from(JSON.stringify(body)) }).fields;

  it('field asing di dalam array dan objek tercatat dengan path-nya', () => {
    const doc = sembako();
    const body = {
      metodeBayar: 'qris',
      item: [{ produkId: 'p-002', jumlah: 1, catatan: 'tanpa plastik' }, { produkId: 'p-001', jumlah: 2, catatan: 'x', bonus: true }],
      pelanggan: { nama: 'Bu Sri', poin: 10 },
    };
    expect(check(doc, 'POST', '/transaksi', body).sort()).toEqual(['item[].bonus', 'item[].catatan', 'pelanggan']);
    // Body yang cocok spec: tidak ada celah.
    expect(check(doc, 'POST', '/transaksi', { metodeBayar: 'qris', item: [{ produkId: 'p-1', jumlah: 1 }] })).toEqual([]);
    // allOf + $ref (ProdukBaru lewat Produk) dan field tingkat atas tetap seperti dulu.
    expect(check(doc, 'POST', '/produk', { nama: 'Telur', harga: 1, diskon: 5 })).toEqual(['diskon']);
  });

  it('schema terbuka, oneOf dengan null, dan body array di akar', () => {
    const doc: Obj = {
      openapi: '3.1.0',
      info: { title: 'X' },
      paths: {
        '/a': {
          post: {
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        meta: { type: 'object', additionalProperties: true },
                        alamat: { oneOf: [{ type: 'null' }, { type: 'object', properties: { kota: { type: 'string' } } }] },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    expect(check(doc, 'POST', '/a', [{ meta: { apa: 1 }, alamat: { kota: 'Bdg', rt: 3 }, x: 1 }]).sort()).toEqual(['[].alamat.rt', '[].x']);
  });
});

describe('mock sementara dari usulan', () => {
  const DRAFT = [
    'paths:',
    '  /produk/{id}/stok:',
    '    get:',
    '      operationId: stokProduk',
    '      responses:',
    "        '200':",
    '          description: Stok per gudang',
    '          content:',
    '            application/json:',
    '              schema: { type: array, items: { $ref: "#/components/schemas/StokGudang" } }',
    '              example: [{ gudang: Pusat, jumlah: 20 }, { gudang: Cabang, jumlah: 4 }]',
    'components:',
    '  schemas:',
    '    StokGudang: { type: object, properties: { gudang: { type: string }, jumlah: { type: integer } } }',
  ].join('\n');

  it('proposalRequestLine: blok kode & judulnya dibuang, sisanya satu baris', () => {
    const text = 'Halaman kasir perlu stok\nper gudang\n\nPotongan spec usulan (mock kasir menjawab: GET /x):\n\n```yaml\npaths:\n  /x: {}\n```';
    expect(proposalRequestLine(text)).toBe('Halaman kasir perlu stok per gudang');
    expect(proposalRequestLine('Butuh field `stok`: ```a``` lalu selesai')).toBe('Butuh field `stok`: lalu selesai');
    expect(proposalRequestLine('a'.repeat(20), 10)).toBe(`${'a'.repeat(9)}…`);
  });

  it('parseDraft: YAML/objek, hanya paths + components, wajib ada operasi', () => {
    const d = parseDraft(`openapi: 3.1.0\ninfo: { title: X }\n${DRAFT}`)!;
    expect(Object.keys(d).sort()).toEqual(['components', 'paths']);
    expect(draftOperations(d)).toEqual([{ method: 'GET', path: '/produk/{id}/stok' }]);
    expect(parseDraft('  ')).toBeNull();
    expect(() => parseDraft('paths: {}')).toThrow();
    expect(() => parseDraft('{ rusak')).toThrow();
    expect(() => parseDraft({ components: {} })).toThrow();
  });

  it('mergeDrafts: endpoint baru ditambah, operasi yang ada ditimpa, komponen digabung', () => {
    const doc = sembako();
    const extra = parseDraft(DRAFT)!;
    const change = parseDraft({ paths: { '/produk': { get: { responses: { '200': { description: 'x', content: { 'application/json': { example: [{ id: 'p', diskon: 5 }] } } } } } } } })!;
    const { doc: merged, from } = mergeDrafts(doc, [{ comment: 'c1', draft: extra }, { comment: 'c2', draft: change }]);
    expect([...from.entries()]).toEqual([['GET /produk/{id}/stok', 'c1'], ['GET /produk', 'c2']]);
    expect(at(merged).paths['/produk'].post).toBeDefined(); // method lain di path yang sama tetap
    expect(at(merged).components.schemas.StokGudang).toBeDefined();
    expect(at(merged).components.schemas.Produk).toBeDefined();
    expect(at(doc).paths['/produk/{id}/stok']).toBeUndefined(); // dokumen asli tidak berubah
  });

  describe('di server prototype', () => {
    let app: FastifyInstance;
    const config = testConfig();
    const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, ...(payload ? { payload } : {}) });
    beforeAll(async () => {
      ({ app } = await buildApp({ config }));
    });
    afterAll(() => app.close());

    it('selama usulan open mock peminta menjawab endpoint usulan; setelah ditutup kembali 404', async () => {
      await post('/api/prototypes/new', { id: 'draft-api', template: 'api-spec' });
      await post('/api/prototypes/new', { id: 'draft-kasir', apiSpec: 'draft-api' });
      const pr = await post('/api/prototypes/draft-kasir/api-spec/propose', { text: 'Stok per gudang', spec: DRAFT });
      expect(pr.statusCode).toBe(201);
      const c = pr.json().comment;
      expect(c.proposal).toMatchObject({ from: 'draft-kasir', method: 'GET', path: '/produk/{id}/stok' });
      expect(c.proposal.draft.paths['/produk/{id}/stok']).toBeDefined();
      expect(c.text).toContain('```yaml');

      const v = (await post('/api/prototypes/draft-kasir/start')).json();
      const base = `${v.url}/__api`;
      try {
        const r = await fetch(`${base}/produk/p-001/stok`);
        expect(r.status).toBe(200);
        expect(r.headers.get('x-prototyper-mock')).toBe('proposal');
        expect(r.headers.get('x-prototyper-proposal')).toBe(c.id);
        expect(await r.json()).toEqual([{ gudang: 'Pusat', jumlah: 20 }, { gudang: 'Cabang', jumlah: 4 }]);
        // Endpoint spec biasa tetap dari spec.
        expect((await fetch(`${base}/produk`)).headers.get('x-prototyper-mock')).toBe('1');

        const log = (await app.inject({ method: 'GET', url: '/api/prototypes/draft-kasir/mock' })).json().requests;
        expect(log[0]).toMatchObject({ match: 'ok', route: '/produk/{id}/stok', operationId: 'stokProduk', proposal: c.id });
        const gaps = (await app.inject({ method: 'GET', url: '/api/prototypes/draft-kasir/api-spec/gaps' })).json();
        expect(JSON.stringify(gaps)).not.toContain('/stok');

        const done = await post(`/api/prototypes/draft-api/comments/${c.id}/resolve`, { note: 'ditolak dulu' });
        expect(done.statusCode).toBe(200);
        expect((await fetch(`${base}/produk/p-001/stok`)).status).toBe(404);

        // Komentar hasil di peminta mengutip permintaannya tanpa potongan spec yang diratakan.
        const notice = (await app.inject({ method: 'GET', url: '/api/prototypes/draft-kasir/comments' })).json()
          .comments.find((x: { proposalResult?: unknown }) => x.proposalResult);
        expect(notice.text).toContain('Stok per gudang');
        expect(notice.text).not.toContain('```');
        expect(notice.text).not.toContain('paths:');
      } finally {
        await post('/api/prototypes/draft-kasir/stop');
      }
    });
  });
});
