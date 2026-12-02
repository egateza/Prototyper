import { promises as fs } from 'node:fs';
import path from 'node:path';
import { resolveHome } from './config.js';
import { errorMessage } from './errors.js';
import { defineMessages, getProcessLocale, type Locale } from './i18n.js';
import type { Manifest } from './manifest.js';
import { mockConfig } from './openapi.js';

/**
 * Petunjuk untuk LLM agent di folder prototype. Prototyper memelihara satu bagian bertanda di
 * AGENTS.md (dibaca Codex, Cursor, dll.) dan memastikan CLAUDE.md mengimpornya (Claude Code),
 * sehingga agent yang dibuka di folder prototype langsung tahu cara memakai Prototyper.
 * Isi di luar penanda tidak pernah diubah.
 *
 * Bagian itu ditulis dalam bahasa pengaturan (bahasa proses). Penandanya sama untuk semua bahasa,
 * jadi mengganti bahasa cukup menulis ulang bagian yang sama.
 */
export const MARK_START = '<!-- prototyper:start -->';
export const MARK_END = '<!-- prototyper:end -->';

/** Teks bagian Prototyper di AGENTS.md (isi file awet: dirender dengan bahasa eksplisit, lihat `prototyperSection`). */
const s = defineMessages({
  id: {
    dsHeading: '### Desain sistem',
    dsSourceIntro: 'Prototype ini adalah **desain sistem** yang dipakai prototype lain. File bersama: {files}; halaman `index.html` adalah katalognya.',
    dsSourceTokens: '- Semua nilai visual (warna, tipografi, jarak, radius, bayangan) didefinisikan sebagai token CSS (`--kategori-nama`) di file token. Komponen hanya memakai `var(--…)`, tanpa nilai mentah.',
    dsSourceCatalog: '- Setiap komponen atau varian baru wajib punya contoh di katalog (`index.html`), agar pengguna bisa meninjau dan mengomentarinya.',
    dsSourceNoRename: '- Jangan mengganti nama atau menghapus token/kelas yang sudah ada tanpa diminta: prototype pemakai bergantung padanya. Tambahkan yang baru, atau tandai yang lama sebagai usang di komentar CSS.',
    dsSourceSync: '- Setelah file bersama berubah, sebarkan ke prototype pemakai: `prototyper ds sync {id}` (daftar pemakai: `prototyper ds list --json`).',
    dsUseIntro: 'Prototype ini memakai desain sistem **{ds}**. Salinan file token & komponennya ada di `{dir}/` dan sudah dimuat oleh halaman/entry prototype.',
    dsUseTokens: '- Pakai token (`var(--color-…)`, `var(--space-…)`, `var(--text-…)`, `var(--radius-…)`, `var(--shadow-…)`) untuk nilai visual, bukan nilai mentah (hex, px).',
    dsUseComponents: '- Pakai kelas komponen yang sudah ada (mis. `.btn`, `.card`, `.input`) sebelum membuat yang baru. Lihat isi `{dir}/` atau katalognya: `prototyper info {ds} --json` → `path`/`url`.',
    dsUseNoEdit: '- **Jangan mengedit file di `{dir}/`**: perubahan di sana tidak sampai ke desain sistem, dan `ds sync` melewatinya (status "diubah di sini") sampai ditimpa dengan `prototyper ds sync {id} --force`. Gaya khusus prototype ini ditulis di file CSS prototype sendiri.',
    dsUseAdd: '- Butuh token atau komponen baru yang berguna untuk prototype lain? Tambahkan di desain sistem `{ds}` (folder desain sistem, lihat `prototyper info {ds}`), lalu `prototyper ds sync {id}`. Bila tidak yakin, tanyakan dulu ke pengguna.',
    dsLocalIntro: 'Prototype ini punya desain sistem sendiri di {where}. Baca dulu sebelum mengubah tampilan.',
    dsLocalTokens: '- Pakai token (custom property, variabel, atau konstanta tema) dan komponen yang sudah ada di sana untuk nilai visual, bukan nilai mentah (hex, px) yang ditulis ulang di tempat lain.',
    dsLocalAdd: '- Butuh warna, ukuran, atau komponen baru? Tambahkan di lokasi desain sistem itu dengan penamaan yang sama, lalu pakai dari sana, agar seluruh halaman tetap konsisten.',
    dsLocalNoRename: '- Jangan mengganti nama atau menghapus token/komponen yang sudah dipakai tanpa diminta.',
    specHeading: '### API Spec',
    specSourceIntro: 'Prototype ini adalah **API Spec** (kontrak API, OpenAPI 3.x) yang dipakai prototype lain. File spec: `{file}`; halaman `index.html` menampilkan dokumentasinya dari file itu.',
    specSourceOps: '- Setiap operasi wajib punya `operationId`, `summary`, dan contoh respons (`example`/`examples`): prototype pemakai memakai contoh itu sebagai data.',
    specSourceSchemas: '- Struktur data didefinisikan sekali di `components.schemas` lalu dirujuk dengan `$ref`; jangan menulis ulang struktur yang sama di beberapa operasi.',
    specSourceNoBreak: '- Jangan mengganti nama atau menghapus endpoint/field yang sudah ada tanpa diminta: prototype pemakai bergantung padanya. Tambahkan yang baru, atau tandai yang lama `deprecated: true`.',
    specSourceSync: '- Naikkan `info.version` setiap kali spec berubah. Periksa spec dengan `prototyper api show {id}`, lihat dampaknya pada pemakai dengan `prototyper api sync {id} --dry-run` (perubahan breaking dan endpoint yang dipakai tiap prototype), lalu sebarkan: `prototyper api sync {id}`. Pemakai yang memakai endpoint yang berubah otomatis mendapat komentar untuk agent-nya (daftar pemakai: `prototyper api list --json`).',
    specUseIntro: 'Prototype ini memakai API Spec **{spec}**. Salinan file spec-nya (OpenAPI) ada di `{dir}/`. Daftar endpoint: `prototyper api show {id}`.',
    specUseFollow: '- Ikuti spec itu untuk endpoint, nama field, tipe, dan nilai enum. Data contoh di halaman diambil dari `example`/`examples` di spec agar realistis dan konsisten. Jangan mengarang endpoint atau field yang tidak ada di spec.',
    specUseNoEdit: '- **Jangan mengedit file di `{dir}/`**: perubahan di sana tidak sampai ke API Spec. Prototyper menandainya "diubah di sini" (`prototyper api status {id}` → `modified`) dan `api sync` tidak menimpanya; ajukan perubahannya dengan `prototyper api propose {id} --copy` (perbedaan salinan vs spec ikut terkirim), lalu kembalikan salinannya dengan `prototyper api sync {id} --force`.',
    specUseAdd: '- Tampilan butuh data, field, atau endpoint yang belum ada di spec? **Ajukan ke API Spec**, jangan mengarang dan jangan mengedit spec-nya: `prototyper api propose {id} "<apa yang dibutuhkan & untuk tampilan apa>" --endpoint "GET /…"` (atau `--operation <operationId>` untuk mengubah operasi yang ada). Sertakan bentuk & contoh datanya dengan `--spec <file>` (potongan OpenAPI: `paths` + `components`, YAML/JSON): selama usulan open, mock prototype ini langsung menjawab endpoint itu (header `X-Prototyper-Mock: proposal`), jadi tampilan bisa dikerjakan tanpa menunggu; panggil sementara dengan `fetch` ke mock, lalu ganti ke fungsi `client.js` setelah `api sync`. Usulan menjadi komentar di API Spec `{spec}`; setelah diputuskan, prototype ini mendapat komentar (giliran agent) untuk `prototyper api sync {id}` dan menyesuaikan tampilan. Pantau: `prototyper api proposals {id}`. Mengubah API Spec langsung hanya bila pengguna memintanya.',
    specUseGaps: '- Request ke mock yang tidak cocok spec (endpoint/method tidak ada, parameter atau field tak dikenal) dicatat sebagai **celah**: `prototyper api gaps {id}`. Ajukan dengan `prototyper api propose {id} --gap <id> ["penjelasan"]`, atau abaikan yang tidak perlu dengan `prototyper api gaps {id} <id> --ignore`.',
    specSourceProposals: '- Komentar dengan field `proposal` adalah **usulan dari prototype pemakai** (`proposal.from`; endpoint di `method`/`path`/`operationId`; `proposal.copy` = salinan yang diubah langsung di prototype itu, perbedaannya ada di teks komentar; `proposal.draft` = potongan OpenAPI yang diusulkan, sudah dijawab mock peminta sementara, jadi pakai bentuk itu bila sesuai). Kerjakan seperti komentar lain: ubah spec sesuai aturan di atas, `prototyper api sync {id}`, lalu laporkan dengan `prototyper comments reply`. Bila bentuknya perlu diputuskan, tanyakan dengan `prototyper comments ask`. Pengguna yang menutupnya; prototype peminta lalu otomatis mendapat komentar untuk menyesuaikan diri. Daftar usulan & celah pemakai: `prototyper api proposals {id}`, `prototyper api gaps {id}`.',
    specUseChange: '- Komentar dengan field `specChange` dibuat Prototyper saat API Spec `{spec}` berubah dan memengaruhi endpoint yang dipakai prototype ini (`specChange.operations`, rinciannya di teks komentar). Salinan `{dir}/` sudah diperbarui: sesuaikan kode & tampilan dengan spec baru (`prototyper comments context {id} <id-komentar>` memuat definisi terbarunya), lalu laporkan dengan `prototyper comments reply`; jangan menutupnya sendiri.',
    specUseClient: "- Ambil data lewat `{dir}/client.js` (dibuat dari spec saat sinkron): satu fungsi per endpoint menurut `operationId`, mis. `import { … } from './{dir}/client.js'`, beserta typedef JSDoc dari skema. Jangan menulis `fetch` sendiri ke endpoint spec.",
    specMock: "- Di server prototype ini, **mock API** `{base}/…` menjawab setiap endpoint spec dengan contoh (`example`/`examples`) di spec, jadi halaman terasa hidup tanpa backend. Uji tampilan error/kosong/memuat dengan opsi `{ code: 404 }`, `{ example: '<nama>' }`, atau `{ delay: 800 }` (header `Prefer`). Riwayat request (termasuk endpoint yang tidak ada di spec): `prototyper api mock {id}`.",
    specMockSource: '- Server prototype ini juga menjalankan **mock API** di `{base}/…` dari contoh di spec (prototype pemakai memanggilnya lewat `api/client.js`); periksa dengan `prototyper api mock {id}`.',
    specLocalIntro: 'Prototype ini punya spec API sendiri (OpenAPI) di `{file}`. Baca dulu sebelum menampilkan atau mengubah data.',
    specLocalFollow: '- Ikuti spec itu untuk endpoint, nama field, tipe, dan nilai enum; pakai `example`/`examples` di sana sebagai data contoh.',
    specLocalAdd: '- Butuh endpoint atau field baru? Tambahkan ke spec itu dulu, lalu pakai di halaman, agar spec dan tampilan tetap sejalan.',
    multiline:
      "Teks lebih dari satu baris (daftar, paragraf) **jangan** dikirim sebagai argumen: di Windows terpotong di baris pertama. Kirim lewat stdin dengan `--file -`, mis. `prototyper comments reply {id} <commentId> --file - <<'EOF'` … `EOF` (berlaku juga untuk `add` dan `ask`), atau tulis ke file di luar folder prototype lalu `--file <path>`.",
    intro: 'Folder ini adalah prototype **{name}** (id `{id}`, mode {type}) yang dikelola Prototyper.',
    autoGenerated: 'Bagian ini dibuat otomatis — jangan diedit manual; perbarui dengan `prototyper agents sync`.',
    commands: '- Info & URL: `prototyper info {id} --json` · jalankan: `prototyper start {id} --json` · log: `prototyper logs {id} -n 100 --json`',
    staticMode: '- Mode static: file disajikan apa adanya (`Cache-Control: no-store`). {reload}, tidak perlu restart. Titik masuk: `{entry}`{spa}.',
    staticLiveReload: 'Halaman yang sedang dibuka dimuat ulang otomatis setelah file berubah (live-reload)',
    staticRefresh: 'Setelah edit cukup refresh',
    commandMode: '- Mode command: dijalankan dengan `{run}`. Dev server dengan HMR tidak perlu restart; `prototyper restart {id}` bila tidak ada HMR atau setelah mengubah `prototyper.json`.',
    install: '- Dependensi: `prototyper install {id}` (`{install}`).',
    noManifest: '- Jangan mengubah `prototyper.json` kecuali memang perlu mengubah cara menjalankan prototype.',
    commentsHeading: '### Komentar dari pengguna',
    commentsIntro: 'Pengguna menulis komentar di Web UI Prototyper. Bila diminta "kerjakan komentar" (atau sejenisnya):',
    step1: '1. Ambil yang giliran agent: `prototyper comments {id} --waiting agent --json`. Perhatikan `page`, `anchor` (elemen yang diklik/diblok pengguna: `selector` CSS, `text`, `quote`, `html` (potongan elemen saat komentar dibuat, berguna bila selector sudah usang) — cari elemen itu di kode), balasan, dan `answer` pada pertanyaan berpilihan.',
    step1Attachments: '   Komentar/balasan bisa punya `attachments`: gambar dari pengguna (mis. tangkapan layar atau contoh desain), path relatif terhadap folder ini. Buka gambarnya dengan tool baca file sebelum mengerjakan.',
    step1Mentions: '   Komentar bisa menyebut project lain dengan `@id` (field `mentions`: `id`, `name`, `kind`, `path`) sebagai referensi, mis. "buat seperti halaman login di @kasir". Baca file di `path` itu bila perlu, tetapi jangan mengubahnya.',
    step1Context: '   Sebelum mengerjakan tiap komentar, lihat riwayatnya: `prototyper comments context {id} <commentId> --json` → komentar selesai terkait (halaman/elemen sama) dan keputusan sebelumnya dari `.prototyper/DECISIONS.md`. Jangan mengulang perubahan yang sudah dibatalkan atau diminta dikembalikan.',
    step2: '2. Kerjakan satu per satu, lalu laporkan lewat `prototyper comments reply {id} <commentId> "<ringkasan perubahan>"` dan biarkan komentar tetap open.',
    step2NoResolve: '   **Jangan menutup komentar** (`prototyper comments resolve`): penggunalah yang memeriksa hasil dan menentukan pekerjaan selesai. Resolve hanya bila pengguna secara eksplisit memintanya.',
    step3: '3. Bila ada beberapa kemungkinan, jangan menebak: `prototyper comments ask {id} <commentId> "<pertanyaan>" --option "A" --option "B"` (`--multi` bila boleh lebih dari satu), lalu biarkan open.',
    step4: '4. Pertanyaan balik atau permintaan revisi dari pengguna dijawab dengan `prototyper comments reply {id} <commentId> "<jawaban>"`.',
    step5: '5. Komentar dengan `waitingFor: "user"` sedang menunggu pengguna — jangan dikerjakan dulu.',
    language: '6. Tulis balasan dan pertanyaan komentar dalam Bahasa Indonesia.',
    shim: 'Bila perintah `prototyper` tidak ditemukan, pakai shim-nya: `"{shim}" <perintah>`.',
  },
  en: {
    dsHeading: '### Design system',
    dsSourceIntro: 'This prototype is a **design system** used by other prototypes. Shared files: {files}; the `index.html` page is its catalog.',
    dsSourceTokens: '- All visual values (colors, typography, spacing, radius, shadows) are defined as CSS tokens (`--category-name`) in the token file. Components only use `var(--…)`, never raw values.',
    dsSourceCatalog: '- Every new component or variant must have an example in the catalog (`index.html`), so the user can review and comment on it.',
    dsSourceNoRename: '- Do not rename or remove existing tokens/classes unless asked: prototypes that use them depend on them. Add new ones, or mark old ones as deprecated in a CSS comment.',
    dsSourceSync: '- After the shared files change, push them to the prototypes that use them: `prototyper ds sync {id}` (list of users: `prototyper ds list --json`).',
    dsUseIntro: 'This prototype uses the design system **{ds}**. Copies of its token & component files are in `{dir}/` and are already loaded by the prototype page/entry.',
    dsUseTokens: '- Use tokens (`var(--color-…)`, `var(--space-…)`, `var(--text-…)`, `var(--radius-…)`, `var(--shadow-…)`) for visual values, not raw values (hex, px).',
    dsUseComponents: '- Use existing component classes (e.g. `.btn`, `.card`, `.input`) before creating new ones. See the contents of `{dir}/` or its catalog: `prototyper info {ds} --json` → `path`/`url`.',
    dsUseNoEdit: '- **Do not edit files in `{dir}/`**: changes there never reach the design system, and `ds sync` skips them (status "changed here") until overwritten with `prototyper ds sync {id} --force`. Styles specific to this prototype go in the prototype\'s own CSS files.',
    dsUseAdd: '- Need a new token or component that is useful for other prototypes? Add it to the design system `{ds}` (the design system folder, see `prototyper info {ds}`), then run `prototyper ds sync {id}`. If unsure, ask the user first.',
    dsLocalIntro: 'This prototype has its own design system in {where}. Read it before changing the look.',
    dsLocalTokens: '- Use the tokens (custom properties, variables, or theme constants) and components already defined there for visual values, not raw values (hex, px) repeated elsewhere.',
    dsLocalAdd: '- Need a new color, size, or component? Add it to that design system location with the same naming, then use it from there, so all pages stay consistent.',
    dsLocalNoRename: '- Do not rename or remove tokens/components that are already in use unless asked.',
    specHeading: '### API Spec',
    specSourceIntro: 'This prototype is an **API Spec** (API contract, OpenAPI 3.x) used by other prototypes. Spec file: `{file}`; the `index.html` page renders its documentation from that file.',
    specSourceOps: '- Every operation must have an `operationId`, a `summary`, and response examples (`example`/`examples`): prototypes using the spec use those examples as data.',
    specSourceSchemas: '- Define data structures once in `components.schemas` and reference them with `$ref`; do not repeat the same structure in several operations.',
    specSourceNoBreak: '- Do not rename or remove existing endpoints/fields unless asked: prototypes using the spec depend on them. Add new ones, or mark old ones `deprecated: true`.',
    specSourceSync: '- Bump `info.version` whenever the spec changes. Check the spec with `prototyper api show {id}`, see the impact on the prototypes using it with `prototyper api sync {id} --dry-run` (breaking changes and the endpoints each prototype uses), then push it: `prototyper api sync {id}`. Prototypes that use a changed endpoint automatically get a comment for their agent (list of users: `prototyper api list --json`).',
    specUseIntro: 'This prototype uses the API Spec **{spec}**. A copy of its spec file (OpenAPI) is in `{dir}/`. List of endpoints: `prototyper api show {id}`.',
    specUseFollow: '- Follow that spec for endpoints, field names, types, and enum values. Sample data on the pages comes from the `example`/`examples` in the spec so it stays realistic and consistent. Do not invent endpoints or fields that are not in the spec.',
    specUseNoEdit: '- **Do not edit files in `{dir}/`**: changes there never reach the API Spec. Prototyper marks them "changed here" (`prototyper api status {id}` → `modified`) and `api sync` does not overwrite them; propose the change with `prototyper api propose {id} --copy` (the differences between the copy and the spec are included), then restore the copy with `prototyper api sync {id} --force`.',
    specUseAdd: '- Does the UI need data, a field, or an endpoint that is not in the spec yet? **Propose it to the API Spec**; do not invent it and do not edit the spec: `prototyper api propose {id} "<what is needed & for which screen>" --endpoint "GET /…"` (or `--operation <operationId>` to change an existing operation). Include its shape & example data with `--spec <file>` (an OpenAPI snippet: `paths` + `components`, YAML/JSON): while the proposal is open, the mock of this prototype answers that endpoint right away (header `X-Prototyper-Mock: proposal`), so the UI can be built without waiting; call it with `fetch` to the mock for now, then switch to the `client.js` function after `api sync`. The proposal becomes a comment on the API Spec `{spec}`; once decided, this prototype gets a comment (waiting for the agent) to run `prototyper api sync {id}` and adjust the UI. Track it: `prototyper api proposals {id}`. Change the API Spec directly only when the user asks for it.',
    specUseGaps: '- Mock requests that do not match the spec (missing endpoint/method, unknown parameters or fields) are recorded as **gaps**: `prototyper api gaps {id}`. Propose one with `prototyper api propose {id} --gap <id> ["explanation"]`, or ignore unneeded ones with `prototyper api gaps {id} <id> --ignore`.',
    specSourceProposals: '- Comments with a `proposal` field are **proposals from prototypes using this spec** (`proposal.from`; endpoint in `method`/`path`/`operationId`; `proposal.copy` = a copy edited directly in that prototype, its differences are in the comment text; `proposal.draft` = the proposed OpenAPI snippet, already answered temporarily by the mock of the requester, so keep that shape when it fits). Handle them like other comments: change the spec following the rules above, run `prototyper api sync {id}`, then report with `prototyper comments reply`. If the shape needs a decision, ask with `prototyper comments ask`. The user closes them; the requesting prototype then automatically gets a comment to adapt. Proposals & gaps of prototypes using it: `prototyper api proposals {id}`, `prototyper api gaps {id}`.',
    specUseChange: '- Comments with a `specChange` field are created by Prototyper when the API Spec `{spec}` changed in a way that affects endpoints this prototype uses (`specChange.operations`, details in the comment text). The copy in `{dir}/` is already updated: adapt the code & UI to the new spec (`prototyper comments context {id} <comment-id>` includes the latest definitions), then report with `prototyper comments reply`; do not close it yourself.',
    specUseClient: "- Fetch data through `{dir}/client.js` (generated from the spec on sync): one function per endpoint named after its `operationId`, e.g. `import { … } from './{dir}/client.js'`, plus JSDoc typedefs from the schemas. Do not write your own `fetch` calls to spec endpoints.",
    specMock: "- On this prototype server, the **mock API** `{base}/…` answers every spec endpoint with the examples (`example`/`examples`) in the spec, so the pages feel alive without a backend. Test error/empty/loading states with the options `{ code: 404 }`, `{ example: '<name>' }`, or `{ delay: 800 }` (`Prefer` header). Request history (including endpoints missing from the spec): `prototyper api mock {id}`.",
    specMockSource: '- This prototype server also runs a **mock API** at `{base}/…` from the examples in the spec (prototypes using it call it through `api/client.js`); check it with `prototyper api mock {id}`.',
    specLocalIntro: 'This prototype has its own API spec (OpenAPI) in `{file}`. Read it before showing or changing data.',
    specLocalFollow: '- Follow that spec for endpoints, field names, types, and enum values; use its `example`/`examples` as sample data.',
    specLocalAdd: '- Need a new endpoint or field? Add it to that spec first, then use it on the pages, so the spec and the UI stay in line.',
    multiline:
      "Do **not** pass text with more than one line (lists, paragraphs) as an argument: on Windows it is cut off after the first line. Send it through stdin with `--file -`, e.g. `prototyper comments reply {id} <commentId> --file - <<'EOF'` … `EOF` (also works for `add` and `ask`), or write it to a file outside the prototype folder and use `--file <path>`.",
    intro: 'This folder is the prototype **{name}** (id `{id}`, {type} mode) managed by Prototyper.',
    autoGenerated: 'This section is generated automatically — do not edit it by hand; update it with `prototyper agents sync`.',
    commands: '- Info & URL: `prototyper info {id} --json` · start: `prototyper start {id} --json` · logs: `prototyper logs {id} -n 100 --json`',
    staticMode: '- Static mode: files are served as is (`Cache-Control: no-store`). {reload}; no restart needed. Entry point: `{entry}`{spa}.',
    staticLiveReload: 'Open pages reload automatically after a file changes (live-reload)',
    staticRefresh: 'After editing, just refresh',
    commandMode: '- Command mode: started with `{run}`. A dev server with HMR needs no restart; use `prototyper restart {id}` when there is no HMR or after changing `prototyper.json`.',
    install: '- Dependencies: `prototyper install {id}` (`{install}`).',
    noManifest: '- Do not change `prototyper.json` unless you really need to change how the prototype is started.',
    commentsHeading: '### Comments from the user',
    commentsIntro: 'The user writes comments in the Prototyper Web UI. When asked to "work on the comments" (or similar):',
    step1: '1. Get the ones waiting for the agent: `prototyper comments {id} --waiting agent --json`. Pay attention to `page`, `anchor` (the element the user clicked/selected: CSS `selector`, `text`, `quote`, `html` (a snippet of the element when the comment was made, useful when the selector is outdated) — find that element in the code), replies, and `answer` on multiple-choice questions.',
    step1Attachments: '   Comments/replies can have `attachments`: images from the user (e.g. screenshots or design examples), paths relative to this folder. Open the images with the file read tool before starting.',
    step1Mentions: '   Comments can mention other projects with `@id` (field `mentions`: `id`, `name`, `kind`, `path`) as a reference, e.g. "make it like the login page in @kasir". Read files in that `path` when needed, but do not change them.',
    step1Context: '   Before working on each comment, check its history: `prototyper comments context {id} <commentId> --json` → related resolved comments (same page/element) and earlier decisions from `.prototyper/DECISIONS.md`. Do not repeat changes that were undone or that the user asked to revert.',
    step2: '2. Work on them one at a time, then report with `prototyper comments reply {id} <commentId> "<summary of changes>"` and leave the comment open.',
    step2NoResolve: '   **Do not close comments** (`prototyper comments resolve`): the user checks the result and decides when the work is done. Resolve only when the user explicitly asks for it.',
    step3: '3. When there are several possibilities, do not guess: `prototyper comments ask {id} <commentId> "<question>" --option "A" --option "B"` (`--multi` if more than one may be chosen), then leave it open.',
    step4: '4. Answer follow-up questions or revision requests from the user with `prototyper comments reply {id} <commentId> "<answer>"`.',
    step5: '5. Comments with `waitingFor: "user"` are waiting for the user — do not work on them yet.',
    language: '6. Write comment replies and questions in English.',
    shim: 'If the `prototyper` command is not found, use its shim: `"{shim}" <command>`.',
  },
});

/** Label hasil sinkron untuk pengguna (bahasa peminta / CLI). */
const t = defineMessages({
  id: {
    created: 'dibuat',
    updated: 'diperbarui',
    unchanged: 'sudah terbaru',
    skipped: 'dilewati (agent.syncInstructions: false)',
    missing: 'tidak punya bagian Prototyper (pasang dengan `prototyper agents sync`)',
    error: 'gagal',
  },
  en: {
    created: 'created',
    updated: 'updated',
    unchanged: 'already up to date',
    skipped: 'skipped (agent.syncInstructions: false)',
    missing: 'has no Prototyper section (add it with `prototyper agents sync`)',
    error: 'failed',
  },
});

export type AgentFileAction = 'created' | 'updated' | 'unchanged' | 'skipped' | 'missing' | 'error';

export interface AgentFileResult {
  file: string;
  action: AgentFileAction;
  error?: string;
}

export interface SyncOptions {
  /** Folder data Prototyper; menentukan path shim di petunjuk (default: PROTOTYPER_HOME / ~/.prototyper). */
  home?: string;
  /**
   * Sinkron otomatis: hanya perbarui bagian Prototyper yang sudah ada. File yang belum ada atau
   * tidak punya penanda dilewati ('missing'), dan CLAUDE.md tidak disentuh.
   */
  onlyExisting?: boolean;
  /** Bahasa bagian Prototyper (default: bahasa proses / pengaturan, bukan bahasa request). */
  locale?: Locale;
}

/**
 * Shim CLI di folder data (ditulis ulang daemon tiap menyala, lihat ensureShim). Dipakai di petunjuk
 * agar isinya sama walau Prototyper dijalankan dari exe, portable, npm, atau source.
 */
export function shimCommand(home: string, platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? path.win32.join(home, 'bin', 'prototyper.cmd') : path.posix.join(home.replace(/\\/g, '/'), 'bin', 'prototyper');
}

export function instructionsFile(m: Manifest): string {
  return m.agent?.instructions ?? 'AGENTS.md';
}

/** Aturan desain sistem: untuk desain sistem itu sendiri, atau untuk prototype yang memakainya. */
function designSystemLines(m: Manifest, l: Locale): string[] {
  const ds = m.designSystem;
  if (ds?.source) {
    const files = (ds.files ?? ['tokens.css', 'components.css']).map((f) => `\`${f}\``).join(', ');
    return [
      s.in(l, 'dsHeading'),
      '',
      s.in(l, 'dsSourceIntro', { files }),
      '',
      s.in(l, 'dsSourceTokens'),
      s.in(l, 'dsSourceCatalog'),
      s.in(l, 'dsSourceNoRename'),
      s.in(l, 'dsSourceSync', { id: m.id }),
      '',
    ];
  }
  if (ds?.use) {
    const dir = (ds.dir ?? 'design-system').replace(/\\/g, '/');
    const p = { ds: ds.use, dir, id: m.id };
    return [
      s.in(l, 'dsHeading'),
      '',
      s.in(l, 'dsUseIntro', p),
      '',
      s.in(l, 'dsUseTokens'),
      s.in(l, 'dsUseComponents', p),
      s.in(l, 'dsUseNoEdit', p),
      s.in(l, 'dsUseAdd', p),
      '',
    ];
  }
  if (ds?.local) {
    const where = ds.local.map((f) => `\`${f.replace(/\\/g, '/')}\``).join(', ');
    return [
      s.in(l, 'dsHeading'),
      '',
      s.in(l, 'dsLocalIntro', { where }),
      '',
      s.in(l, 'dsLocalTokens'),
      s.in(l, 'dsLocalAdd'),
      s.in(l, 'dsLocalNoRename'),
      '',
    ];
  }
  return [];
}

/** Aturan API Spec: untuk API Spec itu sendiri, prototype yang memakainya, atau spec sendiri. */
function apiSpecLines(m: Manifest, l: Locale): string[] {
  const a = m.apiSpec;
  // Mock hanya dilayani server static (lihat apimock.ts).
  const mock = m.type === 'static' ? mockConfig(m) : null;
  if (a?.source) {
    const file = (a.file ?? 'openapi.yaml').replace(/\\/g, '/');
    return [
      s.in(l, 'specHeading'),
      '',
      s.in(l, 'specSourceIntro', { file }),
      '',
      s.in(l, 'specSourceOps'),
      s.in(l, 'specSourceSchemas'),
      s.in(l, 'specSourceNoBreak'),
      s.in(l, 'specSourceSync', { id: m.id }),
      s.in(l, 'specSourceProposals', { id: m.id }),
      ...(mock ? [s.in(l, 'specMockSource', { base: mock.basePath, id: m.id })] : []),
      '',
    ];
  }
  if (a?.use) {
    const p = { spec: a.use, dir: (a.dir ?? 'api').replace(/\\/g, '/'), id: m.id };
    return [
      s.in(l, 'specHeading'),
      '',
      s.in(l, 'specUseIntro', p),
      '',
      s.in(l, 'specUseFollow'),
      s.in(l, 'specUseClient', p),
      ...(mock ? [s.in(l, 'specMock', { base: mock.basePath, id: m.id })] : []),
      s.in(l, 'specUseNoEdit', p),
      s.in(l, 'specUseAdd', p),
      ...(mock ? [s.in(l, 'specUseGaps', p)] : []),
      s.in(l, 'specUseChange', p),
      '',
    ];
  }
  if (a?.local) {
    return [
      s.in(l, 'specHeading'),
      '',
      s.in(l, 'specLocalIntro', { file: a.local.replace(/\\/g, '/') }),
      '',
      s.in(l, 'specLocalFollow'),
      ...(mock ? [s.in(l, 'specMock', { base: mock.basePath, id: m.id })] : []),
      s.in(l, 'specLocalAdd'),
      '',
    ];
  }
  return [];
}

/** Petunjuk teks multi-baris (argumen terpotong lewat shim .cmd di Windows). */
export function multilineHint(id: string, locale: Locale = getProcessLocale()): string {
  return s.in(locale, 'multiline', { id });
}

/**
 * Isi bagian Prototyper (di antara penanda) untuk sebuah manifest. Bahasanya bahasa proses
 * (pengaturan), bukan bahasa request: isinya awet di folder prototype.
 */
export function prototyperSection(m: Manifest, home: string = resolveHome(), locale: Locale = getProcessLocale()): string {
  const id = m.id;
  const l = locale;
  const lines = [
    MARK_START,
    '## Prototyper',
    '',
    s.in(l, 'intro', { name: m.name, id, type: m.type }),
    s.in(l, 'autoGenerated'),
    '',
    s.in(l, 'commands', { id }),
  ];
  if (m.type === 'static') {
    const entry = path.posix.join(m.static.root.replace(/\\/g, '/'), m.static.index);
    const reload = s.in(l, m.static.inject && m.static.liveReload ? 'staticLiveReload' : 'staticRefresh');
    lines.push(s.in(l, 'staticMode', { reload, entry, spa: m.static.spa ? ' (SPA)' : '' }));
  } else {
    lines.push(s.in(l, 'commandMode', { run: m.command.run, id }));
    if (m.command.install) lines.push(s.in(l, 'install', { id, install: m.command.install }));
  }
  lines.push(
    s.in(l, 'noManifest'),
    '',
    ...designSystemLines(m, l),
    ...apiSpecLines(m, l),
    s.in(l, 'commentsHeading'),
    '',
    s.in(l, 'commentsIntro'),
    '',
    s.in(l, 'step1', { id }),
    s.in(l, 'step1Attachments'),
    s.in(l, 'step1Mentions'),
    s.in(l, 'step1Context', { id }),
    s.in(l, 'step2', { id }),
    s.in(l, 'step2NoResolve'),
    s.in(l, 'step3', { id }),
    s.in(l, 'step4', { id }),
    s.in(l, 'step5'),
    s.in(l, 'language'),
    '',
    multilineHint(id, l),
    '',
    s.in(l, 'shim', { shim: shimCommand(home) }),
    MARK_END,
  );
  return lines.join('\n');
}

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Ganti blok bertanda, atau tambahkan di akhir bila belum ada. */
export function upsertBlock(text: string, block: string): string {
  const start = text.indexOf(MARK_START);
  const end = text.indexOf(MARK_END, start);
  if (start >= 0 && end > start) return text.slice(0, start) + block + text.slice(end + MARK_END.length);
  const base = text.replace(/\s+$/, '');
  return base ? `${base}\n\n${block}\n` : `${block}\n`;
}

async function writeIfChanged(file: string, before: string | null, after: string): Promise<AgentFileAction> {
  if (before === after) return 'unchanged';
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, after, 'utf8');
  return before === null ? 'created' : 'updated';
}

/**
 * Pasang/perbarui petunjuk agent di folder prototype. Tidak pernah melempar error: kegagalan
 * menulis (mis. folder read-only) dilaporkan sebagai action "error" agar pendaftaran tetap jalan.
 */
export async function syncAgentFiles(dir: string, m: Manifest, opts: SyncOptions = {}): Promise<AgentFileResult[]> {
  const rel = instructionsFile(m);
  if (m.agent?.syncInstructions === false) return [{ file: rel, action: 'skipped' }];
  const out: AgentFileResult[] = [];
  const section = prototyperSection(m, opts.home, opts.locale);

  const instr = path.join(dir, rel);
  try {
    const before = (await readText(instr))?.replace(/^﻿/, '') ?? null;
    if (opts.onlyExisting && !before?.includes(MARK_START)) return [{ file: rel, action: 'missing' }];
    const after = before === null ? `# ${m.name}\n\n${section}\n` : upsertBlock(before, section);
    out.push({ file: rel, action: await writeIfChanged(instr, before, after) });
  } catch (err) {
    out.push({ file: rel, action: 'error', error: errorMessage(err) });
  }
  if (opts.onlyExisting) return out; // CLAUDE.md hanya berisi impor; tidak berubah antar versi

  // Claude Code membaca CLAUDE.md; impor file instruksi agar isinya sama.
  const claude = path.join(dir, 'CLAUDE.md');
  const importLine = `@${rel.replace(/\\/g, '/')}`;
  try {
    const before = (await readText(claude))?.replace(/^﻿/, '') ?? null;
    let after: string;
    if (before === null) after = `${importLine}\n`;
    else if (before.split(/\r?\n/).some((l) => l.trim() === importLine)) after = before;
    else after = upsertBlock(before, `${MARK_START}\n${importLine}\n${MARK_END}`);
    out.push({ file: 'CLAUDE.md', action: await writeIfChanged(claude, before, after) });
  } catch (err) {
    out.push({ file: 'CLAUDE.md', action: 'error', error: errorMessage(err) });
  }
  return out;
}

export function describeAgentFiles(results: AgentFileResult[]): string[] {
  return results.map((r) => `${r.file} ${t(r.action)}${r.error ? `: ${r.error}` : ''}`);
}
