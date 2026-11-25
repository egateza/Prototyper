# Prototyper — Dokumen Rancangan (v0.1)

> Status: **v0.1 — M0–M6 terimplementasi**, ditambah `prototyper new`, komentar (termasuk klik elemen di mode static), petunjuk agent otomatis, dan menjalankan agent dari Web UI. Terakhir diperbarui: 15 November 2026.
> Baca juga `AGENTS.md` untuk panduan singkat bagi LLM agent, dan [`ROADMAP.md`](ROADMAP.md) untuk rencana berikutnya.

## 1. Tujuan

Prototyper adalah aplikasi lokal untuk **mendaftarkan, memperbarui, dan menjalankan prototype** yang tersimpan di repo/folder masing-masing, sehingga prototype bisa dikerjakan oleh **LLM agent apa pun** (Claude dari org mana pun, Codex, Gemini CLI, Cursor, dsb.) dan oleh manusia lewat UI.

### Non-goals (v1)

- Tidak di-host di domain/cloud. Hanya `localhost`, opsional dibagikan via IP LAN + port.
- Tidak menyalin atau memiliki kode prototype. Prototyper hanya menyimpan *path*.
- Tidak ada multi-user/auth kompleks.
- Prototyper sendiri tidak mengedit kode prototype; itu tugas agent/manusia. (Prototyper boleh *menjalankan* agent lokal atas permintaan pengguna, §10f, dan menulis blok petunjuk bertanda di `AGENTS.md`/`CLAUDE.md`, §10e.)

## 2. Keputusan

| Area | Keputusan |
|---|---|
| Runtime | Node.js ≥ 22.12 (dikembangkan di Node 24, Windows), TypeScript 7, ESM (NodeNext) |
| Backend | **Fastify 5** + `@fastify/static` |
| Registrasi | **Manifest `prototyper.json` di tiap folder prototype + registry pusat** yang hanya berisi daftar path |
| Mode jalan | **`static`** (Prototyper serve folder) dan **`command`** (mis. `npm run dev`), port dialokasikan otomatis |
| Akses agent | **CLI + HTTP API**; semua perintah CLI punya `--json`. MCP server menyusul di atas API yang sama |
| Data komentar | File di folder prototype (`.prototyper/comments.json`), bukan di Prototyper — agent bisa membaca tanpa Prototyper |
| UI | Web UI yang di-serve Fastify, tanpa build step (HTML + modul JS) |

## 3. Arsitektur

```
            ┌──────────── LLM agent / manusia ────────────┐
            │                                              │
       CLI `prototyper`                              Browser (UI)
            │  (registry & komentar langsung,              │
            │   run ops via HTTP)                          │
            ▼                                              ▼
     ┌───────────────────── Daemon (Fastify, :4000) ──────────────────┐
     │  HTTP API /api/*      Web UI /                                  │
     │  ┌──────────┐ ┌──────────┐ ┌───────┐ ┌─────────┐ ┌───────────┐  │
     │  │ Registry │ │ Manifest │ │ Ports │ │ Runtime │ │AgentRunner│  │
     │  └──────────┘ └──────────┘ └───────┘ └─────────┘ └───────────┘  │
     │        StaticServer (1 instance/port, sisip embed.js)           │
     └────────────────────────────────────────────────────────────────┘
            │                                   │
   PROTOTYPER_HOME/registry.json       D:\...\prototype-a\prototyper.json
   PROTOTYPER_HOME/state.json          D:\...\prototype-a\.prototyper\comments.json
   PROTOTYPER_HOME/logs/<id>.log       D:\...\prototype-a\AGENTS.md, CLAUDE.md
   PROTOTYPER_HOME/logs/<id>.agent.log
   PROTOTYPER_HOME/bin/prototyper(.cmd)   (shim untuk agent)
```

- **Core** (`src/core`) berisi logika murni yang dipakai bersama oleh CLI dan daemon.
- **Daemon** memiliki semua proses prototype dan run agent yang berjalan. Hanya daemon yang boleh start/stop.
- **CLI**: operasi registry (`new`, `init`, `add`, `remove`, `list`, `info`, `validate`, `agents sync`) dan `comments` bekerja langsung pada file sehingga tetap jalan tanpa daemon. Operasi run (`start`, `stop`, `restart`, `install`, `status`, `logs --follow`, `shutdown`) memanggil HTTP API; bila daemon belum jalan, CLI menyalakannya otomatis (detached).

## 4. Manifest `prototyper.json`

Diletakkan di root folder prototype. Ini *sumber kebenaran* untuk info prototype; agent yang membuka repo prototype langsung bisa membacanya.

### Contoh mode static (mis. artifact HTML yang diekspor)

```json
{
  "$schema": "https://raw.githubusercontent.com/egateza/prototyper/main/schemas/prototyper.schema.json",
  "id": "kalkulator-margin",
  "name": "Kalkulator Margin",
  "description": "Prototype hitung margin grosir vs eceran",
  "type": "static",
  "static": {
    "root": ".",
    "index": "index.html",
    "spa": false
  },
  "agent": { "instructions": "AGENTS.md" },
  "tags": ["pos", "kalkulator"]
}
```

### Contoh mode command (mis. proyek Vite)

```json
{
  "id": "pos-sembako-ui",
  "name": "POS Sembako UI",
  "type": "command",
  "command": {
    "install": "npm install",
    "run": "npm run dev -- --port {port} --host {host}",
    "cwd": ".",
    "env": { "NODE_ENV": "development" },
    "portEnv": "PORT",
    "readyPattern": "Local:",
    "readyTimeoutSec": 60
  },
  "agent": { "instructions": "AGENTS.md" }
}
```

### Aturan field

| Field | Wajib | Keterangan |
|---|---|---|
| `id` | ya | slug `^[a-z0-9][a-z0-9-]{1,62}$`, unik di registry |
| `name` | ya | nama tampilan |
| `description` | tidak | |
| `type` | ya | `static` \| `command` |
| `static.root` | tidak | folder relatif yang di-serve, default `.` |
| `static.index` | tidak | default `index.html` |
| `static.spa` | tidak | jika `true`, path tak dikenal fallback ke `index` |
| `static.inject` | tidak | default `true`: sisipkan skrip pratinjau (komentar elemen, §10c). `false` = HTML dikirim apa adanya |
| `static.liveReload` | tidak | default `true`: halaman dimuat ulang saat file di `root` berubah (§7, butuh `inject`) |
| `static.viewport` | tidak | default `true`: sisipkan `<meta name="viewport" content="width=device-width, initial-scale=1">` bila halaman belum punya (di luar komentar HTML), agar tampilan di HP sama dengan pratinjau perangkat (butuh `inject`) |
| `command.run` | ya (command) | perintah start; placeholder `{port}` dan `{host}` diganti saat jalan |
| `command.install` | tidak | dijalankan via `prototyper install <id>` / tombol Install, bukan otomatis |
| `command.cwd` | tidak | relatif ke folder prototype, default `.` |
| `command.env` | tidak | env tambahan |
| `command.portEnv` | tidak | nama env yang diisi port, default `PORT` |
| `command.readyPattern` | tidak | regex pada stdout/stderr penanda siap; tanpa ini dipakai TCP probe ke port |
| `command.readyTimeoutSec` | tidak | default 60 (maks. 600) |
| `agent.instructions` | tidak | file panduan untuk agent, default `AGENTS.md` |
| `agent.syncInstructions` | tidak | `false` = Prototyper tidak menulis blok petunjuk di file instruksi dan `CLAUDE.md` (§10e) |
| `designSystem.source` | tidak | `true` = prototype ini adalah desain sistem (§10h) |
| `designSystem.files` | tidak | desain sistem: file yang disalin ke pemakai, relatif ke foldernya; default `["tokens.css", "components.css"]` |
| `designSystem.use` | tidak | pemakai: id desain sistem yang dipakai (§10h) |
| `designSystem.dir` | tidak | pemakai: folder salinan, relatif ke folder prototype; default `design-system` |
| `designSystem.local` | tidak | desain sistem sendiri: file/folder token & komponen milik prototype ini, mis. `["src/styles/tokens.css"]` (§10h). `source`, `use`, dan `local` saling eksklusif |
| `apiSpec.source` | tidak | `true` = prototype ini adalah API Spec (§10i) |
| `apiSpec.file` | tidak | API Spec: file OpenAPI (`.yaml`/`.yml`/`.json`) yang disalin ke pemakai, relatif ke foldernya; default `openapi.yaml` |
| `apiSpec.use` | tidak | pemakai: id API Spec yang dipakai (§10i) |
| `apiSpec.dir` | tidak | pemakai: folder salinan, relatif ke folder prototype; default `api` |
| `apiSpec.local` | tidak | spec sendiri: file OpenAPI milik prototype ini, mis. `"docs/openapi.yaml"` (§10i). `source`, `use`, dan `local` saling eksklusif |
| `tags` | tidak | |

Field tak dikenal ditolak (`strict`). Validasi memakai **zod**; JSON Schema (`schemas/prototyper.schema.json`) digenerate dari zod (`npm run schema`, ada tes yang mengecek sinkron) agar editor dan agent bisa memvalidasi tanpa menjalankan Prototyper.

## 5. Konfigurasi, registry & state

### Konfigurasi (env; flag CLI menang atas env)

| Env | Flag | Default | Keterangan |
|---|---|---|---|
| `PROTOTYPER_HOME` | `--home` | `~/.prototyper` | data: registry, state, log, shim |
| `PROTOTYPER_PORT` | `-p/--port` | `4000` | port daemon; tidak boleh di dalam rentang prototype |
| `PROTOTYPER_PORT_RANGE` | | `4100-4199` | rentang port prototype |
| `PROTOTYPER_LAN` | `--lan` / `--lan-prototypes` | — | `1` = mode LAN semua, `prototypes` = prototype saja (§11) |
| `PROTOTYPER_WORKSPACE` | | `<HOME>/prototypes` | folder induk prototype baru (`new`) |
| `PROTOTYPER_DS_WORKSPACE` | | `<HOME>/design-systems` | folder induk desain sistem baru (`new -t design-system`), terpisah dari prototype |
| `PROTOTYPER_API_WORKSPACE` | | `<HOME>/api-specs` | folder induk API Spec baru (`new -t api-spec`) |
| `PROTOTYPER_AGENT_DEFAULT` | | `claude` | agent default untuk run dari Web UI |
| `PROTOTYPER_AGENT_TIMEOUT_MIN` | | `20` | batas waktu satu run agent |
| `PROTOTYPER_AGENT_CHECKPOINT` | | `1` | `0` = jangan buat checkpoint sebelum/sesudah run agent |
| `PROTOTYPER_AGENT_AUTH` | | `login` | `apikey` = jalankan Claude dengan `--bare` |
| `PROTOTYPER_AGENT_BIN_<ID>` | | cari di PATH | path executable agent (`_CLAUDE`, `_CODEX`, `_GEMINI`, `_COPILOT`; `PROTOTYPER_AGENT_BIN` = Claude) |

**Catatan Windows:** karena drive C hampir penuh, set `PROTOTYPER_HOME=D:\prototyper-data` (log bisa membesar) dan `PROTOTYPER_WORKSPACE=D:\Prototypes`.

### `registry.json` — hanya pointer

```json
{
  "version": 1,
  "prototypes": [
    { "id": "pos-sembako-ui", "path": "D:\\IdeaProjects\\pos-sembako-ui", "addedAt": "2026-11-15T07:00:00Z" }
  ]
}
```

- `id` di registry adalah cache dari manifest; saat dibaca, manifest dimuat ulang. Bila `id` di manifest berubah, registry diperbarui; bila bentrok, prototype ditandai `invalid`.
- Path tidak ditemukan / manifest rusak → status `invalid` dengan pesan error, tidak menghapus entri.
- Penulisan file atomik (tulis ke `.tmp` lalu rename) agar CLI dan daemon tidak saling merusak.

### `state.json` — milik daemon

Port terakhir tiap prototype (*sticky port*, supaya URL stabil), PID proses yang berjalan, dan `lan`: id prototype yang dibuka ke LAN satu per satu (§11).

Bila daemon mati tidak wajar, PID yang tersisa **tidak dibunuh otomatis** saat daemon start berikutnya (PID bisa sudah dipakai ulang oleh proses lain, terutama di Windows). Daemon hanya menampilkan peringatan berisi PID dan perintah `taskkill` untuk dicek manual; alokasi port otomatis menghindari port yang masih terpakai.

## 6. Port

- Daemon/UI: `4000`.
- Prototype: rentang `4100–4199`.
- Alokasi: pakai port sticky dari `state.json` bila masih bebas; jika tidak, cari port bebas pertama di rentang. Cek bebas dengan mencoba `net.createServer().listen(port, host)`.
- Satu prototype = satu port, baik `static` maupun `command`. Tidak memakai reverse proxy berbasis path karena dev server (Vite, Next, dsb.) sering rusak bila tidak di root `/`.

## 7. Menjalankan prototype

### Static
Daemon membuat instance Fastify terpisah + `@fastify/static` per prototype di port yang dialokasikan. Header `Cache-Control: no-store` agar perubahan file oleh agent langsung terlihat saat refresh. Path yang memuat segmen `.prototyper` ditolak (404). Bila `static.inject` ≠ `false`, skrip pratinjau disisipkan ke setiap respons HTML (§10c).

**Live-reload** (`src/core/livereload.ts`, bila `inject` dan `liveReload` tidak `false`): tag skrip diberi `data-livereload`; `embed.js` (juga di luar iframe) membuka `EventSource` ke `/__prototyper/livereload`. Server mengawasi `root` dengan `fs.watch` rekursif **hanya selama ada halaman terhubung** (handle folder dilepas saat tidak ada yang membuka), mengabaikan `.prototyper`, `.git`, `node_modules`, dan file sementara editor, lalu mengirim satu event per 120 ms: `css` bila semua yang berubah `.css` (stylesheet same-origin diganti dengan `?__pt=<waktu>`, state halaman tetap), selain itu `reload` (posisi scroll disimpan di `sessionStorage` lalu dipulihkan). Setiap event dicatat di log prototype. Aliran ditutup di hook `preClose` agar stop tidak tertahan. Web UI tidak lagi memuat ulang pratinjau setelah run agent bila live-reload aktif.

### Command — Runtime (`src/core/runtime.ts`)
- `spawn(run, { shell: true, cwd, env })` dengan `PORT`/`{port}`/`{host}` terisi.
- **Status:** `stopped → starting → running`, atau `crashed` (exit tak terduga) / `failed` (tidak siap sebelum timeout).
- **Siap** bila `readyPattern` cocok atau TCP probe ke port berhasil.
- **Stop:** `npm run dev` memunculkan proses anak, jadi stop membunuh *process tree* lewat `killTree`: `taskkill /PID <pid> /T /F` di Windows, `kill(-pgid)` di Linux/macOS (spawn dengan `detached: true`).
- Setelah kill, stop menunggu sampai port benar-benar dilepas (maks. 5 detik) karena proses cucu (`cmd`/`sh` → `npm` → `node`) bisa melepas port sedikit lebih lambat.
- **Install:** `command.install` dijalankan sebagai proses terpisah dengan log yang sama.
- **Log:** stdout+stderr ke ring buffer (1000 baris terakhir) dan file `logs/<id>.log` (dirotasi saat > 5 MB). Bisa di-stream via SSE.
- Saat daemon berhenti (SIGINT/SIGTERM/SIGHUP atau `prototyper shutdown`), semua proses anak dan run agent di-stop.
- Tidak ada auto-restart di v1.

## 8. HTTP API

Base: `http://127.0.0.1:4000/api`. Semua respons JSON (kecuali SSE). Semua request non-GET dari IP non-loopback ditolak (`FORBIDDEN`).

### Prototype

| Method | Path | Fungsi |
|---|---|---|
| GET | `/health` | versi, uptime, `home`, `workspace` |
| GET | `/prototypes` | daftar + status + URL + jumlah komentar |
| POST | `/prototypes` | daftarkan `{ "path": "..." }`; opsional `manifest` (ditulis dulu sebagai `prototyper.json`, cek bentrok id/folder sebelum menulis) dan `overwrite: true` untuk menimpa file yang ada. Respons memuat `agentFiles` |
| POST | `/prototypes/new` | buat dari template `{ "id", "template?": "static\|vite-vanilla\|vite-react\|design-system", "name?", "description?", "dir?", "html?", "install?", "designSystem?" }` lalu daftarkan; default folder `<workspace>/<id>`; template Vite menjalankan `npm install` kecuali `install: false`; `designSystem` = id desain sistem yang langsung dipasang (§10h). Respons = view + `template`, `files`, `install`, `agentFiles`, `designSystem` |
| POST | `/manifest/detect` | periksa folder: manifest yang ada (`exists`, `valid`, `raw`) atau hasil deteksi untuk diedit (`detected`, `notes`); opsional `type`, `id`, `name`, `run` |
| GET | `/prototypes/:id` | detail (manifest, path, status, url, instructions, comments) |
| DELETE | `/prototypes/:id` | hapus dari registry (tidak menghapus file) |
| PUT | `/prototypes/:id/manifest` | tulis ulang `prototyper.json` `{ "manifest": {...} }` (validasi dulu; ganti id ditolak bila bentrok atau prototype sedang berjalan) |
| POST | `/prototypes/:id/reload` | baca ulang manifest |
| POST | `/prototypes/:id/start` \| `stop` \| `restart` | jalankan / hentikan / restart |
| POST | `/prototypes/:id/install` | jalankan `command.install` |
| PUT | `/prototypes/:id/lan` | buka/tutup akses LAN satu prototype `{ "exposed": true|false }`; yang sedang berjalan di-restart bila host berubah (§11) |
| GET | `/design-systems` | `{ designSystems: [{ id, name, path, files, missing, consumers: [{ id, use, dir, found, outdated, files: [{ file, state }] }] }], locals: [{ id, name, paths: [{ path, exists, kind }] }] }` (§10h) |
| PUT | `/prototypes/:id/design-system` | pasang desain sistem `{ "id", "dir?", "link?": true }`, atau catat desain sistem sendiri `{ "local": ["<path>", …] }` → hasil + `prototype` (view) |
| GET | `/prototypes/:id/design-system/candidates` | tebakan lokasi desain sistem sendiri di folder prototype `{ id, candidates }` |
| DELETE | `/prototypes/:id/design-system` | lepas desain sistem / lokasi sendiri (tidak ada file yang dihapus) |
| POST | `/prototypes/:id/design-system/sync` | salin ulang; id pemakai = prototype itu, id desain sistem = semua pemakainya → `{ results }` |
| GET | `/api-specs` | `{ apiSpecs: [{ id, name, path, file, exists, error, title, version, operations, consumers: [{ id, use, dir, file, found, state, outdated }] }], locals: [{ id, name, file, exists, error, operations }] }` (§10i) |
| GET | `/prototypes/:id/api-spec` | spec yang berlaku untuk prototype `{ id, role: source\|use\|local, apiSpec, file, exists, error, spec: { openapi, title, version, operations: [{ method, path, operationId, summary, tags, deprecated }], schemas } }` |
| PUT | `/prototypes/:id/api-spec` | pasang API Spec `{ "id", "dir?" }`, atau catat spec sendiri `{ "local": "<file>" }` → hasil + `prototype` (view) |
| GET | `/prototypes/:id/api-spec/candidates` | tebakan file OpenAPI di folder prototype `{ id, candidates }` |
| DELETE | `/prototypes/:id/api-spec` | lepas API Spec / spec sendiri (tidak ada file yang dihapus) |
| POST | `/prototypes/:id/api-spec/docs` | perbarui halaman docs API Spec (`docs.js`, `docs.css`) ke template versi ini `{ "create?": true }` → `{ id, files: [{ file, action }] }` |
| POST | `/prototypes/:id/api-spec/sync` | salin ulang; id pemakai = prototype itu, id API Spec = semua pemakainya → `{ results }` |
| GET | `/prototypes/:id/logs?tail=200` | log terakhir |
| GET | `/prototypes/:id/logs/stream?tail=100` | SSE log realtime |
| POST | `/pick` | buka dialog pilih file/folder bawaan OS di komputer ini `{ "kind": "folder"\|"file", "title?", "initial?", "multiple?" }` → `{ paths, cancelled }` (§10a) |
| POST | `/shutdown` | hentikan daemon + semua prototype |

### Komentar (§10b)

| Method | Path | Fungsi |
|---|---|---|
| GET | `/prototypes/:id/comments?status=open\|resolved\|all&page=&waiting=user\|agent` | `{ id, counts: { open, resolved, waitingUser }, comments }` |
| POST | `/prototypes/:id/comments` | tambah `{ text, page?, author?, role?, anchor?, attachments? }` (teks boleh kosong bila ada `attachments`) |
| POST | `/prototypes/:id/comments/:cid/replies` | balas `{ text, author?, role?, attachments? }`; pertanyaan berpilihan `{ text, options: [...], multi? }`; jawaban `{ answerTo, choices: [...], text? }` |
| POST | `/prototypes/:id/comments/:cid/resolve` | selesai `{ note?, author? }` |
| POST | `/prototypes/:id/comments/:cid/reopen` | buka lagi |
| PATCH | `/prototypes/:id/comments/:cid` | edit teks `{ text }`; hanya komentar `editable` (open, ditulis pengguna, belum ada balasan agent) yang tidak sedang dikerjakan run agent, selain itu 409 |
| PATCH | `/prototypes/:id/comments/:cid/replies/:rid` | edit teks balasan `{ text }`; hanya balasan `editable` (balasan biasa dari pengguna, komentar open, belum ada balasan agent sesudahnya) yang tidak sedang dikerjakan run agent, selain itu 409 |
| DELETE | `/prototypes/:id/comments/:cid/replies/:rid` | hapus balasan, syarat sama; nomor balasan yang dihapus tidak dipakai ulang (`replySeq`) |
| DELETE | `/prototypes/:id/comments/:cid` | hapus, dengan syarat yang sama dengan edit (gambar lampirannya ikut dihapus bila tidak dipakai komentar lain); CLI `comments rm --force` melewati syarat |
| POST | `/prototypes/:id/attachments` | unggah gambar `{ data }` (base64/data URL; PNG/JPG/GIF/WebP/SVG, jenis dikenali dari isi file, maks. 5 MB) → `{ name, path, type, size }`; disimpan di `.prototyper/attachments/<hash>.<ext>`, `path` dipakai di `attachments` (maks. 6) |
| GET | `/prototypes/:id/attachments/:name` | sajikan gambar lampiran (SVG dengan `Content-Security-Policy: … sandbox` agar skrip di dalamnya tidak jalan walau dibuka langsung) |

### Agent (§10f)

| Method | Path | Fungsi |
|---|---|---|
| GET | `/agents?refresh=1` | agent lokal: tersedia/tidak, versi, path, dukungan, izin, cara install; `refresh=1` memaksa cek ulang |
| GET | `/prototypes/:id/agent` | run yang sedang/terakhir berjalan |
| POST | `/prototypes/:id/agent/run` | `{ agent?, commentIds?, message?, attachments? }` → 202; satu run per prototype |
| POST | `/prototypes/:id/agent/stop` | hentikan run |
| POST | `/prototypes/:id/agent/undo` | `{ force? }` batalkan perubahan file run terakhir (checkpoint); 409 + `details` (file) bila file itu sudah diedit lagi |
| GET | `/prototypes/:id/agent/logs?tail=` | log run |
| GET | `/prototypes/:id/agent/logs/stream` | SSE log run |

### Error

Format seragam: `{ "error": { "code": "NOT_FOUND", "message": "...", "details": ["..."] } }` (`details` hanya ada bila relevan, mis. daftar masalah manifest). Selalu dilempar sebagai `AppError` (`src/core/errors.ts`).

| Kode | HTTP | Arti |
|---|---|---|
| `BAD_REQUEST` | 400 | input salah |
| `FORBIDDEN` | 403 | operasi mengubah dari luar mesin lokal |
| `NOT_FOUND` | 404 | prototype/komentar/route tidak ada |
| `CONFLICT` | 409 | id/folder ganda, port habis, run agent sudah berjalan |
| `INVALID_MANIFEST` | 422 | `prototyper.json` hilang/tidak valid |
| `START_FAILED` | 500 | proses gagal/keluar/timeout sebelum siap |
| `DAEMON_UNAVAILABLE` | 503 | (CLI) daemon tidak bisa dihubungi/dinyalakan |

## 9. CLI

Nama binary: `prototyper` (tanpa `npm link`: `npm run cli -- <perintah>`). Semua perintah mendukung `--json` (output mesin, tanpa warna) dan exit code ≠ 0 bila gagal — penting agar agent mana pun bisa memakainya lewat shell.

Opsi global (boleh di mana saja): `--json`, `--home <dir>`, `-p/--port <port>`, `--lan`, `--lan-prototypes`.

```
prototyper serve                             # jalankan daemon (foreground)
prototyper serve --detach                    # jalankan daemon di background (semua OS); terminal boleh ditutup
prototyper new <id> [-t static|vite-vanilla|vite-react|design-system] [--from <file.html>] [--design-system <id>] [-d <folder>] [--name] [--description] [--no-install] [--start]
prototyper init [dir] [-t static|command] [--id] [--name] [--run "<cmd>"] [-f]
prototyper add <dir> [-t] [--id] [--run] [--start]   # daftarkan; manifest dideteksi bila belum ada
prototyper remove <id>
prototyper list
prototyper info <id>
prototyper validate [dir]
prototyper install <id>
prototyper start|stop|restart <id>           # start cetak URL
prototyper status
prototyper logs <id> [-n 200] [-f]           # tanpa daemon: dibaca dari file log; -f butuh daemon
prototyper shutdown                          # hentikan daemon + semua prototype
prototyper tray [--foreground] [--restore a,b]   # Windows: ikon tray (lihat §10g); default berjalan di latar
prototyper agents list                       # agent coding lokal yang terdeteksi
prototyper agents sync [id]                  # tulis ulang blok petunjuk AGENTS.md/CLAUDE.md
prototyper ds list                           # desain sistem + pemakai + status salinan (§10h)
prototyper ds use <id> <desain-sistem> [--dir <folder>] [--no-link]
prototyper ds sync [id]                      # id pemakai | id desain sistem (semua pemakai) | kosong = semua
prototyper ds local <id> [path…]             # catat desain sistem milik prototype sendiri; tanpa path = tebakan lokasi
prototyper ds status <id>
prototyper ds detach <id>
prototyper api list                          # API Spec + pemakai + status salinan (§10i)
prototyper api show <id>                     # endpoint dari spec yang berlaku untuk prototype
prototyper api use <id> <api-spec> [--dir <folder>]
prototyper api sync [id] [--dry-run] [--no-notify] [--force]  # id pemakai | id API Spec (semua pemakai) | kosong = semua; dampak per pemakai (§10i)
prototyper api local <id> [file]             # catat spec OpenAPI milik prototype sendiri; tanpa file = tebakan lokasi
prototyper api status <id>
prototyper api detach <id>
prototyper api docs <id> [--create]          # perbarui docs.js/docs.css API Spec ke template versi ini
prototyper comments <id> [-a|--resolved] [--page /x] [-w agent|user]
prototyper comments add <id> "<teks>" [--page /x] [--selector <css> [--quote <teks>]] [--author] [--role]
prototyper comments reply <id> <commentId> "<teks>" [--author] [--role user]
prototyper comments ask <id> <commentId> "<pertanyaan>" -o A -o B [--multi]
prototyper comments resolve <id> <commentId> [--note "<ringkasan>" | --note-file <path>]
prototyper comments reply <id> <commentId> --file -  <<'EOF' … EOF   # teks multi-baris lewat stdin (juga add/ask; -F <path> = file)
prototyper comments reopen|rm <id> <commentId>
```

Teks multi-baris wajib lewat `--file` (`-` = stdin): bila CLI dipanggil lewat shim `prototyper.cmd`, cmd.exe memotong argumen di newline pertama sehingga balasan agent tersimpan hanya baris pertamanya. Petunjuk agent (AGENTS.md dan prompt agent) menyebut ini.

`comments` membaca/menulis file langsung (tanpa daemon). Penulis default dari CLI `agent` (role `agent`), dari Web UI `pengguna` (role `user`); `--author`/`--role` untuk mengganti.

`new`: folder tujuan harus belum ada atau kosong; id dicek bentrok sebelum menulis apa pun, dan folder yang baru dibuat dihapus lagi bila gagal. Template static = `index.html` + `style.css` + `app.js` (atau satu `index.html` dari `--from`); template Vite = `package.json` (Vite 8; `vite-react` + React 19, JSX tanpa TypeScript) dengan `command.run` memakai `{port}`/`{host}`. Semua template menulis `AGENTS.md` awal. Folder induk default: `PROTOTYPER_WORKSPACE`, atau `<PROTOTYPER_HOME>/prototypes`; template `design-system` memakai `PROTOTYPER_DS_WORKSPACE`, atau `<PROTOTYPER_HOME>/design-systems` (`-d/--dir` selalu menang). Keduanya dikirim di `GET /health` (`workspace`, `dsWorkspace`) untuk placeholder & dialog Pilih… di Web UI.

Deteksi `init` (juga dipakai `add` dan `/manifest/detect` bila manifest belum ada): ada `package.json` dengan script `dev` → `command` (Vite/Next/Astro otomatis diberi `--port {port} --host {host}`); ada `index.html` di `.`, `dist`, `build`, atau `public` → `static`; hanya script `start` → `npm start`; selain itu wajib `--type`/`--run`.

## 10. Alur kerja agent (agnostik)

1. `prototyper list --json` → pilih prototype.
2. `prototyper info <id> --json` → dapat `path`, `url`, `status`, dan letak `instructions`.
3. Baca `AGENTS.md` di folder prototype, edit file di `path`.
4. `prototyper start <id> --json` (atau `restart`) → buka/cek `url`.
5. `prototyper logs <id> -n 100 --json` untuk debug.
6. Komentar: `prototyper comments <id> --waiting agent --json` → kerjakan satu per satu → laporkan dengan `comments reply <id> <cid> "..."` dan biarkan open (agent tidak me-`resolve`; pengguna yang menutup komentar setelah memeriksa hasil); bila ada beberapa kemungkinan, `comments ask … --option …` dan biarkan tetap open.

Repo Prototyper sendiri juga punya `AGENTS.md` yang menjelaskan alur ini. Tidak ada fitur yang bergantung pada vendor agent tertentu; menjalankan agent dari Web UI (§10f) hanya kemudahan tambahan.

## 10a. Web UI

Layout **Workspace** (tanpa build step, `web/`):

- **Beranda** (dibuka tanpa `#id`, item Beranda di atas sidebar, klik logo, atau palet): ringkasan jumlah prototype / berjalan / komentar menunggu Anda / menunggu agent, daftar *Perlu perhatian*, kartu semua prototype (status, URL, badge komentar, Start/Stop), dan agent lokal. Tidak ada lagi pemilihan prototype otomatis; ↑/↓ dari beranda masuk ke prototype pertama.
- **Sidebar**: daftar dikelompokkan Aktif / Bermasalah / Berhenti, pencarian (`/`), filter, pindah pilihan dengan `↑`/`↓` atau `j`/`k`, badge komentar open (oranye bila ada yang menunggu Anda). Prototype terpilih disimpan di hash URL (`/#<id>`).
- **Sidebar bawah**: **Baru** (dialog buat dari template: id, nama, template, unggah HTML untuk static, opsi `npm install`, folder), **Daftarkan**, dan *Agent lokal*. Tombol power di samping versi mematikan daemon (`POST /shutdown`, dengan konfirmasi).
- **Detail**: aksi Start/Stop/Restart/Install/Hapus, pratinjau `<iframe>` saat `running` (bisa disembunyikan; pilihan disimpan di browser) dengan tombol Komentari (static), log live via SSE, tabel detail, dan `prototyper.json` (tombol Edit/Perbaiki → `PUT /prototypes/:id/manifest`). Kolom kanan: panel Komentar + bar agent.
- **Palet perintah** `Ctrl+K`, tema otomatis/terang/gelap.
- **Yang baru** (`/#!whatsnew`; di Web UI hanya dibuka dengan klik versi di samping logo, selain dari menu tray): daftar perubahan per versi dari `web/whatsnew.json`. File ini ikut terkirim bersama `web/`, jadi isinya selalu sesuai versi daemon dan tetap jalan tanpa internet. Titik aksen di samping versi tampil sampai halaman dibuka untuk versi itu (`prototyper:seen-version` di localStorage). `!` tidak mungkin muncul di id prototype, jadi hash ini tidak bentrok.
- Polling `/api/prototypes` tiap 2 detik; bagian yang tidak berubah tidak di-render ulang agar iframe dan stream log tidak terputus.
- URL pratinjau memakai host yang sama dengan UI, sehingga tetap jalan saat dibuka dari LAN. Dibuka dari bukan-loopback, tombol yang mengubah state dinonaktifkan (mode baca saja).
- Dev server yang menolak di-embed (`X-Frame-Options`/CSP `frame-ancestors`) tetap bisa dibuka lewat tombol "buka di tab baru".

Desain berasal dari eksplorasi di prototype `prototyper-ui` (layout Galeri/Konsol tidak diambil).

Mendaftarkan folder di UI selalu memanggil `/manifest/detect` lebih dulu:

- manifest ada dan valid → langsung didaftarkan;
- belum ada → editor JSON berisi hasil deteksi (bisa ganti jenis static/command), lalu **Simpan & Daftarkan**;
- ada tapi tidak valid → editor berisi isi mentah file, simpan menimpa file.

Error validasi ditampilkan per field (`details`). File baru tidak ditulis bila manifest tidak valid atau id/folder bentrok.

### Pilih file/folder lewat dialog OS (`src/core/picker.ts`)

Browser tidak bisa memberi path lengkap dari `<input type="file">`, jadi tombol **Pilih…** di Web UI memanggil `POST /api/pick` dan daemon (di komputer yang sama) membuka dialog bawaan sistem, lalu mengembalikan path absolut. Windows: `powershell.exe -STA` + IFileOpenDialog (dialog Explorer modern, juga untuk folder; parameter lewat env, kode C# dikompilasi `Add-Type`), dengan form kecil TopMost sebagai pemilik agar dialog muncul di depan browser. macOS: `osascript` (`choose folder` / `choose file`). Linux: `zenity`, lalu `kdialog`; tanpa keduanya → `NOT_IMPLEMENTED`. Satu dialog sekaligus (`CONFLICT`); batal → `{ paths: [], cancelled: true }`. Dipakai di: Daftarkan (path folder; setelah dipilih langsung diperiksa), Baru (folder induk → `<induk>/<id>`, ikut berubah saat id diketik), dan dialog Desain sistem (folder salinan & lokasi desain sistem sendiri; path diubah menjadi relatif dan ditolak bila di luar folder prototype). Seperti request non-GET lain, hanya dari mesin lokal.

## 10b. Komentar

- File: `<folder prototype>/.prototyper/comments.json` → `{ version: 1, nextId, comments: [{ id: "c1", page: "/kasir", anchor?, author, role, text, status: "open"|"resolved", createdAt, updatedAt, resolvedAt, resolvedBy, resolution, replies: [{ id, author, role, text, createdAt, options?, multi?, answerTo?, choices? }] }] }`. Disimpan di folder prototype agar agent mana pun bisa membaca tanpa Prototyper, dan boleh di-commit.
- id berurutan per prototype (`c1`, `c2`, …) dan tidak dipakai ulang setelah dihapus — mudah diketik agent. Balasan: `c1-r1`, `c1-r2`, …
- Setiap komentar/balasan punya `role` (`user`/`agent`); data lama tanpa `role` disimpulkan dari `author` (`agent` → agent).
- `page` dinormalkan menjadi path (`kasir` → `/kasir`, URL penuh → path-nya saja).
- `anchor` opsional: `{ selector, tag?, text?, quote? }` — elemen yang diklik / teks yang diblok di pratinjau (§10c), atau `--selector`/`--quote` dari CLI.
- **Pertanyaan berpilihan**: balasan dengan `options` (2–8, unik) dan opsional `multi`. **Jawaban**: balasan dengan `answerTo` (id pertanyaan) dan `choices` (teks opsi; tepat satu bila bukan `multi`), `text` opsional sebagai catatan. Balasan teks biasa saat pertanyaan masih tertunda = pertanyaan balik; pertanyaan tetap tertunda.
- Field turunan (tidak disimpan) di respons API/CLI: `waitingFor` (`user` bila entri terakhir dari agent, `agent` bila dari pengguna; `null` bila selesai), `pendingQuestions`, dan `answer` pada setiap pertanyaan.
- Penulisan atomik (file sementara + rename) dan diantrikan per file di dalam satu proses. CLI dan daemon menulis file yang sama; bentrok antarproses dianggap jarang (tulis terakhir menang).
- Server static menolak path yang memuat segmen `.prototyper` (404), sehingga komentar tidak bocor ke LAN.
- View prototype memuat `comments: { open, resolved, waitingUser }` (dipakai `info` dan badge sidebar).
- Web UI: panel di kolom kanan halaman detail; filter Open/Selesai/Semua; label Menunggu Anda/agent, yang menunggu Anda di urutan atas; pertanyaan berpilihan sebagai radio/checkbox + kolom teks (pilih = jawaban, tanpa pilih = pertanyaan balik; isian dipertahankan saat daftar dimuat ulang); Balas, Selesai, Buka lagi, Hapus; daftar dimuat ulang tiap ±4 detik agar perubahan dari agent langsung terlihat. Untuk mode static, halaman diisi otomatis dari pratinjau (§10c); untuk mode command diisi manual karena pratinjau berasal dari origin lain.

## 10c. Komentar pada elemen (pratinjau, mode static)

- Server static (bila `static.inject` ≠ `false`) menyajikan `/__prototyper/embed.js` (dari `web/embed.js`) dan menyisipkan `<script src="/__prototyper/embed.js" defer>` sebelum `</body>` pada setiap respons `text/html` (termasuk fallback SPA) lewat hook `onSend` (`src/core/embed.ts`). Bila `static.viewport` ≠ `false` dan halaman belum punya meta viewport, `injectViewportMeta` menyisipkannya tepat setelah `<head>` (lalu `<html>`/doctype). Tanpa meta ini browser HP merender dengan lebar virtual ±980px sehingga media query mobile tidak aktif, padahal di pratinjau perangkat aktif (iframe selebar perangkat).
- Skrip diam bila halaman tidak berada di iframe. Di pratinjau, ia mengirim `prototyper:ready {page}` ke induk; Web UI membalas `prototyper:hello` dan sejak itu skrip hanya berbicara dengan origin tersebut. Web UI hanya menerima pesan dari `contentWindow` iframe pratinjau dengan origin sama dengan URL pratinjau.
- Mode komentar (`prototyper:mode`): sorotan saat hover, klik memilih elemen, blok teks memilih teks (`quote`) + elemen induk bersama. Handler milik prototype dihentikan selama mode aktif (propagasi dihentikan di fase capture `window`; aksi bawaan hanya dicegah untuk click/submit agar seleksi teks tetap jalan). Esc membatalkan.
- `prototyper:pick {anchor, page}` → form komentar terisi chip elemen dan halaman. Path halaman juga dilaporkan saat navigasi SPA (`pushState`/`replaceState`/`popstate`/`hashchange`).
- `prototyper:pins` → pin bernomor (oranye bila menunggu pengguna) untuk komentar open berelemen di halaman yang sedang tampil; klik pin → `prototyper:pin-click` → komentar disorot. Chip elemen di komentar → `prototyper:focus` → elemen digulir dan di-flash.
- Selector: `#id` bila unik, selain itu jalur `tag:nth-of-type(n)` (atau `[data-testid]`) sampai id unik/`body`. Bisa usang bila struktur halaman berubah; `text`/`quote` membantu agent menemukan elemen.
- Mode command belum didukung (butuh reverse proxy di depan dev server, lihat ROADMAP).

## 10d. Konteks komentar

Tujuan: agent yang mengerjakan sebuah komentar tahu riwayat dan keputusan sebelumnya tanpa membaca seluruh `comments.json`, sehingga tidak keluar konteks atau mengulang revisi yang sudah ditolak. Kode: `src/core/comments.ts`.

- **Thread**: `comments <id> --waiting agent --json` memuat balasan, pertanyaan berpilihan, `answer`, dan `anchor`.
- **Log keputusan** `<folder>/.prototyper/DECISIONS.md` (append-only, ditulis di bawah kunci yang sama dengan `comments.json`, setelah file itu ditulis). Satu baris per kejadian: `- YYYY-MM-DD · c12 · /kasir · <selector atau -> · <permintaan> → <hasil>`. Hasil saat `resolve` = `--note`, atau balasan teks terakhir agent bila catatannya kosong. `--note` tetap opsional karena agent tidak me-resolve; pengguna menyelesaikan dari Web UI tanpa catatan, dan laporan agent sudah berisi ringkasan perubahan. `reopen` komentar yang selesai menulis `↺ dibuka lagi`; pembatalan run agent (`noteUndo`) menulis `↺ perubahan agent dibatalkan (<laporan agent>)`. Teks dibuat satu baris dan dipotong; ` · ` di dalam teks diganti agar baris tetap bisa diurai (`parseDecision`).
- **Perintah konteks**: `prototyper comments context <id> <cid> [--json] [--include-archive]` dan `GET /prototypes/:id/comments/:cid/context[?archive=1]` → `{ comment, related, decisions }`. `related` = komentar resolved di `page` yang sama, yang `anchor.selector`-nya sama lebih dulu (`sameAnchor: true`) lalu terbaru, maks. 10. `decisions` = baris `DECISIONS.md` untuk komentar itu, komentar `related`, atau halaman yang sama, maks. 20 terakhir (kronologis). Blok `AGENTS.md` dan prompt run agent memintanya dijalankan sebelum mengerjakan tiap komentar.
- **Snapshot elemen**: `web/embed.js` menambahkan `anchor.html` = `outerHTML` elemen (tanpa elemen milik Prototyper, spasi dirapatkan, maks. 1500 karakter; server memotong di 2000), agar komentar tetap bermakna setelah selector usang.
- **Arsip**: setiap kali `comments.json` ditulis, komentar resolved yang `resolvedAt`-nya lebih tua dari N hari (default 30, `comments.archiveDays` di manifest, 0 = mati) dipindah ke `.prototyper/comments-archive/YYYY-MM.json` (bulan `resolvedAt`). Arsip ditulis lebih dulu; bila id ada di keduanya, yang di `comments.json` menang. `archiveDays` dibaca longgar dari `prototyper.json` agar manifest rusak tidak menggagalkan penyimpanan komentar. `comments list --include-archive` / `?archive=1` dan `context --include-archive` membaca arsip; komentar dari arsip diberi `archived: true`. Web UI belum menampilkan arsip; ringkasannya tetap ada di `DECISIONS.md`.
- **Belum**: jejak git (trailer `Prototyper-Comment: c12` bila agent commit), `comments search <id> "<kata>"`, `prototyper decisions compact <id>` untuk merangkum `DECISIONS.md` yang panjang, tool MCP `get_comment_context`, dan menampilkan arsip di Web UI.

## 10e. Petunjuk agent di folder prototype

- Saat didaftarkan (`POST /prototypes`, `POST /prototypes/new`, CLI `add`/`new`) dan saat `PUT /prototypes/:id/manifest`, Prototyper memanggil `syncAgentFiles` (`src/core/agentfiles.ts`).
- File instruksi (`agent.instructions`, default `AGENTS.md`): dibuat bila belum ada; bila ada, hanya blok di antara `<!-- prototyper:start -->` … `<!-- prototyper:end -->` yang diganti/ditambahkan di akhir. Isi blok: id, mode, cara menjalankan/refresh, alur komentar (`--waiting agent`, `reply` lalu biarkan open — agent tidak me-`resolve`, `ask --option`), dan shim `<PROTOTYPER_HOME>/bin/prototyper(.cmd)` sebagai fallback bila `prototyper` tidak ada di PATH. Fallback-nya sengaja shim, bukan path instalasi, agar isi blok sama di exe/portable/npm/source dan tidak berubah bolak-balik.
- `CLAUDE.md`: dibuat berisi `@AGENTS.md`; bila sudah ada dan belum mengimpor, ditambahkan blok bertanda berisi baris impor itu.
- `agent.syncInstructions: false` mematikan semuanya. Gagal menulis tidak menggagalkan pendaftaran (dilaporkan sebagai `agentFiles[].action = "error"`).
- Sinkron otomatis (`src/core/autosync.ts`): setiap kali daemon menyala (setelah `listen`, di belakang layar), shim CLI ditulis ulang lalu `syncAgentFiles(…, { onlyExisting: true })` dijalankan untuk semua prototype terdaftar. Dengan begitu, setelah Prototyper diperbarui, petunjuk di semua prototype mengikuti versi baru. `onlyExisting` hanya mengganti blok yang sudah ada: file tanpa penanda (belum dipasang atau sengaja dihapus) dilaporkan `missing` dan tidak dibuat ulang, dan `CLAUDE.md` tidak disentuh. Yang berubah atau gagal dicatat di log daemon. `PROTOTYPER_AUTO_SYNC=0` mematikan sinkron otomatis.
- `prototyper agents sync [id]` memasang lengkap secara manual, termasuk membuat file yang belum ada.

## 10f. Agent dari Web UI (Claude Code, Codex, Gemini CLI, Copilot CLI)

- Preset per agent di `PRESETS` (`src/core/agent.ts`): executable, argumen non-interaktif, izin, format output (`claude-stream` = stream-json diringkas; `text` = output apa adanya, ringkasan = baris terakhir), dan cara install. Aturan untuk agent dibuat per agent (`agentRules`): Claude/Gemini/Copilot memakai tool baca/edit dan shell hanya `prototyper`; Codex membaca file lewat shell dan mengedit dengan `apply_patch`, jadi shell diizinkan untuk membaca/mencari (batas tulis dijaga sandbox). Claude dan Codex `tested`; Gemini/Copilot `experimental` sampai diuji dengan versi aslinya. Codex: `exec --ignore-user-config --sandbox workspace-write --skip-git-repo-check` + `-c windows.sandbox="<nilai [windows] sandbox dari config.toml>"` (tanpanya sandbox Windows turun ke read-only); `PROTOTYPER_AGENT_CODEX_MODEL` → `-m`. Deteksi juga membaca PATH terbaru dari registry Windows (user + mesin), sehingga agent yang baru diinstal terdeteksi tanpa me-restart VS Code/daemon.
- Deteksi: `PROTOTYPER_AGENT_BIN_<ID>` bila di-set, selain itu cari di PATH (`.exe/.com`; di Windows juga shim npm `.cmd` → skrip JS-nya dijalankan langsung dengan Node), lalu `--version` (batas 15 dtk). Agent tersedia hanya bila `--version` sukses (mis. shim Copilot VS Code tanpa CLI terpasang = tidak tersedia). Hasil di-cache; `GET /agents?refresh=1` / tombol **Cek ulang** memaksa cek ulang. CLI: `prototyper agents list`.
- Run: `POST /prototypes/:id/agent/run { agent?, commentIds?, message?, attachments?, resume? }`; path lampiran dicantumkan di prompt (agent membukanya dengan tool baca file), khusus Codex juga diberikan lewat `--image` bersama lampiran komentar yang akan dikerjakan; default `PROTOTYPER_AGENT_DEFAULT` atau `claude`. Satu run per prototype; batas waktu `PROTOTYPER_AGENT_TIMEOUT_MIN` (default 20 menit); stop memakai `killTree`. Info run memuat `agent`, status (`running`/`done`/`failed`/`stopped`), ringkasan, exit code, `checkpoint`, `sessionId`, dan `resumed`.
- **Checkpoint & Batalkan** (`src/core/checkpoint.ts`): sebelum agent dijalankan dan sesudah selesai (termasuk gagal/dihentikan), folder prototype di-snapshot ke repo git bayangan `<PROTOTYPER_HOME>/checkpoints/<id>.git` (bare, work-tree = folder prototype, `GIT_*` env dibuang, config lokal mematikan hooks/tanda tangan/autocrlf). Repo git milik pengguna (index, stash, branch) tidak disentuh dan folder prototype tidak mendapat file baru. `.gitignore` pengguna dihormati; `.prototyper/`, `node_modules/`, `.git/` selalu dikecualikan, sehingga komentar dan balasan agent tidak ikut dibatalkan. Info run: `checkpoint = { before, after, changes: [{status: added|modified|deleted, path}], undoneAt }` atau `checkpointError` (mis. git tidak ada — run tetap jalan). `POST …/agent/undo` hanya mengembalikan file di `changes` (file baru dihapus beserta folder yang jadi kosong); file lain yang diedit pengguna tidak tersentuh. Bila salah satu file itu sudah berubah sejak `after`, ditolak 409 dengan daftar file, kecuali `force`. Setelah berhasil, `noteUndo` (`src/core/comments.ts`) menambahkan balasan (author `prototyper`, role `agent`, sehingga giliran kembali ke pengguna) ke komentar yang dibalas/di-resolve agent selama run plus `commentIds` run; komentar yang di-resolve selama run dibuka lagi. Respons undo memuat `comments` (id yang dibalas). Hanya run terakhir, sekali, dan tidak bertahan setelah daemon restart (info run ada di memori; snapshot tetap di repo bayangan). Repo bayangan dihapus saat prototype dihapus dari daftar (API `DELETE` maupun CLI `remove` tanpa daemon). `PROTOTYPER_AGENT_CHECKPOINT=0` mematikan.
- **Lanjut sesi** (`src/core/agentsession.ts`, hanya preset ber-`session`, saat ini Claude Code): run baru diberi `--session-id <uuid>` buatan Prototyper; run berikutnya memakai `--resume <id>` sehingga agent ingat apa yang dilihat dan diubahnya. Sesi terakhir per prototype disimpan di `<PROTOTYPER_HOME>/agent-sessions.json` (`agent`, `sessionId`, `cwd`, `runs`, `endedAt`, `undoneAt`), jadi bertahan setelah daemon restart. Sesi dilanjutkan hanya bila agent sama, folder sama, `endedAt` belum lewat `PROTOTYPER_AGENT_RESUME_HOURS` (default 24; 0 = mati), dan run terakhirnya tidak dibatalkan (undo mengisi `undoneAt`, karena sesi itu berisi perubahan yang sudah tidak ada). Sesi baru dicatat hanya bila agent benar-benar mulai, yaitu event `system init` diterima. Event `result` tidak dipakai sebagai penanda karena resume yang gagal tetap mengirim `result` ber-`session_id` (`num_turns: 0`, "No conversation found"). Resume yang gagal sebelum ada `init` diulang sekali otomatis dengan sesi baru. `GET /prototypes/:id/agent?agent=<id>` memuat `resume: { agent, resumable, session, reason }` untuk Web UI; `resume: false` di body run memaksa sesi baru. Prompt sesi lanjutan menambahkan bahwa file dan komentar bisa sudah berubah, jadi harus dibaca ulang.
- Prompt: id prototype, fokus komentar (opsional), pesan pengguna (opsional), langkah alur komentar. Instruksi tambahan: tidak interaktif → bertanya lewat `comments ask/reply`; hanya ubah folder ini; jangan ubah `prototyper.json`, `.prototyper/`, `AGENTS.md`, `CLAUDE.md`.
- `prototyper` disediakan lewat shim `<PROTOTYPER_HOME>/bin/prototyper(.cmd)` yang ditambahkan di depan `PATH` proses agent (beserta `PROTOTYPER_HOME`/`PROTOTYPER_PORT`), sehingga tidak perlu `npm link`. Penanda sesi `CLAUDECODE` tidak diwariskan.
- Log run di `logs/<id>.agent.log` (+ SSE). Bila agent keluar tanpa output, log menyarankan menjalankannya di terminal atau mengatur `PROTOTYPER_AGENT_BIN_<ID>`.
- Web UI: bar agent di panel Komentar (dropdown agent yang tersedia — pilihan disimpan di browser — tombol Kerjakan, status, Stop, log live), tombol Kerjakan per komentar yang menunggu agent, dialog *Agent lokal* (status, versi, path, izin, cara install, Pakai). Saat run selesai komentar dimuat ulang dan pratinjau static di-refresh (bila live-reload mati). Run yang mengubah file menampilkan tombol **Batalkan (N file)** dengan dialog daftar file; bila bentrok, dialog kedua menawarkan **Timpa & batalkan**. Bila sesi bisa dilanjutkan, bar menampilkan tombol **↻ Lanjutkan sesi · N run**; klik → **✦ Sesi baru** untuk run berikutnya saja (per prototype, kembali ke lanjutkan setelah run).
- Tidak ada pemicu otomatis (mis. menjalankan agent setiap ada komentar baru atau saat pengguna menjawab) — sengaja, agar pemakaian tetap atas permintaan pengguna.

Rincian Claude Code:

- Perintah: `claude -p "<prompt>" --output-format stream-json --verbose --permission-mode dontAsk --permission-prompts none --allowedTools "Read,Edit,Write,Glob,Grep,Bash(prototyper *),PowerShell(prototyper *)" --append-system-prompt …` + `--session-id <uuid>` atau `--resume <uuid>` di folder prototype (`--bare` bila `PROTOTYPER_AGENT_AUTH=apikey`). `--permission-prompts` hanya dikirim bila muncul di `claude --help` (dicek sekali, di-cache bersama cek versi); Claude Code lama menolaknya dengan "unknown option".
- Output stream-json diringkas menjadi log (`💬` teks, `→` pemakaian tool, `✗` tool gagal, `✓` selesai); ringkasan akhir, jumlah langkah, dan estimasi biaya disimpan di info run.

## 10g. Tray Windows (`src/tray/`)

Rancangannya divalidasi lewat prototype `prototyper-runtime`: hanya ikon tray, tanpa jendela.

- **Proses**: `prototyper tray` menjalankan `tray --foreground` terlepas dari konsol (output ke `<home>/tray.log`), lalu keluar. Satu tray per home (`<home>/tray.pid`); bila sudah ada yang berjalan, Web UI dibuka. Dobel-klik `prototyper.exe` dari Explorer = `prototyper tray`.
- **Daemon terpisah dari tray**: tray berbicara lewat HTTP seperti CLI (`DaemonClient`), polling `/api/prototypes` tiap 2 detik. Jeda = `POST /api/shutdown`, lanjutkan = `ensure()`. Keluar juga mematikan daemon. Daemon yang dimatikan dari luar tampil sebagai "dijeda" dan tidak dinyalakan ulang otomatis.
- **Ikon tanpa modul native**: `host.ts` menulis skrip PowerShell (NotifyIcon WinForms) ke `<home>/tray/` dan menjalankannya. Protokolnya JSON per baris lewat stdin/stdout. Host hanya menggambar dan melaporkan klik; semua logika ada di `controller.ts` (diuji dengan host tiruan). Klik kiri membuka popup tanpa bingkai yang meniru varian **B Ringkas** prototype: `popup.ts` menghitung tata letaknya sebagai daftar bentuk berkoordinat (rect, teks, toggle, spinner, progress, area klik) pada 96 DPI, lalu host menskalakannya ke DPI layar. Sudut membulat dipasang lewat DWM di Windows 11, dan di Windows 10 dipakai `Region` sebagai gantinya. Popup ditutup lewat tombol ✕ (area klik `close` tanpa id, ditangani host), Esc, klik ikon tray, atau klik di luar popup (kehilangan fokus); klik di dalam popup tidak menutupnya. Karena menekan ikon tray lebih dulu memindahkan fokus ke taskbar, host menganggap popup yang baru saja tertutup (<600 ms) masih terbuka agar klik ikon tetap berarti "tutup", bukan membuka ulang. Klik kanan membuka menu yang juga digambar sendiri (`menuLayout`): urutan, teks, ✓, dan sorotan item pembaruan sama dengan menu konteks prototype. Item `✨ Yang baru di <versi>` membuka `<url>/#!whatsnew` di browser (nonaktif saat daemon dijeda). Warna terang/gelapnya mengikuti tema aplikasi Windows (`AppsUseLightTheme`), dan menu tertutup setelah item dipilih atau saat kehilangan fokus. Klik diproses satu fungsi (`Click-At`), dan tes memanggilnya lewat pesan `clickAt` tanpa menggerakkan mouse. Area klik yang bertumpuk (tombol di dalam baris) pernah membuat id terkirim sebagai `" update"` dan popup langsung tertutup. Popup & menu adalah flyout tray, bukan aplikasi: diberi `WS_EX_TOOLWINDOW` sehingga tidak muncul di Alt+Tab, recent apps, maupun taskbar. Jendelanya tetap diberi judul & ikon Prototyper. Teks digambar dengan GDI+ (ClearType); simbol di awal teks memakai Segoe UI Symbol (`glyphRuns`). Logo tray & popup berasal dari `assets/tray/tray-<px>.png` (`npm run icon` dari `assets/icon-tray.svg`, tile tanpa padding seperti prototype), bukan .ico, karena System.Drawing salah membaca .ico berisi PNG. Pesan `snapshot` menggambar popup ke PNG untuk tes dan pengecekan visual.
- **Notifikasi**: balon tray untuk perubahan status prototype, pembaruan, dan konfirmasi. "Tampilkan notifikasi" (disimpan di `<home>/tray.json`) mematikan semuanya kecuali error dari aksi yang diklik pengguna (gagal memeriksa/mengunduh/memasang pembaruan, daemon gagal dinyalakan, aksi diblokir karena daemon dijeda), agar kegagalan tidak terjadi diam-diam.
- **Mode LAN** (§11): toggle di popup & menu, plus pilihan lingkup **Semua** (`all`) / **Prototype saja** (`prototypes`). Toggle menyalakan lingkup terakhir (`lanScope`). Alamat bind hanya bisa diatur saat daemon menyala, jadi mengubah mode = `POST /api/shutdown` lalu `ensure({ lanMode })` (daemon dijalankan dengan `lanArgs(mode)`: `--lan`, `--lan-prototypes`, atau tanpa flag), lalu prototype yang tadi berjalan dinyalakan lagi. Saat daemon dijeda, pilihan hanya disimpan dan berlaku saat dilanjutkan. `lanMode` & `lanScope` disimpan di `tray.json` (`--lan`/`--lan-prototypes` pada `prototyper tray` memaksanya). Polling membaca `lanMode` dari `/api/health` (daemon lama: `lan` → `all`/`off`, `healthLanMode`), jadi daemon yang dinyalakan dari terminal dengan mode lain tetap tampil sesuai mode sebenarnya. Popup menampilkan alamat untuk perangkat lain (alamat 192.168.x didahulukan dari 10.x, lalu 172.16–31.x yang biasanya adaptor WSL/Hyper-V, `rankLanAddresses`) dan tombol Salin (`clip.exe`). Mode `all` menyalin URL Web UI, sedangkan mode `prototypes` menyalin URL LAN prototype yang berjalan (`lanCopyText`).
- **Startup**: nilai `Prototyper` di `HKCU\…\Run` lewat `reg.exe` (`src/core/startup.ts`), isinya `cliCommand()` + `--home --port tray`.
- **Pembaruan** (`src/core/update.ts`): GitHub Releases `PROTOTYPER_UPDATE_REPO`, diperiksa otomatis 10 detik setelah menyala lalu tiap 24 jam (`PROTOTYPER_UPDATE_CHECK=0` mematikan). Biner tunggal Windows: berkas diunduh ke `<home>/updates/` dan dicocokkan dengan `SHA256SUMS.txt`. Urutan pilihan: paket aplikasi `-app-r<runtime>.tar.gz` bila runtime exe sama (±0,6 MB, dipasang ke `<PROTOTYPER_HOME>/app/` tanpa mengganti exe), lalu MSI untuk instalasi MSI, lalu exe. Paket aplikasi dipasang selagi daemon berjalan; bila hanya `web/` yang berubah (`codeHash` sama), daemon cukup dialihkan lewat `POST /api/app/reload-web` tanpa restart, dan prototype tetap berjalan; tombolnya "Pasang" (bukan "Mulai ulang") bila `codeHash` di `app.json` paket yang diunduh sama dengan kode tray (`packCodeHash`). Selain itu, "Mulai ulang": daemon dimatikan, berkas dipasang (lihat docs/RELEASE.md "Runtime dan aplikasi terpisah"), dan tray baru dijalankan dengan `--restore <prototype yang tadi berjalan>`. Bentuk rilis lain: buka halaman rilis.
- Belum ada: tray untuk macOS/Linux.

## 10h. Desain sistem (`src/core/designsystem.ts`)

Agar beberapa prototype konsisten (warna, tipografi, jarak, komponen) dan agent tidak menebak nilai visual tiap kali.

- **Desain sistem = prototype biasa** (mode static) dengan `designSystem.source: true`, dibuat dari template `design-system` (`src/core/dstemplate.ts`): `tokens.css` (custom property `--kategori-nama`, tema terang/gelap), `components.css` (komponen dasar yang hanya memakai token), dan katalog `index.html` + `catalog.css`/`catalog.js` (token dibaca langsung dari `tokens.css`, jadi token baru tampil otomatis). Karena prototype biasa, katalog bisa dibuka, dikomentari, dan dikerjakan agent seperti prototype lain.
- **Pemakai** (`designSystem.use`): file di `designSystem.files` milik desain sistem **disalin** ke `<prototype>/<dir>/` (default `design-system/`) dengan baris pembuka "jangan diedit di sini". Salinan, bukan tautan ke folder lain: prototype tetap mandiri (bisa di-commit, dibagikan, dan jalan di mode static maupun Vite tanpa konfigurasi `server.fs`).
- `ds use` menyisipkan pemuatan CSS sekali (idempoten): mode static → `<link rel="stylesheet">` di `static.index`, sebelum stylesheet pertama (gaya prototype tetap menang) atau sebelum `</head>`; mode command → `import '<relatif>'` di awal entry pertama yang ada (`src/main.{jsx,tsx,js,ts}`, `src/index.*`, relatif ke `command.cwd`). Bila tidak bisa (folder di luar `static.root`, entry tidak ditemukan), hasilnya `link.action = "skipped"` dengan `note`. Template baru dengan desain sistem juga memakai kelas `btn btn-primary` pada tombol contoh.
- **Sinkron manual**: `ds sync` membandingkan isi (baris pembuka + file sumber) dan hanya menulis yang berbeda. Status `outdated` (desain sistem lebih baru/belum disalin) tampil di `ds list`, `GET /design-systems`, dan Web UI (dicek berkala bila ada prototype yang memakai desain sistem). Tidak ada sinkron otomatis: perubahan desain sistem sampai ke pemakai saat pengguna/agent memintanya.
- **Salinan yang diubah di pemakai** (`src/core/copybase.ts`, dipakai juga API Spec §10i): setiap kali Prototyper menyalin (atau mendapati salinan sama dengan sumber), sidik SHA-256 isi itu dicatat di `<pemakai>/.prototyper/copies.json` (`{ version, files: { "<path salinan>": { source: "design-system:<id>" | "api-spec:<id>", hash, at } } }`). Status per file membandingkan tiga pihak: salinan, sumber, dan catatan → `ok`, `outdated` (sumber berubah), `modified` (salinan diubah di pemakai), `conflict` (keduanya), `missing`, `source-missing`. Salinan tanpa catatan (Prototyper lama, atau sumbernya diganti) yang berbeda = `outdated` seperti dulu; yang masih sama langsung dicatat saat status dibaca. `ds sync`/`ds use` melewati file `modified`/`conflict` (`action: "kept"`), file lain tetap diperbarui; `--force` (route `{ "force": true }`, tombol **Timpa** dengan konfirmasi) menimpanya. Status pemakai: `state` (gabungan), `outdated` (perlu sync), `changedHere` (ada file diubah di sini).
- `ds detach` hanya menghapus `designSystem` dari manifest dan memperbarui petunjuk; folder salinan dan tautan CSS dibiarkan agar tampilan tidak rusak tiba-tiba.
- Petunjuk agent (§10e) mendapat bagian "Desain sistem": di desain sistem → token sebagai satu-satunya sumber nilai, setiap komponen punya contoh di katalog, jangan mengganti nama/menghapus token, sebarkan dengan `ds sync`; di pemakai → pakai token & kelas komponen, jangan mengedit `<dir>/`, token/komponen baru ditambahkan di desain sistem.
- **Desain sistem sendiri** (`designSystem.local`): prototype yang sudah punya token/komponen di foldernya sendiri cukup mencatat lokasinya (file atau folder, boleh belum ada). Tidak ada yang disalin; gunanya agar petunjuk agent menyuruh memakai dan menambah token di sana, dan Web UI/CLI menampilkannya. `ds local <id>` tanpa path (dan `GET …/design-system/candidates`) menebak lokasi dari nama file (`tokens`, `variables`, `theme`, `design-tokens`, … `.css/.scss/.json/.js/.ts`) dan folder (`design-system`, `tokens`, `theme`, `styles`, …) sampai 4 tingkat, melewati `node_modules`, folder tersembunyi, build, dan salinan `design-system/`. Memakai `local` menggantikan `use` (salinan lama dibiarkan), begitu pula sebaliknya. Belum ada "promosi" desain sistem sendiri menjadi desain sistem bersama.
- **Desain sistem dibedakan dari prototype di tampilan**, bukan di model data (tetap prototype, agar pratinjau, komentar, agent, Batalkan, dan LAN berlaku tanpa pengecualian):
  - Sidebar: grup **Desain sistem** di atas grup status, avatar bersudut tajam dengan cincin aksen, jumlah pemakai (titik oranye bila ada yang perlu sinkron); prototype pemakai diberi ◇ (◇ oranye = perlu sinkron), desain sistem sendiri ◆. Filter **Desain sistem**.
  - Beranda: bagian **Desain sistem** terpisah dari kartu prototype (pemakai sebagai chip yang bisa diklik, **Buka katalog**, **Sebarkan (N)**); kartu prototype menampilkan chip desain sistemnya; "Perlu perhatian" memuat desain sistem yang pemakainya tertinggal; statistik Prototype tidak menghitung desain sistem.
  - Agent di desain sistem: bar agent menampilkan "◇ dipakai N prototype"; sebelum run pertama per sesi browser muncul konfirmasi berisi daftar pemakai; setelah run yang mengubah file, status pemakai dimuat ulang dan bila ada yang tertinggal muncul toast + tombol **Sebarkan ke N** di bar agent (alur: agent mengubah → tinjau katalog → sebarkan).
  - Detail: baris **Desain sistem** (Atur…/Ubah…: dialog dengan mode **Bersama** atau **Milik sendiri** + kandidat lokasi; Sinkronkan/Sebarkan; Lepas). Template **desain sistem** dan pilihan **Desain sistem** di dialog Baru; palet perintah "Buat desain sistem baru".
  - CLI: `prototyper list` mengurutkan desain sistem di atas dan menambah kolom `DS` (`desain sistem`, `→ <id>`, `sendiri`); `info` menampilkan baris Desain sistem.

## 10i. API Spec (`src/core/apispec.ts`)

Kontrak API (OpenAPI 3.x) yang dipakai bersama beberapa prototype, agar tampilan memakai endpoint, field, dan contoh data yang sama, dan agent tidak mengarang bentuk data. Polanya sengaja sama dengan desain sistem (§10h). Rencana lanjutan ada di ROADMAP #6.

- **API Spec = prototype biasa** (mode static) dengan `apiSpec.source: true`, dibuat dari template `api-spec` (`src/core/apispectemplate.ts`): `openapi.yaml` (OpenAPI 3.1, contoh toko sembako dengan `example` di setiap respons) dan halaman dokumentasi `index.html` + `docs.css`/`docs.js`. Folder default `PROTOTYPER_API_WORKSPACE`.
- **Spec sebagai JSON di server static**: prototype static yang punya spec (`source` atau `local`) melayani `GET /__prototyper/api-spec.json` (`SPEC_JSON_PATH`): file dibaca ulang tiap request, YAML diparse di server (paket `yaml`), divalidasi strukturnya (`openapi` 3.x, `info.title`, `paths` objek) → 200 dokumen JSON, 422 `INVALID_SPEC`, atau 404. Halaman dokumentasi merender dari situ (tanpa CDN atau parser YAML di browser), dan live-reload memuat ulang halaman saat `openapi.yaml` berubah. Endpoint ini juga dasar mock server nanti. Server yang sama menyajikan `/__prototyper/markdown.js` (renderer Markdown Web UI) agar `description` di spec (CommonMark) ikut dirender.
- **Halaman docs bergaya Swagger**: endpoint dikelompokkan per tag sebagai baris terlipat (`<details id="op-<operationId>">`: method, path, summary), detail dibuka di tempat; kotak cari (path/summary/operationId/tag), Buka/Tutup semua, deskripsi API panjang dilipat, skema terlipat di bagian bawah. Endpoint yang dibuka menjadi hash `#op-…` (tautan langsung; bukan `#/…`, jadi bagi komentar tetap halaman `/`). Semua detail tetap ada di DOM agar selector komentar menemukan elemennya; `embed.js` membuka `<details>` pembungkus saat komentar difokuskan. `docs.js`/`docs.css` berasal dari template: API Spec lama ditandai `docsOutdated` (Web UI: tombol **Perbarui docs**; CLI: `api docs <id>`), file yang dihapus dianggap halaman docs sendiri dan dilewati.
- **Pemakai** (`apiSpec.use`): file spec **disalin** ke `<prototype>/<dir>/<nama file>` (default `api/openapi.yaml`). Salinan YAML diberi baris pembuka `# … jangan diedit di sini`; salinan JSON disalin apa adanya (JSON tidak punya komentar). Hanya satu file: `$ref` ke file lain belum didukung. Satu prototype memakai satu API Spec (bisa sekaligus memakai desain sistem); API Spec tidak memakai API Spec lain.
- **Sinkron manual** sama dengan desain sistem: `api sync` hanya menulis bila isi berbeda; status per pemakai `ok` / `outdated` / `modified` / `conflict` / `missing` / `source-missing` (tiga arah lewat `.prototyper/copies.json`, §10h). Spec + `client.js` dinilai bersama: bila salah satu diubah di pemakai, `api sync`/`api use` tidak menimpa keduanya (`action: "kept"`) kecuali `--force`; Web UI menampilkan "diubah di sini" dengan tombol **Timpa**, dan petunjuk agent menyarankan `api propose` lalu `api sync --force`.
- `api detach` hanya menghapus `apiSpec` dari manifest; folder salinan dibiarkan.
- **Spec sendiri** (`apiSpec.local`): satu file OpenAPI di folder prototype (boleh belum ada). `api local <id>` tanpa file menebak kandidat: file `.yaml/.yml/.json` (sampai 4 tingkat, melewati `node_modules`, folder tersembunyi, build, dan folder salinan) yang berisi kunci `openapi:`/`swagger:` di 4 KB pertamanya.
- Petunjuk agent (§10e) mendapat bagian "API Spec": di API Spec → setiap operasi punya `operationId`, `summary`, dan contoh respons; struktur di `components.schemas` + `$ref`; jangan mengganti nama/menghapus endpoint/field (pakai `deprecated: true`); periksa dengan `api show`, sebarkan dengan `api sync`. Di pemakai → ikuti endpoint, field, enum, dan contoh data dari salinan; jangan mengarang; jangan edit `<dir>/`; endpoint/field baru ditambahkan di API Spec lalu `api sync`.
- **Tampilan** (warna hijau, sama dengan label tray): grup **API Spec** di sidebar + filter, penanda ⇄ pada pemakai (oranye = perlu sinkron); Beranda punya bagian **API Spec** (jumlah endpoint, pemakai, **Buka dokumentasi**, **Sebarkan (N)**) dan chip ⇄ pada kartu prototype; detail punya baris **API Spec** (Atur…/Ubah…: dialog **Bersama** atau **Milik sendiri** + kandidat file; Sinkronkan/Sebarkan; Lepas) dan baris **Endpoint** (daftar method + path yang bisa dibuka-tutup). Template **api spec** dan pilihan **API Spec** di dialog Baru; palet perintah "Buat API Spec baru".
- Perubahan hanya dari loopback (route `api-spec` tidak ada di `DEVICE_WRITES`).
- **Mock server** (`src/core/apimock.ts`, tahap B): server static prototype yang punya spec (`source`, `use`, atau `local`) mendaftarkan route `<basePath>` dan `<basePath>/*` untuk semua method (default `/__api`, origin sama dengan halaman, jadi tanpa CORS). File spec dibaca ulang tiap request (untuk pemakai: salinan di `apiSpec.dir`, `openapi.yaml` dulu lalu file pertama berisi `openapi:`), jadi `api sync` dan edit spec langsung berlaku tanpa restart. Path dicocokkan dengan `paths` (path literal lebih diutamakan daripada `{param}`, slash akhir diterima); tidak ada path → 404 (pesan menyebut id prototype + maks. 5 endpoint termirip di `details`, jarak dihitung per segmen dengan `{param}` cocok apa pun), path ada tapi method tidak → 405 + `Allow`, spec tidak terbaca → 503 (semua dalam format `{ error }`). Respons: status 2xx terkecil (atau `Prefer: code=…`/`?__code=`: kode persis → `4XX` → `default`; kode yang tidak didokumentasikan dikirim tanpa isi + peringatan), media JSON diutamakan, isi dari `examples[<nama>]` (`Prefer: example=…`/`?__example=`) → `example` → contoh bernama pertama → dibuat dari schema (`example`/`default`/`enum`/`format`, `allOf` digabung, `$ref` lokal). Jeda: `apiSpec.mock.delayMs` atau `Prefer: delay=…`. Body request tidak divalidasi (parser semua content type = buffer). Header `X-Prototyper-Mock`, `X-Prototyper-Operation`, `X-Prototyper-Example`, `Cache-Control: no-store`. `apiSpec.mock: false` mematikan. Mode command belum (mock butuh server sendiri + proxy dev server).
- **Tombol Coba di halaman docs**: server mock juga melayani `GET /__prototyper/api-mock.json` (`{ basePath, delayMs }`; 404 bila mock mati). `docs.js` membacanya; bila ada, setiap endpoint mendapat tombol **Coba** yang membuat form saat pertama dibuka (parameter path terisi contoh atau `1`, query, body JSON terisi contoh, pilihan status dari `responses` dan contoh bernama dari `examples`) lalu mengirim ke mock di origin yang sama dan menampilkan request, status, durasi, operasi, dan isi respons. Request ikut tercatat di log mock. API Spec lama mendapat tombol ini setelah **Perbarui docs** / `api docs <id>`.
- **Log request mock**: setiap request dicatat di `MockLog` (ring buffer 300 entri per prototype di memori daemon, bertahan lintas restart prototype, hilang saat daemon berhenti): method, path + query (tanpa `__*`), status, `match` (`ok` / `no-route` / `no-method` / `no-spec`), path template, `operationId`, contoh yang dipakai, peringatan, durasi. Dibaca lewat `GET /api/prototypes/:id/mock` (konfigurasi + URL + request terakhir), `…/mock/stream` (SSE), dikosongkan dengan `DELETE …/mock/requests` (loopback saja). Web UI: tab **Proses | Mock API** di bagian Log (jumlah request; oranye bila ada yang tidak cocok spec). CLI: `prototyper api mock <id> [-n N] [--clear] [--json]` (tanpa daemon: konfigurasi saja).
- **`api/client.js`** (`src/core/apiclient.ts`): dibuat di folder salinan pemakai saat `api use`/`api sync`, deterministik dari spec + `basePath` mock pemakai. Satu fungsi per operasi (nama dari `operationId`, atau method + path; identifier aman, tanpa bentrok) dengan argumen `(…parameterPath, body?, query?, options?)`; `options` = `{ example, code, delay, headers, signal }` (example/code/delay dikirim sebagai header `Prefer`). `setBaseUrl()` untuk mengarahkan ke backend sungguhan, `ApiError` (`status`, `body`) untuk respons non-2xx. Typedef JSDoc dari `components.schemas` (objek polos → `@property` dengan deskripsi; selain itu tipe gaya TypeScript: enum literal, `allOf` → `&`, `oneOf`/`anyOf` → `|`, `nullable`/`type: [..., 'null']`). Status salinan memperhitungkan client: client yang diubah atau `basePath` yang berganti = `outdated`. Spec yang tidak valid: hanya file spec yang disalin, client lama dibiarkan.

- **Celah** (`src/core/apigaps.ts`, tahap C): mock pemakai (`use`) dan spec sendiri (`local`) memanggil `onGap` untuk request `no-route`, `no-method`, parameter query yang tidak dideklarasikan operasi (nama berawalan `_` dilewati), dan field body JSON yang tidak ada di schema `requestBody`, diperiksa sampai ke dalam objek dan elemen array (`item[].catatan`, `pelanggan.alamat`; `$ref` diikuti, `allOf`/`oneOf`/`anyOf` digabung dengan bagian non-objek seperti `{ type: 'null' }` diabaikan; schema tanpa `properties` atau dengan `additionalProperties` = terbuka; isi field asing tidak diperiksa lagi; maks. kedalaman 8, 50 elemen array per tingkat, 50 field; operasi tanpa `requestBody` = semua field tingkat atas asing). Entri log mock mendapat `unknown: { params, fields }`. Celah disimpan di `<prototype>/.prototyper/api-gaps.json` (`{ version, nextId, gaps: [{ id: "g1", kind, method, path, names, sample, count, firstSeen, lastSeen, status, proposal? }] }`, maks. 200, yang paling lama tidak muncul dibuang), digabung per jenis + method + path; path endpoint yang belum ada dinormalkan (angka, uuid, hash, ULID, `p-1` → `{id}`; `v1` tidak). Status `open` / `proposed` / `resolved` / `ignored`; celah `resolved` yang muncul lagi dibuka kembali. API Spec sendiri tidak mencatat (request dari tombol Coba). Route: `GET /api/prototypes/:id/api-spec/gaps?status=active|all|…` (API Spec = gabungan pemakai, dengan `from`), `PATCH …/gaps/:gid` `{ status }`, `DELETE …/gaps`. CLI: `prototyper api gaps <id> [gap] [--all] [--ignore|--reopen] [--clear]`. Jumlah celah open ada di `consumers[].gaps` / `locals[].gaps` `GET /api/api-specs`.
- **Usulan** (`src/core/apiproposals.ts`, tahap C): `proposeApiChange` (CLI `prototyper api propose <prototype> [teks] [-e "GET /…"] [--operation <id>] [-g <gap>]`, route `POST /api/prototypes/:id/api-spec/propose` `{ text, endpoint?, operationId?, gap? }`, tombol **Ajukan ke spec**) hanya untuk pemakai (`use`); spec sendiri/API Spec ditolak. Hasilnya komentar di API Spec, halaman `/`, dengan `proposal: { from, method?, path?, operationId?, gap? }`: endpoint dicocokkan dengan spec (path konkret → template; operasi yang sudah ada → `operationId` + anchor `#op-<operationId>`), teks celah ditambahkan bila `--gap`. Penulisnya `agent · <peminta>` (CLI) atau pengguna, tetapi `role` selalu `user` sehingga giliran agent API Spec. Field `proposal`/`proposalResult` hanya diisi kode Prototyper, tidak dari body route komentar. `listProposals` (`GET …/api-spec/proposals`, CLI `api proposals`) membaca komentar API Spec: semua usulan (API Spec) atau yang `from` = prototype itu (pemakai). `GET /api/api-specs` → `proposals: { open, waitingUser }` per API Spec.
- **Mock sementara dari usulan** (`proposal.draft`): usulan boleh membawa potongan OpenAPI (CLI `--spec <file|->`, route `spec`, kolom di dialog Ajukan; objek atau teks YAML/JSON, maks. 64 KB). `parseDraft` hanya menyimpan `paths` (wajib, minimal satu operasi) dan `components`; potongan ikut ditulis di teks komentar sebagai blok YAML, dan bila berisi satu operasi, itulah endpoint usulan. Server static pemakai memanggil `proposalDrafts` tiap request mock (comments.json API Spec dibaca ulang hanya bila mtime berubah): usulan open dari prototype itu yang ber-`draft`. `mergeDrafts` menggabungkannya ke spec salinan (path item digabung per method, komponen `schemas`/`responses`/`parameters`/`requestBodies`/`examples`/`headers` per nama; usulan lebih baru menang) sebelum pencocokan. Operasi dari potongan dijawab seperti biasa ditambah header `X-Prototyper-Mock: proposal` + `X-Prototyper-Proposal`, entri log `proposal: "<id>"`, dan tidak menghasilkan celah. Usulan ditutup = otomatis berhenti.
- **Usulan dari salinan yang diubah** (`copy: true`, CLI `api propose <id> --copy`, tombol **Ajukan perubahan ini** di samping **Timpa**, atau centang di dialog Ajukan): hanya bila salinan peminta `modified`/`conflict` (selain itu 400). Teks usulan ditambah daftar perbedaan `diffSpecs(spec, salinan)` (maks. 30 baris, `describeChangeLine`), path absolut file salinan, dan catatan bila `conflict`; teks pengguna boleh kosong. `proposal.copy` = path salinan di peminta; perbedaan yang hanya di satu endpoint mengisi `method`/`path`/`operationId` (+ anchor). Pemberitahuan saat ditutup memakai `api sync <peminta> --force` karena sync biasa tidak menimpa salinan yang diubah.
- **Menutup usulan**: route `POST …/comments/:cid/resolve` dan CLI `comments resolve` memanggil `notifyProposalResolved` untuk komentar ber-`proposal`: prototype peminta mendapat komentar `proposalResult: { spec, comment }` (penulis `prototyper`, giliran agent) berisi permintaan, hasil (catatan resolve atau laporan agent terakhir), dan langkah `prototyper api sync <peminta>`; pemberitahuan yang masih open untuk usulan yang sama mendapat balasan. Celah asalnya menjadi `resolved`. Respons resolve berisi `proposalNotice`. Keputusannya tetap tercatat di `DECISIONS.md` API Spec lewat alur komentar biasa.
- **Konteks spec**: `GET …/comments/:cid/context` dan CLI `comments context` menambahkan `spec` (bila prototype punya spec yang terbaca): `{ role, apiSpec, file, operations: [{ method, path, operationId, summary, operation, pathParameters? }], schemas, missing }`. Operasi dipilih dari `proposal` (atau usulan asal untuk `proposalResult`), operationId yang disebut di teks/balasan/anchor, dan path di teks (konkret atau template; method tepat sebelum path mempersempit). Maks. 5 operasi dan 12 skema (`$ref` diikuti rekursif); endpoint usulan yang belum ada masuk `missing`.
- **Petunjuk agent**: pemakai diminta mengajukan (`api propose`, celah lewat `api gaps` → `--gap`), bukan mengedit API Spec kecuali pengguna meminta; API Spec mendapat aturan menangani komentar `proposal` (ubah spec, `api sync`, laporkan, jangan menutup sendiri).
- **Perubahan spec → pemakai terdampak** (tahap D, `src/core/apidiff.ts` + `src/core/apiimpact.ts`): saat `api sync` (dan `--dry-run`) salinan lama pemakai dibandingkan dengan spec baru. `diffSpecs` mencocokkan operasi per method + path (nama parameter path diabaikan) lalu membandingkan parameter, body request, kode respons, dan skema JSON secara rekursif (`$ref` lokal diikuti dengan penjaga siklus, `allOf` digabung, `oneOf`/`anyOf` digabung sebagai opsional, maks. 400 perubahan). Tingkat dari sudut pandang pemakai: `breaking` (endpoint/field respons/respons 2xx dihapus, tipe berubah, respons jadi nullable, parameter/field/body request baru yang wajib, nilai enum request dihapus), `warning` (endpoint `deprecated`, nilai enum respons baru, field respons tidak lagi wajib, field/parameter/body request dihapus, respons 2xx baru), `safe` (sisanya). `scanUsage` mencari operasi yang dipakai di folder pemakai (file html/js/ts/jsx/tsx/vue/svelte/astro, maks. 1500 file & 1 MB per file; folder salinan, `node_modules`, build, folder tersembunyi dilewati): nama fungsi `client.js` (`clientFunctions`, sama dengan generator) sebagai panggilan/impor/properti, path endpoint di string sesudah kutip/backtick/`}`/basePath mock (segmen `{param}` = isi apa pun atau `${…}`; method dari `method: '…'` sesudah path atau `axios.post(` sebelumnya, tanpa itu GET), dan request mock `ok` (route + CLI mengambil log daemon bila berjalan). Hasil per pemakai di `SpecSyncResult`: `fromVersion`, `toVersion`, `impact` (`counts`, `operations` dengan `changes` + `used` {via, refs}, `affected`, `usedOperations`), `notice`, `dryRun`. Bila salinan benar-benar diperbarui (`updated`) dan `affected` tidak kosong, `notifySpecChange` menambah komentar penulis `prototyper` giliran agent dengan `specChange: { spec, fromVersion, toVersion, operations }` (field ini hanya diisi kode Prototyper), atau membalas komentar `specChange` open dari API Spec yang sama. `comments context` memilih operasi dari `specChange.operations` (yang sudah dihapus masuk `missing`). Salinan `kept` tetap dihitung dampaknya tetapi tidak diberi komentar. Status pemakai berisi `version` (salinan) dan `latestVersion` (API Spec).
- **Web UI**: baris **API Spec** menampilkan jumlah celah (⚠) dan usulan open, tombol **Ajukan ke spec** (dialog: teks, endpoint opsional, pilihan celah); baris **Usulan API** berisi celah open (Ajukan / Abaikan) dan usulan beserta statusnya, tautan ke API Spec / peminta; komentar usulan dan pemberitahuan punya chip ⇄ yang membuka prototype lawannya; log mock menandai parameter/field yang tidak ada di spec.

## 11. Mode LAN

- Default semua bind ke `127.0.0.1`.
- `prototyper serve --lan` (atau `PROTOTYPER_LAN=1`, atau toggle **Mode LAN** lingkup *Semua* di tray, §10g): UI dan server static prototype bind ke `0.0.0.0`; `{host}` di perintah command diisi `0.0.0.0`. UI menampilkan URL `http://<ip-lan>:<port>`.
- `--lan-prototypes` (atau `PROTOTYPER_LAN=prototypes`, atau lingkup *Prototype saja* di tray): hanya server prototype yang bind ke `0.0.0.0` (`config.prototypeHost`; `{host}`/`HOST` ikut), sedangkan daemon/Web UI tetap `127.0.0.1` (`config.host`). Skrip embed & live-reload dilayani server prototype sendiri, jadi tetap jalan dari perangkat lain. `lanUrls` di view tetap diisi; `/api/health` mengirim `lanMode`.
- **Per prototype** (`prototyper lan <id> on|off`, tombol **LAN** di header detail Web UI, atau `PUT /api/prototypes/:id/lan`): hanya prototype itu yang bind ke `0.0.0.0` walau mode LAN daemon mati; daemon/Web UI tetap `127.0.0.1`. Disimpan di `state.json` (`lan`), dilupakan saat prototype dihapus. Host dipilih saat start (`Runtime.hostFor`), jadi prototype yang berjalan di-restart saat toggle. View berisi `lanExposed`; `lanUrls` diisi bila proses yang berjalan bind `0.0.0.0` (dari mode daemon atau per prototype). Pada mode LAN daemon semua prototype sudah terbuka, tombol di Web UI tampil aktif & nonaktif.
- Hak akses per request diatur di `src/server/access.ts`: loopback = semua; perangkat LAN yang sudah dipasangkan lewat QR (cookie token, `src/core/devices.ts`) = semua GET + operasi non-GET di `DEVICE_WRITES` (komentar, lampiran, run/stop/undo agent, start/stop/restart prototype, LAN per prototype); perangkat lain = Web UI statis, `/api/health`, dan pairing saja.
- `.prototyper/` (komentar) tidak disajikan server static.
- Catatan Windows Firewall: koneksi masuk perlu diizinkan untuk `prototyper.exe` (daemon + prototype static, port 4000 dan 4100–4199) dan `node.exe` (dev server prototype command). Windows membuat aturan untuk **profil jaringan yang aktif saat dialog izin muncul** (cek dengan `Get-NetConnectionProfile`). Bila aturan hanya untuk Public lalu jaringan berganti ke Private (atau sebaliknya), akses dari HP terblokir lagi; tambahkan profil itu di *Windows Defender Firewall → Allow an app*. Diuji 23 Nov 2026 dari Android pada jaringan Public: pairing, komentar, run/batalkan agent, start/stop prototype.

## 12. Struktur repo

```
prototyper/
├─ package.json          # "type": "module", "bin": { "prototyper": "dist/cli/index.js" }
├─ tsconfig.json, tsconfig.build.json, vitest.config.ts
├─ AGENTS.md, README.md
├─ docs/      DESIGN.md ROADMAP.md
├─ schemas/   prototyper.schema.json   # digenerate (npm run schema)
├─ src/
│  ├─ version.ts
│  ├─ core/   config manifest detect scaffold dstemplate designsystem agentfiles comments embed agent
│  │          registry state ports logs runtime views errors fsutil net
│  │          autosync open startup update picker
│  ├─ server/ index.ts app.ts errors.ts
│  │          routes/health.ts routes/prototypes.ts routes/comments.ts routes/agent.ts routes/pick.ts
│  ├─ cli/    index.ts comments.ts designsystem.ts client.ts output.ts launcher.ts
│  └─ tray/   index.ts controller.ts popup.ts menu.ts host.ts (ikon tray Windows, §10g)
├─ web/       index.html app.js style.css embed.js
├─ examples/  hello-static, hello-command, sembako-ds (contoh desain sistem); dipakai tes
├─ scripts/   gen-schema.ts vitest.mjs
└─ test/      *.test.ts (route diuji dengan app.inject(); runtime memakai port 47100-47149)
```

Dependensi: `fastify`, `@fastify/static`, `zod`, `commander`. Dev: `typescript`, `tsx`, `vitest`, `@types/node`.

**Catatan Windows:**
- `npm link`/install global memakai npm prefix (default di C). Set dulu `npm config set prefix D:\npm-global` dan tambahkan ke PATH, atau pakai `npm run cli -- <perintah>`.
- `npm test` lewat `scripts/vitest.mjs`, yang menormalkan huruf drive (`d:\` → `D:\`); tanpa itu vitest memuat modul dua kali dan semua tes gagal `reading 'config'`.

## 13. Milestone

| # | Isi | Selesai bila |
|---|---|---|
| M0 | Scaffold TS + Fastify + CLI kosong + vitest | `npm run dev` menyalakan `/api/health` |
| M1 | Manifest (zod + JSON Schema), registry, `init/add/remove/list/info/validate` | prototype bisa didaftarkan & divalidasi tanpa daemon |
| M2 | PortAllocator + mode `static` + `start/stop` via API | prototype HTML terbuka di `localhost:41xx` |
| M3 | Runtime mode `command`, log, kill tree Windows | proyek Vite jalan & berhenti bersih |
| M4 | CLI ↔ daemon (auto-start), `status/logs --follow` | alur agent §10 jalan end-to-end |
| M5 | Web UI daftar/start/stop/log | |
| M6 | Mode LAN | bisa dibuka dari HP di jaringan sama |
| Lanjutan | `new`, kelengkapan Web UI, komentar (tahap 1–2), petunjuk agent, agent dari Web UI | lihat [`ROADMAP.md`](ROADMAP.md) |

Status 15 Nov 2026: M0–M6 dan fitur lanjutan di atas selesai. 87 tes otomatis (12 file) lolos di Windows (Node 24.16); agent diuji dengan agent palsu (format Claude dan format teks), plus run Claude Code sungguhan secara manual. Shutdown daemon di Windows terbukti tidak meninggalkan `node.exe` (prototype Vite). Belum diuji: akses dari perangkat LAN sungguhan, preset Codex/Gemini/Copilot dengan agent aslinya.

## 14. Risiko & catatan

- **Kill process tree di Windows** — semua kill lewat `killTree`; dev server yang tetap hidup = port bocor.
- **Prototype command yang tidak menghormati `PORT`** — wajib pakai placeholder `{port}` di `run`; `start` gagal dengan pesan jelas bila port tidak terbuka sebelum timeout.
- **Perintah dari manifest dieksekusi dengan shell** — hanya daftarkan repo yang dipercaya. `add` menampilkan perintah `run`/`install` yang akan dieksekusi.
- **Agent dari Web UI mengubah file tanpa konfirmasi per langkah** — dibatasi lewat izin tool (Claude: hanya Read/Edit/Write/Glob/Grep + `prototyper *`), satu run per prototype, batas waktu, dan hanya dipicu dari loopback. Preset eksperimental belum terverifikasi izinnya.
- **Skrip yang disisipkan ke HTML** dapat bentrok dengan prototype tertentu → `static.inject: false`.
- **Konkurensi CLI vs daemon** pada `registry.json` dan `comments.json` — tulis atomik; registry dibaca ulang dari file pada setiap operasi (tanpa cache); komentar: tulis terakhir menang.
