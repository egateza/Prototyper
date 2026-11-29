# Roadmap Prototyper

> Catatan rencana kerja setelah v0.1. Untuk arsitektur yang sudah berjalan lihat [`DESIGN.md`](DESIGN.md).
> Terakhir diperbarui: 25 November 2026 (versi 0.4.2).

## Sudah selesai

- [x] M0–M6 (DESIGN.md §13): manifest, registry, runtime static/command, log, HTTP API, CLI, Web UI, mode LAN
- [x] Web UI layout **Workspace** (DESIGN.md §10a): sidebar berkelompok + pencarian, pratinjau `<iframe>`, log live, palet perintah `Ctrl+K`, tema
- [x] Mendaftarkan folder tanpa `prototyper.json` lewat Web UI (deteksi → editor → Simpan & Daftarkan)
- [x] **#1 `prototyper new`**: template `static` / `vite-vanilla` / `vite-react`, `--from <file.html>`, `AGENTS.md` awal, `PROTOTYPER_WORKSPACE`, API `POST /api/prototypes/new`, dialog **Baru** di Web UI
- [x] **#2 Kelengkapan Web UI**: tombol **Install**, editor manifest (`PUT /api/prototypes/:id/manifest`), tombol **Matikan Prototyper**, `prototyper add` mendeteksi manifest otomatis
- [x] **#3 Komentar, tahap 1**: komentar per halaman di `.prototyper/comments.json`, API, CLI `prototyper comments`, panel di Web UI, badge di sidebar (DESIGN.md §10b)
- [x] **#3 Pertanyaan berpilihan**: `comments ask --option … [--multi]` tampil sebagai radio/checkbox; pertanyaan balik; label giliran Menunggu Anda/agent; `--waiting agent`
- [x] **#3 Komentar, tahap 2 — klik/blok elemen (static)**: tombol Komentari di pratinjau, anchor (selector + teks + quote), halaman otomatis, pin bernomor, fokus ke elemen; `static.inject: false` untuk mematikan (DESIGN.md §10c)
- [x] **#3 Komentar, tahap 3 — konteks komentar** (0.3.10, DESIGN.md §10d): `DECISIONS.md`, `comments context`, snapshot `anchor.html`, arsip otomatis
- [x] **Lampiran gambar** di komentar, balasan, dan pesan ke agent (0.4.0)
- [x] **Petunjuk agent otomatis**: blok bertanda di `AGENTS.md` + `CLAUDE.md` (`@AGENTS.md`) saat didaftarkan; `prototyper agents sync`; opt-out `agent.syncInstructions: false` (DESIGN.md §10e)
- [x] **#4 Agent dari Web UI**: Kerjakan dengan Claude (`claude -p`, izin terbatas, shim `prototyper`, log live, Stop, batas waktu), tombol per komentar, pratinjau static di-refresh setelah selesai (DESIGN.md §10f)
- [x] **#4 Multi-agent**: deteksi agent lokal (`prototyper agents list`, dialog Agent lokal, `PROTOTYPER_AGENT_BIN_<ID>`), pilihan agent saat Kerjakan; Codex teruji (codex-cli 0.169); preset Gemini/Copilot eksperimental
- [x] **#4 Lanjut sesi Claude** (`--resume`, 0.3.11)
- [x] **Checkpoint run agent + Batalkan**: snapshot sebelum/sesudah run di repo git bayangan, tombol Batalkan (N file), deteksi bentrok (0.3.9, DESIGN.md §10f)
- [x] **Live-reload static**: `fs.watch` → SSE → `embed.js` memuat ulang halaman (CSS diganti tanpa muat ulang); `static.liveReload: false` untuk mematikan (0.3.8, DESIGN.md §7)
- [x] **#5 Distribusi**: biner tunggal Node SEA (`src/boot/sea.ts`), portable, paket npm (`npm run release`, docs/RELEASE.md); installer MSI (0.3.0)
- [x] **Tray Windows** (0.2.0, DESIGN.md §10g): popup + menu, pembaruan dari tray, Run key; daftar ringkas 5 per halaman + label Prototype/Desain sistem (0.4.1)
- [x] **Pembaruan**: paket aplikasi kecil tanpa ganti exe (0.3.0), pembaruan Web UI tanpa restart (0.3.3), `prototyper update` dari CLI, halaman **Yang baru**
- [x] **Desain sistem** (0.4.0, DESIGN.md §10h): template `design-system`, `ds use/sync/detach/local`, sebarkan ke semua pemakai
- [x] **LAN per prototype** (`prototyper lan <id> on|off`) dan mode LAN dari tray (0.3.11–0.4.0)
- [x] **Edit dari HP** (0.4.0): pairing perangkat dengan QR (`src/core/devices.ts`), hak akses per request (`src/server/access.ts`), tampilan mobile
- [x] **Dialog pilih file/folder OS** untuk tombol **Pilih…** (0.4.0)
- [x] **Ekspor halaman** ke PNG/JPG/PDF lewat Chromium headless (`prototyper export`, 0.4.1)
- [x] **#6 API Spec** tahap A–D (DESIGN.md §10i): spec OpenAPI bersama + salinan di pemakai, mock server + `api/client.js`, celah & usulan dua arah (validasi body bersarang, mock sementara dari usulan), salinan yang diubah di pemakai, dan dampak perubahan spec ke pemakai yang terdampak (diff, komentar otomatis, `api sync --dry-run`, versi salinan)
- [x] Tes jalan di Windows lewat `scripts/vitest.mjs` (normalisasi huruf drive)
- [x] Commit baseline

## Perlu diverifikasi (oleh Ega, di Windows)

- [x] `npm install`, `npm run typecheck`, dan `npm test` lolos di Windows (Node 24.16)
- [x] `prototyper shutdown` dengan prototype Vite yang berjalan tidak meninggalkan `node.exe`, dan portnya dilepas
- [x] Run Claude Code sungguhan dari Web UI (manual)
- [x] Preset Codex diuji dengan codex-cli 0.169 (login ChatGPT) → `tested`
- [x] Stop/restart satu prototype command dari Web UI tidak meninggalkan `node.exe` (diuji 23 Nov 2026 dengan exe terpasang + Vite: rantai `cmd → npm → cmd → vite` mati semua, port lepas)
- [x] Stop run agent dari Web UI tidak meninggalkan proses `claude`/`node.exe` (diuji 23 Nov 2026 dengan Claude Code: `claude.exe` + `conhost.exe` mati, status `stopped`)
- [x] Akses dari HP lewat LAN dan pairing (izin Windows Firewall untuk port 4000 dan 4100–4199). Diuji 23 Nov 2026 dari Android; jaringan laptop berprofil Public, aturan `prototyper.exe` dibuat Windows hanya untuk Public. Dari HP juga diuji: komentar, Kerjakan + Batalkan agent, start/stop prototype, dan operasi khusus komputer ditolak
- [ ] Preset Gemini CLI / Copilot CLI dengan agent aslinya → tandai `tested` di `PRESETS`
- [x] API Spec tahap D di Web UI: dialog pratinjau dampak saat **Sebarkan**/**Sinkronkan**, toast komentar yang dibuat, chip ⇄ pada komentar `specChange`, dan versi `vA → vB` di baris API Spec pemakai (diuji 30 Nov 2026 di Brave headless lewat CDP)
- [x] Mock sementara dari usulan di Web UI: kolom **Potongan spec + contoh data** di dialog Ajukan, tanda "mock sementara" di daftar usulan, "usulan cN (sementara)" di log Mock API, lalu usulan ditutup → komentar hasil di peminta dan mock kembali 404 (diuji 30 Nov 2026; ditemukan & diperbaiki: potongan spec ikut diratakan di "Permintaan" komentar hasil, dan header panel komentar melebarkan kolom kanan bila ada ≥ 2 komentar)
- [ ] Agent sungguhan mengerjakan komentar `specChange` di prototype pemakai (menyesuaikan kode setelah field dihapus/tipe berubah)

## Rencana

Urutan yang disarankan:

1. Verifikasi yang tersisa di atas.
2. **MCP server**.
3. **#6 API Spec**: tahap A–D selesai, termasuk **Ajukan perubahan ini ke spec**, validasi body bersarang, dan mock sementara dari usulan (mock untuk mode command ditunda); berikutnya butir "Nanti".
4. Lanjutan #3 dan #4 (daftar di bawah), sesuai kebutuhan.

### #1 Membuat prototype baru

Dasar selesai. Belum:

- Template TypeScript (`vite-react-ts`) bila dibutuhkan.
- Impor beberapa file (HTML + aset, atau `.zip`) sekaligus. Saat ini hanya satu file HTML.

### #3 Komentar pada prototype

Tahap 1–3 selesai untuk mode static. Belum:

- Komentar elemen di mode **command**: butuh reverse proxy di depan dev server (risiko bentrok dengan HMR/WebSocket), atau tag skrip manual ke `http://localhost:4000/...`. Ditunda.
- Selector bisa usang bila struktur halaman berubah: pertimbangkan beberapa kandidat selector atau posisi relatif.
- Jejak git (trailer `Prototyper-Comment: c12`).
- `prototyper comments search` dan `prototyper decisions compact`.
- Tampilkan komentar arsip di Web UI (filter "Semua" saat ini hanya komentar di `comments.json`).

### #4 Agent dari Web UI

Dasar selesai (Claude dan Codex teruji, Gemini/Copilot eksperimental). Belum:

- Lanjut sesi untuk Codex (`codex exec resume`) bila sudah diuji. Saat ini hanya Claude.
- Parsing output JSON Codex (`--json`) agar log lebih rapi.
- Agent kustom lewat perintah bebas (bukan hanya preset).
- `prototyper comments wait` untuk sesi agent interaktif di terminal (menunggu sampai ada komentar `--waiting agent`).
- Sengaja **tidak**: menjalankan agent otomatis saat ada komentar baru atau saat pengguna menjawab. Agent tetap berjalan atas permintaan.

### MCP server

- Di atas HTTP API yang sama (prototype + komentar + run agent), untuk agent tanpa akses shell (mis. Claude Desktop); termasuk tool `get_comment_context`.

### #6 API Spec

Kontrak API (OpenAPI) yang dipakai bersama beberapa prototype, dengan pola yang sama seperti desain sistem (DESIGN.md §10h). Hubungannya **dua arah**: prototype mengikuti spec, dan kebutuhan prototype bisa diajukan kembali ke spec. Rancangan rinci akan masuk DESIGN.md §10i.

| | Desain sistem | API Spec |
|---|---|---|
| Sumber | `new <id> -t design-system` | `new <id> -t api-spec` → `openapi.yaml` + halaman dokumentasi sebagai pratinjau |
| Manifest sumber | `designSystem.source: true`, `files` | `apiSpec.source: true`, `file` (default `openapi.yaml`) |
| Manifest pemakai | `designSystem.use`, `dir` | `apiSpec.use`, `dir` (default `api`) |
| Punya sendiri | `designSystem.local` | `apiSpec.local` (spec yang sudah ada di folder prototype) |
| CLI | `ds use/sync/detach/local/list` | `api use/sync/detach/local/list` |
| Folder spec baru | `PROTOTYPER_DS_WORKSPACE` | `PROTOTYPER_API_WORKSPACE` (`<HOME>/api-specs`) |

Keputusan awal (bisa diubah sebelum tahap A dimulai):

- Format **OpenAPI 3.1** (YAML/JSON) saja; GraphQL tidak dalam cakupan. Dependensi baru: `yaml`.
- MVP: satu prototype memakai **satu** spec (`apiSpec.use: "<id>"`), sama dengan desain sistem. Bila perlu beberapa spec, `use` bisa diperluas menerima array (subfolder per spec `api/<spec-id>/`) tanpa merusak manifest lama.
- Pratinjau spec = halaman dokumentasi buatan sendiri (offline, mode static) agar komentar elemen tetap jalan; bukan Swagger UI/Redoc dari CDN. Spec dibaca lewat `/__prototyper/api-spec.json` di server static (YAML diparse di server).
- Salinan, bukan tautan (sama seperti desain sistem): prototype tetap mandiri dan bisa di-commit.

#### Tahap A — Dasar: spec bersama (spec → prototype) — selesai (MVP)

- [x] Skema manifest `apiSpec` (`source` / `use` / `local` saling eksklusif) + `npm run schema`
- [x] `src/core/apispec.ts`: baca & validasi spec (struktur dasar OpenAPI 3.x), daftar operasi, salin ke pemakai, status per pemakai (`ok` / `outdated` / `missing` / `source-missing`)
- [x] Template `api-spec` (`src/core/apispectemplate.ts`): contoh `openapi.yaml` (mis. produk & transaksi sembako) + `index.html` dokumentasi yang merender spec
- [x] CLI `prototyper api list|show|use|sync|status|local|detach` (`src/cli/apispec.ts`), `new … --api-spec <id>`
- [x] Route: `GET /api-specs`, `GET|PUT|DELETE /prototypes/:id/api-spec`, `GET …/api-spec/candidates`, `POST …/api-spec/sync`
- [x] Blok petunjuk di `AGENTS.md` pemakai (`agentfiles.ts`): pakai endpoint & field dari `api/`, jangan mengarang; kebutuhan baru diajukan dengan `api propose` (tahap C; mengubah spec langsung hanya bila pengguna meminta). Blok di spec: cara mengubah spec, menyebarkannya, dan menangani usulan
- [x] Web UI: label **API Spec** di sidebar & tray, panel spec (daftar endpoint, pemakai, status, tombol Sinkronkan), pilihan spec di dialog **Baru**
- [x] i18n (id + en) untuk semua teks, tes core + route + CLI, `examples/sembako-api`
- [x] DESIGN.md §10i
- [ ] Entri `web/whatsnew.json` untuk API Spec (tahap A–D), saat naik versi

#### Tahap B — Mock server (prototype terasa "hidup") — selesai untuk mode static

- [x] Prototype static yang punya spec (API Spec, pemakai, atau spec sendiri) melayani `/__api/*` dari `example`/`examples` di spec (same origin, tanpa CORS); cocokkan path + method (path literal menang atas parameter; 404/405 bila tidak cocok), pilih contoh lewat header `Prefer: example=<nama>` atau query `?__example=`; tanpa contoh, isi dibuat dari schema
- [x] Status selain 200 untuk menguji tampilan error/kosong (`Prefer: code=404` / `?__code=`), jeda (`delay=`)
- [x] Opsi manifest `apiSpec.mock` (default aktif; `false`, atau `{ "basePath": "/__api", "delayMs": 0 }`)
- [x] Generate `api/client.js` saat `api use`/`api sync` (fungsi fetch per `operationId`, ke base path mock, opsi `{ example, code, delay }`, `setBaseUrl`, `ApiError`) + JSDoc typedef dari schema; client yang berbeda = salinan `outdated`
- [x] Log request mock (memori daemon): tab **Mock API** di samping log proses di Web UI (SSE), `prototyper api mock <id> [--clear]`, `GET /api/prototypes/:id/mock[/stream]`; request yang tidak cocok spec ditandai (dasar deteksi celah tahap C)
- [x] Tombol **Coba** di halaman docs API Spec (kirim ke mock, pilih status/contoh) + pesan 404 mock menyebut id dan endpoint termirip
- [x] Petunjuk agent: pemakai memakai `api/client.js`, cara menguji error/kosong/memuat lewat mock
- [ ] Mode command (Vite): mock di port sendiri dari rentang prototype + petunjuk `server.proxy`; ditunda (client.js tetap dibuat, arahkan dengan `setBaseUrl`)

#### Tahap C — Dua arah: kebutuhan prototype → spec — selesai

- [x] **Deteksi celah** (`src/core/apigaps.ts`): mock mencatat request yang tidak cocok dengan spec (endpoint/method tidak ada, parameter query atau field body yang tak dikenal, termasuk bersarang) ke `.prototyper/api-gaps.json` pemakai/spec sendiri, digabung per jenis + method + path (segmen mirip id → `{id}`); `prototyper api gaps <spec|prototype> [gap] [--ignore|--reopen|--clear] --json`; badge di panel spec, log mock menandai field/parameter tak dikenal. Request dari tombol **Coba** di API Spec sendiri tidak dicatat
- [x] **Usulan** (`src/core/apiproposals.ts`): `prototyper api propose <prototype> "butuh …" [--endpoint "GET /…"] [--operation <operationId>] [--gap <n>]` (API Spec diambil dari `apiSpec.use` peminta) → komentar di API Spec dengan field `proposal` (`from`, `method`, `path`, `operationId`, `gap`), giliran agent, menempel ke elemen docs `#op-<operationId>` bila operasinya sudah ada; tombol **Ajukan ke spec** + baris **Usulan API** (usulan & celah) di Web UI; `prototyper api proposals <id>`
- [x] Keputusan atas usulan tercatat di `DECISIONS.md` spec (alur komentar yang ada); saat ditutup, prototype peminta otomatis mendapat komentar `proposalResult` giliran agent (`api sync` + sesuaikan tampilan; ditutup lagi = balasan di komentar yang sama) dan celahnya `resolved`. Balasan terlihat dari peminta lewat `api proposals` / baris Usulan API
- [x] `comments context` (CLI & route) menyertakan `spec`: operasi yang dirujuk komentar (usulan, operationId/path di teks atau balasan, elemen docs), skema `$ref`-nya, dan endpoint usulan yang belum ada di spec
- Keputusan: **Ajukan ke spec** dari HP tidak dibuka (`POST …/api-spec/propose` tidak masuk `DEVICE_WRITES`); menutup usulan dari HP tetap memberi tahu peminta karena memakai route komentar biasa
- [x] **Validasi body bersarang**: celah `unknown-field` diperiksa sampai ke dalam objek dan elemen array mengikuti schema (`$ref`, `allOf`/`oneOf`/`anyOf`, `items`; `additionalProperties` = terbuka), mis. `POST /transaksi {item[].catatan}`; isi field asing tidak diperiksa lagi
- [x] **Mock sementara dari usulan**: `api propose <id> "…" --spec <file>` (route `{ "spec": … }`, kolom **Potongan spec + contoh data** di dialog Ajukan) menyimpan potongan OpenAPI (`paths` + `components`) di `proposal.draft` dan menampilkannya di teks usulan. Selama usulan open, mock peminta menjawab endpoint di potongan itu (endpoint baru, atau menimpa operasi yang ada) dengan `X-Prototyper-Mock: proposal` + `X-Prototyper-Proposal: <id komentar>`, log mock menandainya "usulan cN (sementara)", dan request-nya tidak dicatat sebagai celah. Setelah ditutup, mock kembali mengikuti spec; perubahan bentuk saat spec diubah tertangkap diff tahap D. Endpoint usulan diambil dari potongan bila hanya berisi satu operasi

#### Salinan yang diubah di pemakai — selesai

Berlaku untuk API Spec dan desain sistem (`src/core/copybase.ts`, DESIGN.md §10h).

- [x] Sidik isi yang terakhir disalin dicatat di `<pemakai>/.prototyper/copies.json`; status salinan tiga arah: `ok`, `outdated` (sumber berubah), `modified` (salinan diubah di pemakai), `conflict` (keduanya)
- [x] `api sync`/`api use`/`ds sync`/`ds use` tidak menimpa salinan `modified`/`conflict` (`kept`) tanpa `--force`; desain sistem per file, API Spec spec + `client.js` sekaligus
- [x] Web UI: "diubah di sini" + tombol **Timpa** (konfirmasi), "n diubah di pemakai" di sumber, toast salinan yang dilewati; CLI `status`/`list` dan petunjuk agent ikut
- [x] Salinan lama tanpa catatan: dicatat saat masih sama dengan sumber; yang sudah berbeda tetap `outdated` (ditimpa sync seperti dulu)
- [x] **Ajukan perubahan ini ke spec** untuk salinan `modified`/`conflict`: `prototyper api propose <id> --copy ["teks"]` (route `{ "copy": true }`, tombol **Ajukan perubahan ini** di samping **Timpa**, atau centang di dialog Ajukan) → usulan berisi perbedaan salinan vs spec (diff tahap D) + lokasi file salinan, `proposal.copy`; perbedaan di satu endpoint menempel ke operasinya. Saat ditutup, peminta diarahkan ke `api sync --force`. Pada `conflict` ada catatan bahwa sebagian perbedaan bisa berasal dari spec yang lebih baru

#### Tahap D — Perubahan spec → pemakai terdampak — selesai

- [x] **Diff** salinan pemakai vs spec terbaru (`src/core/apidiff.ts`): endpoint ditambah/dihapus/usang, parameter, body request, kode respons, field (rekursif lewat `$ref`/`allOf`), tipe & nullable, enum; tiap perubahan bertingkat `breaking` / `warning` (perlu dicek) / `safe` dari sudut pandang pemakai (mis. field respons dihapus = breaking, di request = perlu dicek; nilai enum respons baru = perlu dicek). Ganti nama parameter path tidak dianggap perubahan
- [x] **Pemakaian operasi** (`src/core/apiimpact.ts`): panggilan fungsi `client.js` di kode, path endpoint di string (method dari `method: 'POST'`/`axios.post(` di dekatnya, tanpa itu GET), dan log mock daemon; folder salinan, `node_modules`, build dilewati. Hanya pemakai yang memakai endpoint dengan perubahan breaking/perlu dicek yang mendapat **komentar otomatis** giliran agent (field `specChange`: spec, versi, endpoint), berisi daftar perubahan + lokasi pemakaian; perubahan berikutnya = balasan di komentar yang masih open. `comments context` menyertakan definisi terbaru endpoint itu
- [x] `api sync --dry-run` (route `{ "dryRun": true }`) menampilkan dampak per pemakai tanpa menyalin; `--no-notify` / `{ "notify": false }` tanpa komentar. Web UI: **Sebarkan**/**Sinkronkan** menampilkan pratinjau dampak (konfirmasi) bila ada perubahan breaking/perlu dicek, lalu toast komentar yang dibuat
- [x] Versi spec (`info.version`) salinan vs API Spec: `version`/`latestVersion` di status pemakai, tampil di baris API Spec pemakai (`v0.1.0 → v0.2.0`) dan `api status`; hasil sync berisi `fromVersion`/`toVersion`. Petunjuk agent API Spec: naikkan `info.version`, cek `--dry-run` sebelum menyebarkan
- Belum: pemakaian lewat string path yang dirakit dinamis tidak terdeteksi (jadi tidak diberi komentar; dampaknya tetap terlihat di `--dry-run`); `$ref` ke file lain

#### Nanti / belum diputuskan

- Validasi request/response mock terhadap schema (bukan hanya cocok path).
- Data mock yang berubah (state sederhana dalam memori untuk POST/PUT/DELETE) agar alur CRUD bisa dicoba.
- Impor spec dari URL atau Postman collection.
- Tool MCP untuk spec (`list_operations`, `propose_api_change`) setelah MCP server ada.
- Sengaja **tidak**: menghasilkan kode backend sungguhan; Prototyper tetap alat prototyping.

Catatan keamanan: mock berjalan di port prototype, bukan di daemon, jadi `src/server/access.ts` dan `DEVICE_WRITES` tidak berubah. Route baru `api-spec` di daemon mengikuti aturan yang sama dengan route `design-system` (perubahan hanya dari loopback). Route tahap C (`…/api-spec/propose`, `PATCH|DELETE …/api-spec/gaps`) juga hanya dari loopback. Bila **Ajukan ke spec** dari HP dibutuhkan, `POST …/api-spec/propose` perlu masuk `DEVICE_WRITES` (setara membuat komentar); belum dilakukan.

### Nanti

- Auto-restart prototype yang crash.
- Penandatanganan kode exe/MSI (saat ini memunculkan peringatan SmartScreen).
