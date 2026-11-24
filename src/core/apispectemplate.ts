/**
 * Isi awal template `api-spec`: spec OpenAPI 3.1 (openapi.yaml) dan halaman dokumentasi
 * (index.html + docs.css + docs.js). Halaman membaca spec lewat server static Prototyper
 * (`/__prototyper/api-spec.json`, lihat apispec.ts), jadi tidak perlu build atau CDN, dan endpoint
 * baru di openapi.yaml langsung tampil (live-reload).
 */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
const yamlStr = (s: string) => JSON.stringify(s); // string JSON = string YAML yang valid

function openapiYaml(name: string): string {
  return `openapi: 3.1.0
info:
  title: ${yamlStr(name)}
  version: 0.1.0
  description: |
    Kontrak API untuk prototype. Ubah file ini; halaman dokumentasi diperbarui otomatis.
    Contoh data (example/examples) dipakai prototype pemakai sebagai data tampilan.
servers:
  - url: https://api.contoh.local/v1
tags:
  - name: Produk
    description: Katalog barang yang dijual
  - name: Transaksi
    description: Penjualan di kasir
paths:
  /produk:
    get:
      operationId: daftarProduk
      summary: Daftar produk
      tags: [Produk]
      parameters:
        - name: q
          in: query
          description: Cari berdasarkan nama
          schema: { type: string }
        - name: kategori
          in: query
          schema: { $ref: '#/components/schemas/Kategori' }
      responses:
        '200':
          description: Daftar produk
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/Produk' }
              example:
                - { id: p-001, nama: Beras Premium 5 kg, kategori: beras, harga: 78000, stok: 24, satuan: karung }
                - { id: p-002, nama: Minyak Goreng 2 L, kategori: minyak, harga: 36500, stok: 3, satuan: botol }
                - { id: p-003, nama: Gula Pasir 1 kg, kategori: gula, harga: 17500, stok: 0, satuan: bungkus }
    post:
      operationId: tambahProduk
      summary: Tambah produk
      tags: [Produk]
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/ProdukBaru' }
            example: { nama: Telur Ayam 1 kg, kategori: telur, harga: 29000, stok: 40, satuan: kg }
      responses:
        '201':
          description: Produk dibuat
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Produk' }
              example: { id: p-004, nama: Telur Ayam 1 kg, kategori: telur, harga: 29000, stok: 40, satuan: kg }
        '422':
          $ref: '#/components/responses/TidakValid'
  /produk/{id}:
    parameters:
      - name: id
        in: path
        required: true
        schema: { type: string }
    get:
      operationId: detailProduk
      summary: Detail produk
      tags: [Produk]
      responses:
        '200':
          description: Produk
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Produk' }
              example: { id: p-001, nama: Beras Premium 5 kg, kategori: beras, harga: 78000, stok: 24, satuan: karung }
        '404':
          $ref: '#/components/responses/TidakDitemukan'
  /transaksi:
    get:
      operationId: daftarTransaksi
      summary: Riwayat transaksi
      tags: [Transaksi]
      parameters:
        - name: tanggal
          in: query
          description: Tanggal transaksi (YYYY-MM-DD)
          schema: { type: string, format: date }
      responses:
        '200':
          description: Daftar transaksi
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/Transaksi' }
              example:
                - id: t-1001
                  waktu: '2026-11-24T09:15:00+07:00'
                  item:
                    - { produkId: p-001, nama: Beras Premium 5 kg, jumlah: 1, harga: 78000 }
                    - { produkId: p-003, nama: Gula Pasir 1 kg, jumlah: 2, harga: 17500 }
                  total: 113000
                  metodeBayar: tunai
    post:
      operationId: buatTransaksi
      summary: Catat transaksi
      tags: [Transaksi]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [item, metodeBayar]
              properties:
                item:
                  type: array
                  items:
                    type: object
                    required: [produkId, jumlah]
                    properties:
                      produkId: { type: string }
                      jumlah: { type: integer, minimum: 1 }
                metodeBayar: { $ref: '#/components/schemas/MetodeBayar' }
            example:
              item: [{ produkId: p-002, jumlah: 1 }]
              metodeBayar: qris
      responses:
        '201':
          description: Transaksi tercatat
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Transaksi' }
              example:
                id: t-1002
                waktu: '2026-11-24T10:02:00+07:00'
                item: [{ produkId: p-002, nama: Minyak Goreng 2 L, jumlah: 1, harga: 36500 }]
                total: 36500
                metodeBayar: qris
        '422':
          $ref: '#/components/responses/TidakValid'
components:
  schemas:
    Kategori:
      type: string
      enum: [beras, minyak, gula, telur, lainnya]
    MetodeBayar:
      type: string
      enum: [tunai, qris, transfer]
    ProdukBaru:
      type: object
      required: [nama, kategori, harga, satuan]
      properties:
        nama: { type: string, description: Nama yang tampil di kasir }
        kategori: { $ref: '#/components/schemas/Kategori' }
        harga: { type: integer, description: Harga jual dalam rupiah }
        stok: { type: integer, minimum: 0, default: 0 }
        satuan: { type: string, examples: [kg, botol, karung] }
    Produk:
      allOf:
        - type: object
          required: [id]
          properties:
            id: { type: string }
        - $ref: '#/components/schemas/ProdukBaru'
    Transaksi:
      type: object
      required: [id, waktu, item, total, metodeBayar]
      properties:
        id: { type: string }
        waktu: { type: string, format: date-time }
        item:
          type: array
          items:
            type: object
            properties:
              produkId: { type: string }
              nama: { type: string }
              jumlah: { type: integer }
              harga: { type: integer }
        total: { type: integer, description: Total dalam rupiah }
        metodeBayar: { $ref: '#/components/schemas/MetodeBayar' }
    Error:
      type: object
      required: [pesan]
      properties:
        pesan: { type: string }
  responses:
    TidakDitemukan:
      description: Data tidak ditemukan
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
          example: { pesan: Produk tidak ditemukan }
    TidakValid:
      description: Isi permintaan tidak valid
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
          example: { pesan: harga wajib diisi }
`;
}

function indexHtml(name: string): string {
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(name)} — API</title>
  <link rel="stylesheet" href="docs.css">
</head>
<body>
  <aside id="nav" aria-label="Endpoint"></aside>
  <main id="doc"><p class="muted">Memuat spec…</p></main>
  <script src="docs.js" type="module"></script>
</body>
</html>
`;
}

const DOCS_CSS = `:root {
  color-scheme: light dark;
  --bg: #ffffff; --surface: #f6f7f9; --surface-2: #eceef2; --border: #d9dde3; --text: #16181d; --muted: #5b6270; --accent: #4f46e5;
  --get: #0369a1; --post: #15803d; --put: #b45309; --patch: #7c3aed; --delete: #dc2626;
  font-family: system-ui, sans-serif; font-size: 15px; line-height: 1.5;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0f1115; --surface: #171a21; --surface-2: #20242d; --border: #2c313c; --text: #e8eaef; --muted: #9aa1ae; --accent: #818cf8;
    --get: #38bdf8; --post: #4ade80; --put: #fbbf24; --patch: #c4b5fd; --delete: #f87171; }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); display: grid; grid-template-columns: 15rem 1fr; min-height: 100vh; }
aside { border-right: 1px solid var(--border); padding: 1rem .75rem; position: sticky; top: 0; height: 100vh; overflow: auto; background: var(--surface); }
aside h2 { font-size: .7rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 1rem .25rem .25rem; }
aside a { display: flex; justify-content: space-between; gap: .5rem; padding: .25rem .4rem; color: inherit; text-decoration: none; border-radius: 6px; font-size: .875rem; }
aside a:hover { background: var(--surface-2); }
aside a small { color: var(--muted); }
aside a.active { background: color-mix(in oklab, var(--accent) 14%, transparent); color: var(--accent); font-weight: 600; box-shadow: inset 3px 0 0 var(--accent); }
aside a.active small { color: inherit; }
main { padding: 1.5rem 2rem 4rem; max-width: 64rem; min-width: 0; }
h1 { margin: 0 0 .25rem; }
.muted { color: var(--muted); }
.md p { margin: .4rem 0; } .md ul, .md ol { margin: .4rem 0; padding-left: 1.4rem; }
.md code, code { font-family: ui-monospace, monospace; font-size: .85em; }
.md :not(pre) > code { background: var(--surface-2); padding: .05rem .3rem; border-radius: 4px; }
.md .md-h { font-weight: 700; margin: .8rem 0 .2rem; }
.md table { border-collapse: collapse; } .md th, .md td { border: 1px solid var(--border); padding: .2rem .5rem; }
.intro { margin-bottom: 1rem; }
.intro .md { max-height: 12rem; overflow: auto; }
.intro.open .md { max-height: none; }
.toolbar { position: sticky; top: 0; z-index: 2; display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; padding: .6rem 0; background: var(--bg); border-bottom: 1px solid var(--border); margin-bottom: .5rem; }
.toolbar input { flex: 1 1 16rem; font: inherit; padding: .45rem .7rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: inherit; }
.toolbar button, .link-btn { font: inherit; font-size: .85rem; padding: .35rem .7rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: inherit; cursor: pointer; }
.link-btn { border: 0; background: none; padding: 0; color: var(--accent); }
.toolbar .count { font-size: .85rem; }
details > summary { list-style: none; cursor: pointer; }
details > summary::-webkit-details-marker { display: none; }
.tag { margin-top: 1.25rem; }
.tag > summary { display: flex; align-items: baseline; gap: .6rem; padding: .4rem 0; border-bottom: 1px solid var(--border); }
.tag > summary h2 { margin: 0; font-size: 1.2rem; }
.tag > summary .desc { color: var(--muted); font-size: .9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.tag > summary::before, .op > summary::before { content: '▸'; color: var(--muted); font-size: .8rem; transition: transform .15s; display: inline-block; }
.tag[open] > summary::before, .op[open] > summary::before { transform: rotate(90deg); }
.op { --m: var(--muted); border: 1px solid var(--border); border-left: 4px solid var(--m); border-radius: 8px; margin: .5rem 0; background: var(--bg); scroll-margin-top: 4rem; }
.op.get { --m: var(--get); } .op.post { --m: var(--post); } .op.put { --m: var(--put); } .op.patch { --m: var(--patch); } .op.delete { --m: var(--delete); }
.op > summary { display: flex; gap: .6rem; align-items: center; padding: .5rem .75rem; min-width: 0; }
.op[open] > summary { border-bottom: 1px solid var(--border); background: color-mix(in oklab, var(--m) 6%, transparent); border-radius: 7px 7px 0 0; }
.op > summary code.path { font-size: .95rem; font-weight: 600; white-space: nowrap; }
.op > summary .sum { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
.op > summary .op-id { font-size: .75rem; color: var(--muted); white-space: nowrap; }
/* Endpoint usang: serba abu-abu (badge method, garis kiri, teks, tombol Coba) + path dicoret. */
.op.deprecated { --m: var(--muted); background: var(--surface); }
.op.deprecated > summary, .op.deprecated .op-body { color: var(--muted); }
.op.deprecated > summary .m { background: var(--muted); opacity: .8; }
.op.deprecated > summary code.path { text-decoration: line-through; }
.op.deprecated .type, .op.deprecated .code.ok, .op.deprecated .code.err { color: var(--muted); }
.op-body { padding: .25rem 1rem 1rem; }
.m { font: 700 .7rem ui-monospace, monospace; padding: .15rem .4rem; border-radius: 4px; color: #fff; background: var(--m, var(--muted)); min-width: 3.6rem; text-align: center; flex: none; }
h4 { margin: 1rem 0 .25rem; font-size: .75rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
table.t { border-collapse: collapse; width: 100%; font-size: .85rem; }
table.t th, table.t td { text-align: left; padding: .3rem .5rem; border-bottom: 1px solid var(--border); vertical-align: top; }
table.t th { color: var(--muted); font-weight: 500; }
td.name { font-family: ui-monospace, monospace; white-space: nowrap; }
.req { color: var(--delete); }
.type { font-family: ui-monospace, monospace; color: var(--accent); }
.enum { font-family: ui-monospace, monospace; font-size: .78rem; color: var(--muted); }
.nested { margin: .25rem 0 0 .25rem; padding-left: .5rem; border-left: 2px solid var(--border); }
pre { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: .75rem; overflow: auto; font-size: .8rem; margin: .25rem 0; max-height: 24rem; }
.resp { margin: .5rem 0; }
.code { font: 700 .8rem ui-monospace, monospace; padding: .05rem .35rem; border-radius: 4px; background: var(--surface-2); }
.code.ok { color: var(--post); } .code.err { color: var(--delete); }
.schema { --m: var(--accent); }
.error { border: 1px solid var(--delete); color: var(--delete); border-radius: 8px; padding: 1rem; white-space: pre-wrap; }
.empty { padding: 1rem 0; }
[hidden] { display: none !important; }
/* Coba endpoint lewat mock Prototyper */
.try { margin: .75rem 0 .25rem; }
.try-btn { font: inherit; font-size: .85rem; padding: .3rem .75rem; border: 1px solid var(--m, var(--border)); border-radius: 8px; background: none; color: var(--m, var(--accent)); cursor: pointer; font-weight: 600; }
.try-btn.on { color: var(--delete); border-color: var(--delete); background: color-mix(in oklab, var(--delete) 10%, transparent); }
.try-form { margin-top: .6rem; padding: .75rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); display: grid; gap: .6rem; }
.try-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: .5rem .75rem; }
.try-f { display: grid; gap: .2rem; font-size: .8rem; }
.try-f > span { font-family: ui-monospace, monospace; }
.try-form input, .try-form select, .try-form textarea { font: inherit; font-size: .85rem; padding: .35rem .5rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: inherit; min-width: 0; }
.try-form textarea { font-family: ui-monospace, monospace; font-size: .8rem; resize: vertical; width: 100%; }
.try-row { display: flex; flex-wrap: wrap; gap: .5rem .9rem; align-items: center; font-size: .85rem; }
.try-row label { display: flex; gap: .4rem; align-items: center; }
.try-send { font: inherit; font-size: .85rem; font-weight: 600; padding: .4rem 1rem; border: 0; border-radius: 8px; background: var(--accent); color: #fff; cursor: pointer; }
.try-send:disabled { opacity: .6; cursor: default; }
.try-hint { font-size: .78rem; }
.try-out { border-top: 1px solid var(--border); padding-top: .6rem; }
.try-curl-head { display: flex; justify-content: space-between; align-items: center; font-size: .8rem; }
.try-curl pre { white-space: pre-wrap; word-break: break-all; margin-top: .2rem; }
.copy-btn { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--muted); cursor: pointer; transition: color .15s, border-color .15s, background .15s; }
.copy-btn:hover { color: var(--text); background: var(--surface-2); }
.copy-btn.done { color: var(--post); border-color: var(--post); background: color-mix(in oklab, var(--post) 12%, transparent); }
.copy-btn.fail { color: var(--delete); border-color: var(--delete); }
.try-res { margin: .4rem 0 .2rem; font-size: .85rem; }
@media (max-width: 760px) {
  body { grid-template-columns: 1fr; }
  aside { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--border); }
  main { padding: 1rem; }
  .op > summary .op-id { display: none; }
}
`;

const DOCS_JS = `// Halaman dokumentasi API Spec (gaya Swagger: endpoint terlipat per tag, bisa dicari).
// Spec dibaca dari server Prototyper sebagai JSON (${'/__prototyper/api-spec.json'}); halaman dimuat
// ulang otomatis saat openapi.yaml berubah. Setiap endpoint punya id tetap (op-<operationId>) agar
// komentar Prototyper tetap menempel dan bisa ditautkan langsung (#op-…).
const ID = navigator.language?.toLowerCase().startsWith('id');
const L = ID
  ? { params: 'Parameter', body: 'Body permintaan', responses: 'Respons', example: 'Contoh', required: 'wajib', schemas: 'Skema', other: 'Lainnya',
      none: 'Belum ada endpoint. Tambahkan di openapi.yaml.', noServer: 'Spec tidak bisa dimuat. Buka halaman ini lewat Prototyper (prototyper start <id>).',
      name: 'Nama', in: 'Di', type: 'Tipe', desc: 'Keterangan', deprecated: 'usang', search: 'Cari endpoint: path, ringkasan, operationId, tag…',
      openAll: 'Buka semua', closeAll: 'Tutup semua', count: (n, all) => (n === all ? all + ' endpoint' : n + ' dari ' + all + ' endpoint'),
      noMatch: 'Tidak ada endpoint yang cocok.', more: 'Selengkapnya', less: 'Ringkas', tags: 'Grup',
      try: 'Coba', cancel: 'Batal', send: 'Kirim', status: 'Status', statusDefault: 'bawaan (sukses)', exampleSel: 'Contoh', exampleDefault: 'bawaan',
      sending: 'Mengirim…', bodyInvalid: 'Body bukan JSON yang valid.', failed: 'Gagal', noBody: '(tanpa isi)', copy: 'Salin', copied: 'Tersalin!', copyFailed: 'Gagal menyalin',
      tryHint: (base) => 'Dikirim ke mock Prototyper di ' + base + '/…; tercatat di tab Mock API.' }
  : { params: 'Parameters', body: 'Request body', responses: 'Responses', example: 'Example', required: 'required', schemas: 'Schemas', other: 'Other',
      none: 'No endpoints yet. Add them to openapi.yaml.', noServer: 'The spec could not be loaded. Open this page through Prototyper (prototyper start <id>).',
      name: 'Name', in: 'In', type: 'Type', desc: 'Description', deprecated: 'deprecated', search: 'Search endpoints: path, summary, operationId, tag…',
      openAll: 'Expand all', closeAll: 'Collapse all', count: (n, all) => (n === all ? all + ' endpoints' : n + ' of ' + all + ' endpoints'),
      noMatch: 'No matching endpoints.', more: 'Show more', less: 'Show less', tags: 'Groups',
      try: 'Try it', cancel: 'Cancel', send: 'Send', status: 'Status', statusDefault: 'default (success)', exampleSel: 'Example', exampleDefault: 'default',
      sending: 'Sending…', bodyInvalid: 'The body is not valid JSON.', failed: 'Failed', noBody: '(no body)', copy: 'Copy', copied: 'Copied!', copyFailed: 'Copy failed',
      tryHint: (base) => 'Sent to the Prototyper mock at ' + base + '/…; logged in the Mock API tab.' };
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
// Markdown (description di OpenAPI berformat CommonMark) memakai renderer Web UI Prototyper.
let md = (s) => '<p>' + esc(s).replace(/\\n/g, '<br>') + '</p>';
try { md = (await import('/__prototyper/markdown.js')).renderMarkdown; } catch { /* Prototyper lama: teks biasa */ }
const mdBlock = (s) => (s ? '<div class="md">' + md(s) + '</div>' : '');
let spec = {};
/** Mock API Prototyper di server ini ({ basePath, delayMs }); null = mati atau Prototyper lama (tanpa tombol Coba). */
let MOCK = null;
/** Semua operasi (indeks dipakai tombol Coba). */
const ALL = [];

/** Ikuti $ref lokal (#/components/...). */
function deref(o) {
  let seen = 0;
  while (o && typeof o.$ref === 'string' && o.$ref.startsWith('#/') && seen++ < 20) {
    o = o.$ref.slice(2).split('/').reduce((x, k) => x?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], spec);
  }
  return o ?? {};
}
const refName = (o) => (o && typeof o.$ref === 'string' ? o.$ref.split('/').pop() : null);

function typeLabel(s) {
  const name = refName(s);
  if (name) return '<a class="type" href="#schema-' + esc(name) + '">' + esc(name) + '</a>';
  s = s ?? {};
  if (s.type === 'array') return 'array&lt;' + typeLabel(s.items) + '&gt;';
  for (const k of ['oneOf', 'anyOf']) if (Array.isArray(s[k])) return s[k].map(typeLabel).join(' | ');
  const t = Array.isArray(s.type) ? s.type.join(' | ') : s.type ?? (s.properties || s.allOf ? 'object' : 'any');
  return '<span class="type">' + esc(t) + (s.format ? ' <span class="muted">(' + esc(s.format) + ')</span>' : '') + '</span>';
}

/** Gabungkan allOf menjadi satu objek (properti + required). */
function flatten(s, depth = 0) {
  s = deref(s);
  if (!Array.isArray(s.allOf) || depth > 5) return s;
  const out = { type: 'object', properties: {}, required: [] };
  for (const part of s.allOf) {
    const p = flatten(part, depth + 1);
    Object.assign(out.properties, p.properties ?? {});
    out.required.push(...(p.required ?? []));
  }
  return out;
}

function schemaHtml(s, depth = 0) {
  const raw = s;
  s = flatten(s);
  if (s.type === 'array' && depth < 4) {
    const item = flatten(s.items);
    return '<div>' + typeLabel(raw) + '</div>' + (item.properties && !refName(s.items) ? '<div class="nested">' + schemaHtml(s.items, depth + 1) + '</div>' : '');
  }
  if (!s.properties) {
    return '<div>' + typeLabel(raw) + (s.enum ? ' <span class="enum">' + s.enum.map(esc).join(' · ') + '</span>' : '') + '</div>';
  }
  const req = new Set(s.required ?? []);
  const rows = Object.entries(s.properties).map(([k, v]) => {
    const d = flatten(v);
    const inner = !refName(v) && depth < 4 && (d.properties || (d.type === 'array' && flatten(d.items).properties && !refName(d.items)))
      ? '<div class="nested">' + schemaHtml(v, depth + 1) + '</div>' : '';
    const enumTxt = d.enum ? '<div class="enum">' + d.enum.map(esc).join(' · ') + '</div>' : '';
    return '<tr><td class="name">' + esc(k) + (req.has(k) ? ' <span class="req" title="' + L.required + '">*</span>' : '') + '</td><td>' + typeLabel(v) + enumTxt + inner + '</td><td>' + mdBlock(d.description) + '</td></tr>';
  });
  return (refName(raw) && depth === 0 ? '<div>' + typeLabel(raw) + '</div>' : '') + '<table class="t"><tr><th>' + L.name + '</th><th>' + L.type + '</th><th>' + L.desc + '</th></tr>' + rows.join('') + '</table>';
}

function exampleOf(media) {
  if (!media) return undefined;
  if (media.example !== undefined) return media.example;
  const ex = media.examples && Object.values(media.examples)[0];
  if (ex) return deref(ex).value;
  return deref(media.schema).example;
}

function contentHtml(content) {
  const [type, media] = Object.entries(content ?? {})[0] ?? [];
  if (!media) return '';
  const ex = exampleOf(media);
  return '<div class="muted">' + esc(type) + '</div>' + (media.schema ? schemaHtml(media.schema) : '') +
    (ex !== undefined ? '<h4>' + L.example + '</h4><pre>' + esc(JSON.stringify(ex, null, 2)) + '</pre>' : '');
}

const opAnchor = (op, method, path) => 'op-' + (op.operationId ?? method + path.replace(/[^a-z0-9]+/gi, '-'));

function opHtml(o) {
  const { path, method, op, shared, tag } = o;
  const params = [...(shared ?? []), ...(op.parameters ?? [])].map(deref);
  const paramRows = params.map((p) => '<tr><td class="name">' + esc(p.name) + (p.required ? ' <span class="req">*</span>' : '') + '</td><td>' + esc(p.in) + '</td><td>' + typeLabel(p.schema) + '</td><td>' + mdBlock(p.description) + '</td></tr>').join('');
  const body = op.requestBody ? deref(op.requestBody) : null;
  const responses = Object.entries(op.responses ?? {}).map(([code, r]) => {
    r = deref(r);
    const cls = /^2/.test(code) ? ' ok' : /^[45]/.test(code) ? ' err' : '';
    return '<div class="resp"><span class="code' + cls + '">' + esc(code) + '</span> ' + esc(r.description ?? '') + contentHtml(r.content) + '</div>';
  }).join('');
  const search = [method, path, op.summary, op.operationId, tag, ...(op.tags ?? [])].join(' ').toLowerCase();
  return '<details class="op ' + method + (op.deprecated ? ' deprecated' : '') + '" id="' + esc(opAnchor(op, method, path)) + '" data-search="' + esc(search) + '">' +
    '<summary><span class="m">' + method.toUpperCase() + '</span><code class="path">' + esc(path) + '</code><span class="sum">' + esc(op.summary ?? '') +
    (op.deprecated ? ' <span class="muted">(' + L.deprecated + ')</span>' : '') + '</span>' + (op.operationId ? '<code class="op-id">' + esc(op.operationId) + '</code>' : '') + '</summary>' +
    '<div class="op-body">' + mdBlock(op.description) +
    (MOCK ? '<div class="try"><button type="button" class="try-btn" data-try="' + o.i + '" aria-expanded="false">▶ ' + L.try + '</button><div class="try-box" hidden></div></div>' : '') +
    (paramRows ? '<h4>' + L.params + '</h4><table class="t"><tr><th>' + L.name + '</th><th>' + L.in + '</th><th>' + L.type + '</th><th>' + L.desc + '</th></tr>' + paramRows + '</table>' : '') +
    (body ? '<h4>' + L.body + (body.required ? ' <span class="req">*</span>' : '') + '</h4>' + mdBlock(body.description) + contentHtml(body.content) : '') +
    (responses ? '<h4>' + L.responses + '</h4>' + responses : '') +
    '</div></details>';
}

function render() {
  const info = spec.info ?? {};
  document.title = (info.title ?? 'API') + ' — API';
  const groups = new Map((spec.tags ?? []).map((t) => [t.name, { tag: t, ops: [] }]));
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
      const op = item?.[method];
      if (!op) continue;
      const tag = op.tags?.[0] ?? L.other;
      if (!groups.has(tag)) groups.set(tag, { tag: { name: tag }, ops: [] });
      const o = { path, method, op, shared: item.parameters, tag };
      o.i = ALL.push(o) - 1;
      groups.get(tag).ops.push(o);
    }
  }
  const used = [...groups.values()].filter((g) => g.ops.length);
  const total = used.reduce((n, g) => n + g.ops.length, 0);
  const schemas = Object.keys(spec.components?.schemas ?? {});
  document.querySelector('#nav').innerHTML = (used.length ? '<h2>' + L.tags + '</h2>' : '') +
    used.map((g) => '<a href="#tag-' + esc(slug(g.tag.name)) + '" data-tag="' + esc(slug(g.tag.name)) + '">' + esc(g.tag.name) + '<small>' + g.ops.length + '</small></a>').join('') +
    (schemas.length ? '<h2>' + L.schemas + '</h2><a href="#schemas">' + L.schemas + '<small>' + schemas.length + '</small></a>' : '');
  const desc = info.description ?? '';
  document.querySelector('#doc').innerHTML =
    '<header class="intro"><h1>' + esc(info.title ?? 'API') + '</h1><p class="muted">OpenAPI ' + esc(spec.openapi ?? '?') + (info.version ? ' · v' + esc(info.version) : '') +
    (spec.servers?.length ? ' · ' + spec.servers.map((s) => '<code>' + esc(s.url) + '</code>').join(', ') : '') + '</p>' +
    mdBlock(desc) + (desc.split('\\n').length > 8 ? '<button type="button" class="link-btn" id="more">' + L.more + '</button>' : '') + '</header>' +
    (total ? '<div class="toolbar"><input id="q" type="search" placeholder="' + esc(L.search) + '" autocomplete="off"><span class="count muted" id="count">' + L.count(total, total) + '</span>' +
      '<button type="button" id="open-all">' + L.openAll + '</button><button type="button" id="close-all">' + L.closeAll + '</button></div>' : '<p class="muted">' + L.none + '</p>') +
    '<p class="muted empty" id="no-match" hidden>' + L.noMatch + '</p>' +
    used.map((g) => '<details class="tag" id="tag-' + esc(slug(g.tag.name)) + '" open><summary><h2>' + esc(g.tag.name) + '</h2><span class="muted">' + g.ops.length + '</span>' +
      (g.tag.description ? '<span class="desc">' + esc(g.tag.description) + '</span>' : '') + '</summary>' + g.ops.map(opHtml).join('') + '</details>').join('') +
    (schemas.length ? '<details class="tag" id="schemas"><summary><h2>' + L.schemas + '</h2><span class="muted">' + schemas.length + '</span></summary>' +
      schemas.map((n) => '<details class="op schema" id="schema-' + esc(n) + '"><summary><code class="path">' + esc(n) + '</code>' +
        '<span class="sum muted">' + esc(spec.components.schemas[n]?.description ?? '') + '</span></summary><div class="op-body">' + schemaHtml(spec.components.schemas[n]) + '</div></details>').join('') + '</details>' : '');
  wire(total);
  openHash();
}

/** Buka <details> target hash (dan pembungkusnya), lalu gulir ke sana. */
function openHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const el = id && document.getElementById(id);
  if (!el) return;
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
  el.scrollIntoView({ block: 'start' });
  setActive(el.closest('.tag')?.id, true);
}

// ---------- Grup aktif di sidebar ----------
// Ditandai dari posisi gulir (bagian yang judulnya sudah melewati toolbar), dari klik grup, dan dari
// endpoint yang dibuka/difokuskan. Setelah klik/lompatan, penanda dikunci sebentar agar event gulir
// akibat lompatan itu tidak memindahkannya ke grup sebelumnya (grup pendek di dasar halaman).
let activeSec = null;
let holdUntil = 0;

function setActive(id, hold) {
  if (hold) holdUntil = performance.now() + 700;
  if (!id || id === activeSec) return;
  activeSec = id;
  for (const a of document.querySelectorAll('#nav a.active')) {
    a.classList.remove('active');
    a.removeAttribute('aria-current');
  }
  const a = document.querySelector('#nav a[href="#' + CSS.escape(id) + '"]');
  if (!a) return;
  a.classList.add('active');
  a.setAttribute('aria-current', 'location');
  // Sidebar panjang: pastikan grup aktif terlihat (hanya bila sidebar bisa digulir sendiri).
  const nav = document.querySelector('#nav');
  if (nav.scrollHeight > nav.clientHeight + 1 && getComputedStyle(nav).position === 'sticky') {
    const top = a.offsetTop - nav.scrollTop;
    if (top < 40 || top > nav.clientHeight - 40) nav.scrollTop = a.offsetTop - nav.clientHeight / 2;
  }
}

function spy() {
  if (performance.now() < holdUntil) return;
  const secs = [...document.querySelectorAll('#doc > details.tag:not([hidden])')];
  if (!secs.length) return;
  const line = (document.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? 0) + 8;
  let cur = secs[0];
  // Di dasar halaman, grup pendek terakhir tidak pernah mencapai toolbar: pakai batas tengah layar.
  const atBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const limit = atBottom ? Math.max(line, innerHeight / 2) : line;
  for (const s of secs) {
    if (s.getBoundingClientRect().top <= limit) cur = s;
    else break;
  }
  setActive(cur.id);
}

// ---------- Coba (mock Prototyper) ----------
function sampleOf(p) {
  const s = deref(p.schema);
  const v = p.example ?? s.example ?? s.default ?? (Array.isArray(s.enum) ? s.enum[0] : undefined);
  return v === undefined ? '' : String(v);
}

/** Form Coba untuk satu operasi: parameter path & query, body JSON (terisi contoh), status & contoh mock. */
function tryForm(o) {
  const { path, method, op, shared } = o;
  const params = [...(shared ?? []), ...(op.parameters ?? [])].map(deref).filter((p) => p.in === 'path' || p.in === 'query');
  for (const m of path.matchAll(/\\{([^}]+)\\}/g)) {
    if (!params.some((p) => p.in === 'path' && p.name === m[1])) params.unshift({ name: m[1], in: 'path', required: true });
  }
  const fields = params.map((p) => '<label class="try-f"><span>' + esc(p.name) + (p.required ? ' <span class="req">*</span>' : '') +
    ' <small class="muted">' + esc(p.in) + '</small></span><input name="' + esc(p.in + ':' + p.name) + '" value="' +
    esc(p.in === 'path' ? sampleOf(p) || '1' : p.required ? sampleOf(p) : '') + '" placeholder="' + esc(sampleOf(p)) + '"' +
    (p.in === 'path' || p.required ? ' required' : '') + ' autocomplete="off"></label>').join('');
  const body = op.requestBody ? deref(op.requestBody) : null;
  const media = body ? Object.values(body.content ?? {})[0] : null;
  const ex = media ? exampleOf(media) : undefined;
  const codes = Object.keys(op.responses ?? {}).filter((c) => /^\\d{3}$/.test(c));
  const names = new Set();
  for (const r of Object.values(op.responses ?? {})) {
    for (const m of Object.values(deref(r).content ?? {})) for (const k of Object.keys(m?.examples ?? {})) names.add(k);
  }
  return '<form class="try-form" data-i="' + o.i + '">' + (fields ? '<div class="try-grid">' + fields + '</div>' : '') +
    (body ? '<label class="try-f"><span>' + L.body + '</span><textarea name="body" rows="7" spellcheck="false">' +
      esc(ex === undefined ? '' : JSON.stringify(ex, null, 2)) + '</textarea></label>' : '') +
    '<div class="try-row"><label>' + L.status + ' <select name="code"><option value="">' + L.statusDefault + '</option>' +
    codes.map((c) => '<option>' + esc(c) + '</option>').join('') + '</select></label>' +
    (names.size ? '<label>' + L.exampleSel + ' <select name="example"><option value="">' + L.exampleDefault + '</option>' +
      [...names].map((n) => '<option>' + esc(n) + '</option>').join('') + '</select></label>' : '') +
    '<button type="submit" class="try-send">' + L.send + '</button><span class="muted try-hint">' + esc(L.tryHint(MOCK.basePath)) + '</span></div>' +
    '<div class="try-out" hidden></div></form>';
}

/** Perintah curl (shell POSIX: bash, Git Bash, WSL, macOS) yang sama dengan request yang dikirim. */
function curlOf(method, url, headers, body) {
  const sh = (s) => "'" + String(s).replace(/'/g, "'\\\\''") + "'";
  const parts = ['curl' + (method === 'GET' ? '' : ' -X ' + method) + ' ' + sh(new URL(url, location.href).href)];
  for (const [k, v] of Object.entries(headers)) parts.push('-H ' + sh(k + ': ' + v));
  if (body !== undefined) parts.push('--data ' + sh(body));
  return parts.join(' \\\\\\n  ');
}

const ICON = {
  copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
  done: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  fail: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

/** Tombol salin: 'copy' | 'done' (centang hijau) | 'fail' (silang merah). */
function setCopyIcon(b, state) {
  b.innerHTML = ICON[state];
  b.classList.toggle('done', state === 'done');
  b.classList.toggle('fail', state === 'fail');
  const label = state === 'done' ? L.copied : state === 'fail' ? L.copyFailed : L.copy;
  b.title = label;
  b.setAttribute('aria-label', label);
}

/**
 * Salin ke clipboard. navigator.clipboard hanya ada di konteks aman (https/localhost); halaman yang
 * dibuka lewat IP LAN (http://192.168…) memakai cara lama (textarea + execCommand).
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* coba cara lama */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    /* tidak didukung */
  }
  ta.remove();
  return ok;
}

function showTry(f, html) {
  const out = f.querySelector('.try-out');
  out.hidden = false;
  out.innerHTML = html;
}

async function sendTry(f) {
  const o = ALL[Number(f.dataset.i)];
  const fd = new FormData(f);
  let url = o.path;
  const qs = new URLSearchParams();
  for (const [k, v] of fd) {
    const at = k.indexOf(':');
    if (at < 0) continue;
    const where = k.slice(0, at);
    const name = k.slice(at + 1);
    const val = String(v).trim();
    if (where === 'path') url = url.split('{' + name + '}').join(val ? encodeURIComponent(val) : '{' + name + '}');
    else if (where === 'query' && val) qs.append(name, val);
  }
  const headers = { Accept: 'application/json' };
  const prefer = [];
  if (fd.get('code')) prefer.push('code=' + fd.get('code'));
  if (fd.get('example')) prefer.push('example=' + fd.get('example'));
  if (prefer.length) headers.Prefer = prefer.join(', ');
  let body;
  const raw = String(fd.get('body') ?? '').trim();
  if (raw) {
    try {
      JSON.parse(raw);
    } catch {
      return showTry(f, '<div class="error">' + esc(L.bodyInvalid) + '</div>');
    }
    body = raw;
    headers['Content-Type'] = 'application/json';
  }
  const method = o.method.toUpperCase();
  const full = MOCK.basePath + url + (qs.size ? '?' + qs : '');
  const btn = f.querySelector('.try-send');
  btn.disabled = true;
  showTry(f, '<p class="muted">' + L.sending + '</p>');
  const t0 = performance.now();
  try {
    const res = await fetch(full, { method, headers, body, cache: 'no-store' });
    const text = await res.text();
    const ms = Math.round(performance.now() - t0);
    let pretty = text;
    try {
      pretty = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      /* bukan JSON */
    }
    const exName = res.headers.get('x-prototyper-example');
    const info = [res.headers.get('x-prototyper-operation'), exName && exName !== 'example' ? (exName === 'schema' ? 'schema' : 'example=' + decodeURIComponent(exName)) : ''].filter(Boolean).join(' · ');
    showTry(f, '<div class="try-curl"><div class="try-curl-head"><span class="muted">curl</span><button type="button" class="copy-btn" data-copy-curl title="' + L.copy + '" aria-label="' + L.copy + '">' + ICON.copy + '</button></div>' +
      '<pre>' + esc(curlOf(method, full, headers, body)) + '</pre></div>' +
      '<div class="try-res"><span class="code ' + (res.ok ? 'ok' : 'err') + '">' + res.status + '</span> <span class="muted">' + ms + ' ms' + (info ? ' · ' + esc(info) : '') + '</span></div>' +
      (text ? '<pre>' + esc(pretty) + '</pre>' : '<p class="muted">' + L.noBody + '</p>'));
  } catch (err) {
    showTry(f, '<div class="error">' + esc(L.failed + ': ' + err.message) + '</div>');
  } finally {
    btn.disabled = false;
  }
}

function wire(total) {
  const ops = [...document.querySelectorAll('.op:not(.schema)')];
  const q = document.querySelector('#q');
  q?.addEventListener('input', () => {
    const terms = q.value.toLowerCase().split(/\\s+/).filter(Boolean);
    let shown = 0;
    for (const op of ops) {
      const hit = terms.every((t) => op.dataset.search.includes(t));
      op.hidden = !hit;
      if (hit) shown++;
    }
    for (const tag of document.querySelectorAll('.tag:not(#schemas)')) tag.hidden = !tag.querySelector('.op:not([hidden])');
    document.querySelector('#count').textContent = L.count(shown, total);
    document.querySelector('#no-match').hidden = shown > 0;
    holdUntil = 0;
    spy();
  });
  let bulk = false; // Buka/Tutup semua tidak mengubah hash
  const all = (open) => {
    bulk = true;
    for (const d of document.querySelectorAll('.tag:not(#schemas)')) d.open = true;
    for (const op of ops) if (!op.hidden) op.open = open;
    setTimeout(() => { bulk = false; });
  };
  document.querySelector('#open-all')?.addEventListener('click', () => all(true));
  document.querySelector('#close-all')?.addEventListener('click', () => all(false));
  document.querySelector('#more')?.addEventListener('click', (e) => {
    const box = document.querySelector('.intro');
    box.classList.toggle('open');
    e.currentTarget.textContent = box.classList.contains('open') ? L.less : L.more;
  });
  // Tautan langsung: endpoint yang dibuka menjadi #op-… (bukan #/…, jadi tetap halaman "/" bagi komentar).
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!bulk && d instanceof HTMLDetailsElement && d.open && d.classList.contains('op')) {
      history.replaceState(null, '', '#' + d.id);
      setActive(d.closest('.tag')?.id);
    }
  }, true);
  // Fokus di sebuah endpoint (mis. mengetik di form Coba) = grupnya aktif.
  document.addEventListener('focusin', (e) => {
    const tag = e.target.closest?.('#doc > details.tag');
    if (tag) setActive(tag.id);
  });
  let ticking = false;
  addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      spy();
    });
  }, { passive: true });
  addEventListener('hashchange', openHash);
  // Coba: form dibuat saat pertama dibuka (halaman tetap ringan untuk spec besar).
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-try]');
    if (!b) return;
    const box = b.nextElementSibling;
    if (!box.dataset.ready) {
      box.innerHTML = tryForm(ALL[Number(b.dataset.try)]);
      box.dataset.ready = '1';
    }
    box.hidden = !box.hidden;
    b.classList.toggle('on', !box.hidden);
    // Terbuka: tombol menjadi Batal (menutup form); tertutup: kembali ke Coba.
    b.textContent = box.hidden ? '▶ ' + L.try : '✕ ' + L.cancel;
    b.setAttribute('aria-expanded', String(!box.hidden));
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy-curl]');
    if (!b) return;
    const text = b.closest('.try-curl').querySelector('pre').textContent;
    copyText(text).then((ok) => {
      // Ikon salin → centang (berhasil) / silang (gagal), lalu kembali.
      setCopyIcon(b, ok ? 'done' : 'fail');
      clearTimeout(b._t);
      b._t = setTimeout(() => setCopyIcon(b, 'copy'), 2000);
    });
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form.try-form');
    if (!f) return;
    e.preventDefault();
    sendTry(f);
  });
  document.querySelector('#nav').addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    if (a.dataset.tag) document.getElementById('tag-' + a.dataset.tag).open = true;
    setActive(a.getAttribute('href').slice(1), true);
  });
  spy();
}

try {
  const info = await fetch('/__prototyper/api-mock.json', { cache: 'no-store' });
  if (info.ok) MOCK = await info.json();
} catch {
  /* mock mati atau Prototyper lama: tanpa tombol Coba */
}
try {
  const res = await fetch('/__prototyper/api-spec.json', { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message ?? L.noServer);
  spec = body;
  render();
} catch (err) {
  document.querySelector('#doc').innerHTML = '<div class="error">' + esc(err.message || L.noServer) + '</div>';
}
`;

export function apiSpecTemplateFiles(name: string): Record<string, string> {
  return {
    'openapi.yaml': openapiYaml(name),
    'index.html': indexHtml(name),
    'docs.css': DOCS_CSS,
    'docs.js': DOCS_JS,
  };
}

/** Catatan template untuk AGENTS.md awal API Spec. */
export const SPEC_TEMPLATE_NOTES = [
  '- Ini **API Spec** (kontrak API, OpenAPI 3.1), bukan prototype fitur. Sumber kebenarannya `openapi.yaml`; lokasinya di `apiSpec.file` pada `prototyper.json`.',
  '- `index.html`, `docs.css`, dan `docs.js` hanya halaman dokumentasi yang merender spec, dan tidak disalin ke prototype pemakai. Endpoint baru tampil otomatis tanpa mengedit halaman.',
];
