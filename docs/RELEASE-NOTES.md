## Yang baru di 0.7.0

- **Komentar sebagai tab.** Tab **Daftar** berisi ringkasan satu baris tiap komentar; klik komentar (atau pin-nya di pratinjau) membukanya di tab sendiri yang hanya berisi percakapan itu. Kotak tulis membalas komentar di tab aktif (di tab Daftar: komentar baru), komentar baru langsung dibuka di tabnya, dan tab memberi tanda pesan baru dari agent, sedang dikerjakan, atau menunggu Anda. Tab yang terbuka dan posisi gulirnya disimpan per prototype di `localStorage` (`prototyper:cm-tabs:<id>`). Tutup tab dengan ✕, klik tengah, atau Delete; tab komentar yang dihapus ikut tertutup. Mode "Ciutkan/Bentangkan semua" dihapus.
- **Dropdown tab** (tombol **⌄ n**) muncul bila ada 4 tab atau lebih, atau bar tab meluber: daftar semua tab (pilih/tutup), **Tutup tab lain**, **Tutup semua tab**.
- **Menu ⋮ di kartu komentar** (tab Daftar): **Kerjakan** (bila menunggu agent), **Buka di tab**, **Edit komentar**, **Selesai**/**Buka lagi**, **Hapus komentar**, dengan aturan yang sama seperti tombol di percakapan (edit/hapus hanya sebelum ditanggapi agent).
- **Daftar komentar bertahap:** 10 komentar pertama, lalu **Tampilkan lagi** menambah 10 berikutnya; kembali ke 10 saat filter atau prototype berganti.
- **Deskripsi & tags di dialog Baru.** Tags diketik sebagai chip: Tab/Enter/koma menambah tag, Backspace menghapus yang terakhir, saran dari tag prototype lain. Tag dirapikan (tanpa `#`, spasi → `-`, tanpa duplikat, maks. 20 tag × 40 karakter). API: `tags` (array string) di `POST /api/prototypes/new`; CLI: `prototyper new <id> --tag <tag>` (boleh diulang atau dipisah koma).
- **Gaya Carbon:** `<select>` di dialog diganti dropdown buatan sendiri (`web/select.js`) sehingga daftar pilihan yang terbuka juga bergaya Carbon (di gaya Default mengikuti menu lain); menu agent, menu tab, dan menu ⋮ mengikuti pola menu Carbon; tombol pilih file bergaya tombol tersier; kolom tags seragam dengan kolom lain.

Pembaruan ke 0.7.0 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.6.0

- **Gaya IBM Carbon** untuk Web UI, di samping gaya *Default* yang tetap ada. Dipilih di dialog **Tampilan** (tombol tema di bawah sidebar, atau palet perintah: *Tampilan*, *Gaya: pakai IBM Carbon*); disimpan per browser di `localStorage` (`prototyper:style`). Mode terang/gelap/otomatis tetap terpisah dan berlaku untuk kedua gaya (Carbon g10 / g100). Gaya ini ada di `web/carbon.css` dan hanya aktif dengan `<html data-style="carbon">`. Font IBM Plex dipakai bila terpasang di sistem.
- **Perubahan perilaku:** klik tombol tema kini membuka dialog **Tampilan**. Ganti mode sekali klik tetap ada di palet perintah (*Tema: otomatis / terang / gelap*).
- **Mention project di komentar:** ketik `@` di kotak komentar/balasan/edit untuk memilih prototype, desain sistem, atau API Spec lain (↑/↓, Enter/Tab, Esc). `@id` di teks komentar tampil sebagai tautan ke project itu; id yang tidak terdaftar, alamat email, dan isi kode diabaikan.
- **Mention sebagai referensi agent:** saat agent dijalankan, project yang di-mention di komentar yang dikerjakan (dan di pesan) masuk ke prompt beserta path-nya, dengan instruksi untuk membaca saja. Claude Code mendapat `--add-dir <folder>` per project. `prototyper comments --json`, `comments context`, dan API komentar menyertakan `mentions` (`id`, `name`, `kind`, `path`); output teks CLI menampilkan baris referensi. Bagian Prototyper di `AGENTS.md` prototype ikut menjelaskannya (`prototyper agents sync`).
- Gaya Carbon: state disabled tombol (termasuk **Work on it** di bar agent dan di komentar) mengikuti warna disabled Carbon; footer sidebar tidak lagi meluber.

Pembaruan ke 0.6.0 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.5.0

- **API Spec** (`prototyper new <id> -t api-spec`): kontrak OpenAPI yang dipakai bersama prototype, dengan halaman dokumentasi offline bergaya Swagger (endpoint per tag, pencarian, deep link) yang bisa dikomentari per endpoint. Pasang ke prototype dengan `prototyper api use <prototype> <api-spec>` (atau `new … --api-spec <id>`), sebarkan dengan `prototyper api sync <api-spec>`. Prototype yang punya file OpenAPI sendiri: `prototyper api local`. Lihat juga `api list|show|status|detach|docs`. Folder spec baru: `PROTOTYPER_API_WORKSPACE`.
- **Mock API** di prototype static yang punya spec: `/__api/…` dijawab dari `example`/`examples` di spec (atau dibuat dari schema). Pilih respons dengan header `Prefer: code=404, example=<nama>, delay=800` atau query `__code`/`__example`/`__delay`. Atur dengan `apiSpec.mock` di `prototyper.json` (`false` atau `{ basePath, delayMs }`). Riwayat request ada di tab **Mock API** dan `prototyper api mock <id>`. Tombol **Coba** di halaman dokumentasi mengirim request ke mock dan menampilkan perintah curl-nya.
- **`api/client.js`** dibuat saat `api use`/`api sync`: satu fungsi fetch per `operationId`, ditambah `setBaseUrl`, `ApiError`, dan typedef JSDoc dari `components.schemas`.
- **Celah & usulan dua arah.** Request ke mock yang tidak cocok dengan spec (endpoint, method, parameter query, atau field body, termasuk yang bersarang) dicatat di `.prototyper/api-gaps.json` (`prototyper api gaps`). Kebutuhan pemakai diajukan dengan `prototyper api propose <id> "…" [-e "GET /…"] [--gap g1] [--copy] [--spec usulan.yaml]` atau tombol **Ajukan ke spec**, dan menjadi komentar `proposal` di API Spec (giliran agent). Dengan `--spec`, mock peminta menjawab endpoint usulan selama usulan masih open. Saat usulan ditutup, peminta mendapat komentar untuk `api sync`. Pantau dengan `prototyper api proposals <id>`.
- **Dampak perubahan spec.** `api sync` membandingkan versi lama dan baru spec (breaking / perlu dicek / aman) dan mencari pemakaian endpoint di kode pemakai. Hanya pemakai yang memakai endpoint yang berubah yang mendapat komentar `specChange` untuk agent. `--dry-run` menampilkan dampak tanpa menyalin, `--no-notify` tanpa komentar. Di Web UI, **Sebarkan**/**Sinkronkan** menampilkan pratinjau dampak dulu. Versi spec (`info.version`) salinan vs sumber tampil di status pemakai.
- **Salinan yang diubah di pemakai** (API Spec dan desain sistem) dicatat di `.prototyper/copies.json`. `sync`/`use` tidak menimpa salinan yang diubah (`modified`/`conflict`) tanpa `--force` (tombol **Timpa**). Perubahan di salinan API Spec bisa diajukan ke spec dengan `api propose --copy` (tombol **Ajukan perubahan ini**).
- `comments context` menyertakan bagian spec yang dirujuk komentar (operasi, skema, endpoint usulan, definisi terbaru untuk `specChange`).
- Komentar dan balasan dirender sebagai Markdown (aman, tanpa HTML mentah).
- Header panel komentar boleh turun baris di semua lebar layar, sehingga panel tidak lagi melebar saat ada 2 komentar atau lebih.
- Dependensi baru: `yaml`.

Pembaruan ke 0.5.0 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.4.3

- **Bahasa Inggris.** Web UI (termasuk skrip komentar di pratinjau), pesan error API, CLI (termasuk `--help`), tray Windows, bagian Prototyper di `AGENTS.md` prototype, dan halaman *Yang baru* kini tersedia dalam Bahasa Indonesia dan Inggris.
- **Pilihan bahasa** di header sidebar Web UI, menu klik kanan tray, atau `prototyper lang [auto|id|en]`. Disimpan di `<PROTOTYPER_HOME>/settings.json`; `auto` mengikuti bahasa browser (Web UI) atau OS (CLI, tray), bahasa lain menjadi Inggris. `PROTOTYPER_LANG` menimpa pengaturan. API: `GET`/`PUT /api/settings`, `lang` di `/api/health`.
- Versi Prototyper dipindah ke bawah logo sidebar.

Pembaruan ke 0.4.3 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.4.2

- **Asal penulis komentar.** Komentar, balasan, dan penyelesaian dari Web UI di komputer ini ditulis sebagai **Pengguna (PC ini)**. Dari HP yang dipasangkan, penulisnya adalah nama perangkat itu (default dari User-Agent, mis. *Android · Chrome*), dan `deviceId` ikut disimpan di `comments.json` sehingga nama yang tampil mengikuti nama perangkat terbaru. Browser HP tidak bisa membaca nama host atau ID perangkat, jadi nama diambil dari pairing.
- **Ganti nama perangkat** dari dialog **Hubungkan HP** (sebelumnya hanya lewat API `PATCH /api/devices/:id`).
- **Keamanan:** dari HP yang dipasangkan, `author` dan `role` di body request diabaikan, jadi HP tidak bisa menulis atas nama agent atau orang lain. CLI dan agent di komputer ini tetap bisa mengisi `--author`/`role`. Komentar lama tetap bertuliskan "pengguna".
- **Panel komentar mobile** tidak lagi meluber ke kanan: kolom panel dikunci selebar layar, baris judul (jumlah komentar + filter) boleh turun baris.

Pembaruan ke 0.4.2 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.4.1

- **Ekspor halaman ke PNG, JPG, dan PDF.** Tombol ekspor di bilah pratinjau (dan palet perintah): PNG/JPG dengan resolusi 1–3×, seluruh halaman atau layar saja, bisa disalin ke clipboard; PDF satu halaman seperti layar atau A4 cetak. Halaman dirender ulang oleh Edge/Chrome/Chromium headless (tanpa dependensi baru; `PROTOTYPER_BROWSER` untuk memaksa path browser) dan mengikuti pratinjau: ukuran & orientasi perangkat, tema terang/gelap, serta class/style/storage halaman agar tema dan status login ikut. Untuk agent: `prototyper export <id> -p /kasir -d mobile -o shot.png` (dan `GET /api/prototypes/:id/export`).
- **Edit & hapus komentar yang belum dikerjakan agent.** Komentar bisa diedit/dihapus selama masih open, ditulis pengguna, dan belum ada balasan agent; balasan biasa dari pengguna selama agent belum menanggapinya. Selama run agent mengerjakan komentar itu, edit/hapus dikunci. Teks yang diubah diberi tanda *(diedit)*. Juga dari HP yang sudah dipasangkan. API: `PATCH /api/prototypes/:id/comments/:cid`, `PATCH`/`DELETE …/comments/:cid/replies/:rid`.
- **Perubahan perilaku:** komentar yang sudah selesai atau sudah dibalas agent tidak bisa lagi dihapus dari Web UI/API. `prototyper comments rm` mengikuti aturan yang sama; tambahkan `--force` untuk tetap menghapus.
- **Daftar tray yang ringkas.** Popup tray (klik kiri) menampilkan 5 prototype dulu. **Tampilkan lagi** menambah 5 baris, **Tampilkan lebih sedikit** kembali ke 5. Saat diklik, tombolnya menampilkan loading singkat lalu tinggi popup berubah dengan animasi halus, tidak lagi melompat.
- **Label Prototype / Desain sistem.** Setiap baris di tray menampilkan jenisnya di bawah nama (biru untuk prototype, ungu untuk desain sistem) bersama statusnya. Label yang sama ada di Web UI: item sidebar, kartu Beranda, dan judul halaman prototype.
- Tombol palet perintah di footer sidebar kini berupa ikon (Ctrl K di tooltip), sehingga footer tidak lagi meluber keluar sidebar.
- Pairing HP: setelah kode diterima, halaman dimuat ulang dan langsung masuk Web UI. Dialog **Hubungkan HP** tidak meluber di layar sempit, dan kembali ke kode pairing bila HP yang baru terhubung dicabut. Petunjuk firewall di tray kini menyebut jaringan Private maupun Public.

Pembaruan ke 0.4.1 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.4.0

- **Edit dari HP lewat jaringan.** Nyalakan Mode LAN **Web UI + prototype** (tray, atau `prototyper serve --lan`), lalu di Web UI komputer klik ikon **HP** di bawah sidebar (atau palet perintah → *Hubungkan HP*). Pindai QR dengan kamera HP, atau buka alamatnya dan ketik kode 6 digit. Kode berlaku 5 menit, hanya sekali pakai, dan dibatalkan setelah 5 kali salah.
- HP yang terpasang bisa berkomentar (termasuk lampiran gambar), menjawab pertanyaan agent, menjalankan/menghentikan/membatalkan agent, serta start/stop/restart prototype. Hapus/daftarkan prototype, manifest, install, desain sistem, update, dan mematikan Prototyper tetap hanya dari komputer. Daftar HP terpasang ada di dialog yang sama, lengkap dengan tombol **Cabut**.
- **Perubahan perilaku `--lan`:** perangkat yang belum dipasangkan tidak bisa lagi membaca daftar prototype, komentar, atau log. Yang terbuka untuknya hanya halaman pairing.
- **Keamanan:** token HP disimpan di cookie `HttpOnly`, dan daemon hanya menyimpan hash-nya (`<PROTOTYPER_HOME>/devices.json`). API kini menolak request yang Origin-nya dari situs lain (CSRF) dan nama host selain IP, `localhost`, atau nama komputer (DNS rebinding). Nama host tambahan, mis. MagicDNS Tailscale, didaftarkan di `PROTOTYPER_ALLOWED_HOSTS` (dipisah koma).
- **Tampilan mobile.** Di layar ≤ 800px, sidebar menjadi laci (tombol ☰) dan panel komentar menjadi lembar dari bawah (tombol komentar, dengan jumlah komentar open). Tombol panah menyalakan mode komentar elemen: ketuk elemen di pratinjau, dan lembar komentar terbuka dengan elemen itu terlampir. Panel komentar di mobile yang sebelumnya terdorong jauh ke bawah sudah diperbaiki.
- Mode **Desktop** di pratinjau dirender selebar 1280px lalu diperkecil bila kotak pratinjau lebih sempit dari 1024px, jadi prototype tetap memakai tata letak desktop di HP.
- **Desain sistem.** `prototyper new <id> -t design-system` membuat token & komponen bersama. Pasang ke prototype dengan `prototyper ds use <prototype> <desain-sistem>` (atau `new … --design-system <id>`), sebarkan perubahan dengan `prototyper ds sync <desain-sistem>`. Prototype yang punya token/komponen sendiri: `prototyper ds local`. Semuanya juga tersedia di Web UI. Contoh: `examples/sembako-ds`.
- **Lampiran gambar** di komentar, balasan, dan pesan ke agent (PNG, JPG, GIF, WebP, SVG). Disimpan di `.prototyper/attachments/` dan diteruskan ke agent.
- Tombol **Pilih…** di dialog Buat baru / Daftarkan membuka dialog pilih folder/file bawaan OS.
- `prototyper update` memasang pembaruan tanpa tray, dan pembaruan diperiksa berkala. `prototyper lan <id> on|off` membuka akses LAN untuk satu prototype. `prototyper serve --detach` menjalankan daemon di latar. Teks komentar multi-baris bisa lewat `--file -` (stdin).

Pembaruan ke 0.4.0 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.3.11

- **Lanjut sesi agent (Claude Code).** Klik **Kerjakan** berikutnya pada prototype yang sama melanjutkan percakapan run sebelumnya, jadi agent ingat apa yang sudah dilihat dan diubahnya dan tidak perlu membaca ulang semuanya dari awal. Hasilnya lebih nyambung dan lebih hemat.
- Bar agent menampilkan **↻ Lanjutkan sesi · N run**. Klik untuk memulai **Sesi baru** pada run berikutnya.
- Sesi otomatis tidak dilanjutkan bila sudah lewat 24 jam (`PROTOTYPER_AGENT_RESUME_HOURS`, 0 = mati), bila perubahan run terakhir Anda batalkan, atau bila folder prototype berpindah. Bila sesinya sudah tidak ada di Claude Code, Prototyper otomatis mengulang dengan sesi baru.
- Sesi disimpan di `<PROTOTYPER_HOME>/agent-sessions.json`, jadi tetap bisa dilanjutkan setelah Prototyper dimulai ulang. Agent lain (Codex, Gemini, Copilot) selalu memulai sesi baru seperti sebelumnya.

- **Mode LAN dari tray.** Popup tray (klik kiri) dan menu klik kanan punya toggle **Mode LAN**. Saat dinyalakan, daemon dimulai ulang agar bisa dibuka dari HP/laptop lain di jaringan yang sama, dan prototype yang tadi berjalan dinyalakan lagi. Alamatnya (mis. `192.168.1.5:4000`) tampil di bawah toggle dengan tombol **Salin**. Pilihannya diingat. Seperti `--lan`, perangkat lain hanya bisa melihat; start/stop, komentar, dan agent tetap hanya dari komputer ini. Bila Windows meminta izin firewall, izinkan untuk jaringan Private.
- **LAN untuk prototype saja.** Di bawah toggle ada pilihan **Semua** / **Prototype saja**. *Prototype saja* membuka prototype ke jaringan (mis. `http://192.168.1.5:4101`), sedangkan Web UI Prototyper, komentar, dan log tetap hanya di komputer ini. Tombol **Salin** menyalin alamat prototype yang sedang berjalan. Dari terminal: `prototyper --lan-prototypes …` atau `PROTOTYPER_LAN=prototypes`.
- **Tampilan HP sama dengan pratinjau.** Prototype static tanpa `<meta name="viewport">` dulu tampil sebagai layout desktop yang diperkecil saat dibuka di HP, meskipun di pratinjau perangkat sudah tampil versi mobile. Sekarang meta itu disisipkan otomatis bila belum ada. Matikan dengan `"static": { "viewport": false }`.

Pembaruan ke 0.3.11 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.3.10

- **Riwayat & konteks komentar.** Setiap komentar yang diselesaikan dicatat satu baris di `.prototyper/DECISIONS.md` (tanggal · komentar · halaman · elemen · permintaan → hasil). Hasilnya diambil dari catatan saat menyelesaikan, atau dari laporan terakhir agent bila catatannya kosong. Komentar yang dibuka lagi dan perubahan agent yang dibatalkan juga tercatat.
- `prototyper comments context <id> <komentar> [--json]` (dan `GET /api/prototypes/:id/comments/:cid/context`) memberi agent konteks satu komentar: thread-nya, sampai 10 komentar selesai di halaman yang sama (yang elemennya sama lebih dulu), dan sampai 20 keputusan terkait. Petunjuk agent di `AGENTS.md` prototype dan prompt "Kerjakan" dari Web UI memintanya dijalankan sebelum mengerjakan komentar.
- Komentar elemen menyimpan potongan HTML elemen (`anchor.html`) saat dibuat, agar tetap bermakna bila selector sudah usang.
- **Arsip otomatis.** Komentar selesai yang lebih tua dari 30 hari dipindah ke `.prototyper/comments-archive/YYYY-MM.json` saat komentar disimpan. Atur dengan `"comments": { "archiveDays": N }` di `prototyper.json` (0 = tidak diarsipkan). `comments list --include-archive` / `?archive=1` menampilkannya lagi.

Pembaruan ke 0.3.10 mengubah kode server, jadi Prototyper dimulai ulang sekali. Petunjuk agent di folder prototype diperbarui otomatis saat Prototyper menyala.

## 0.3.9

- **Batalkan perubahan agent.** Sebelum agent mulai bekerja dari Web UI, Prototyper menyimpan checkpoint folder prototype. Bila agent mengubah file, bar agent menampilkan tombol **Batalkan (N file)** beserta daftar filenya. File yang diubah agent dikembalikan, file baru buatan agent dihapus. File lain yang Anda edit tidak ikut berubah.
- Bila file yang diubah agent sudah Anda edit lagi, Prototyper menampilkan daftarnya dan bertanya dulu sebelum menimpa.
- Komentar yang dikerjakan agent mendapat balasan bahwa perubahannya dibatalkan, lengkap dengan daftar file, dan giliran kembali ke Anda. Komentar yang sempat diselesaikan agent dibuka lagi. Agent berikutnya jadi tahu bahwa percobaan itu ditolak.
- Checkpoint butuh Git dan disimpan terpisah di `<PROTOTYPER_HOME>/checkpoints/`, jadi repo Git Anda (index, stash, branch) tidak disentuh. Tanpa Git, agent tetap jalan tanpa checkpoint. Checkpoint ikut dihapus saat prototype dihapus dari daftar. Matikan dengan `PROTOTYPER_AGENT_CHECKPOINT=0`.

Pembaruan ke 0.3.9 mengubah kode server, jadi Prototyper dimulai ulang sekali.

## 0.3.8

- **Live-reload untuk prototype static.** Halaman yang terbuka, di pratinjau Web UI maupun di tab browser biasa, dimuat ulang otomatis begitu file prototype berubah, misalnya saat agent selesai mengedit. Posisi scroll dipertahankan.
- Bila yang berubah hanya file `.css`, stylesheet diganti tanpa memuat ulang halaman, jadi isian form dan state lain tetap.
- Setiap muat ulang dicatat di log prototype. Matikan per prototype dengan `"static": { "liveReload": false }` di `prototyper.json`.

Pembaruan ke 0.3.8 mengubah kode server, jadi Prototyper dimulai ulang sekali. Prototype static yang sedang berjalan perlu di-restart agar live-reload aktif.

## 0.3.7

- **Ikon perangkat memantul saat diputar.** Saat orientasi pratinjau diputar (klik ikon tablet/mobile yang aktif), ikon itu berputar dengan efek memantul. Ikon lain tetap diam.

Dari 0.3.0–0.3.6 (exe atau MSI), tray cukup mengunduh paket aplikasi `prototyper-0.3.7-app-r1.tar.gz` (sekitar 0,6 MB). Dari 0.3.6, pembaruan ini hanya mengubah Web UI: tombolnya "Pasang", Prototyper dan prototype tetap berjalan, cukup muat ulang halaman Prototyper di browser.

## 0.3.6

- **Tombol "Pasang" untuk pembaruan Web UI.** Bila pembaruan yang diunduh tray hanya mengubah Web UI, tombolnya kini "Pasang", bukan "Mulai ulang": Prototyper dan prototype tetap berjalan, cukup muat ulang halaman Prototyper di browser. Pembaruan yang mengubah kode tetap bertuliskan "Mulai ulang".

Pembaruan ke 0.3.6 mengubah kode tray, jadi Prototyper dimulai ulang sekali.

## 0.3.5

- **Sembunyikan pratinjau tanpa memuat ulang.** Menyembunyikan lalu menampilkan pratinjau di Web UI tidak lagi memuat ulang halaman prototype, jadi posisi scroll, isian form, dan state lainnya tetap.
- Mode **Komentari** otomatis berhenti saat pratinjau disembunyikan.

Dari 0.3.3 ke atas, pembaruan ke 0.3.5 hanya mengubah Web UI dan dipasang tanpa restart.

## 0.3.4

- **Notifikasi tray benar-benar bisa dimatikan.** Bila "Tampilkan notifikasi" tidak dicentang, notifikasi pembaruan, konfirmasi startup, dan info lain kini ikut diam. Sebelumnya hanya notifikasi status prototype yang mati.
- Yang tetap tampil hanya error dari aksi yang Anda klik sendiri (mis. gagal memasang pembaruan), agar kegagalan tidak terjadi diam-diam.

Pembaruan ke 0.3.4 mengubah kode tray, jadi Prototyper dimulai ulang sekali.

## 0.3.3

- **Pembaruan Web UI tanpa restart.** Pembaruan dari tray yang hanya mengubah Web UI kini dipasang tanpa mematikan daemon maupun prototype yang sedang berjalan: cukup muat ulang halaman Prototyper di browser. Pembaruan yang mengubah kode tetap memulai ulang Prototyper seperti biasa.
- Paket aplikasi dipasang lebih dulu selagi Prototyper berjalan; bila pemasangan gagal, tidak ada yang dihentikan.

Pembaruan ke 0.3.3 sendiri masih memulai ulang sekali; sesudahnya, pembaruan khusus Web UI berlaku tanpa restart.

## 0.3.2

- Popup klik kiri tray kini menampilkan versi Prototyper yang sedang berjalan di samping judul.

## 0.3.1

- Halaman **Yang baru** di Web UI kini dibuka dengan klik nomor versi di samping logo; titik kecil di samping versi menandai perubahan yang belum dilihat. Item di sidebar dan palet perintah dihapus. Menu tray tetap ada.
- Ikon tombol agent **Kerjakan** kembali seperti semula.
- Berkas `.wixpdb` tidak lagi ikut di halaman rilis.

## 0.3.0 (sejak 0.2.0)

- **Installer MSI (Windows).** `prototyper-<versi>-win-x64.msi` memasang Prototyper per pengguna tanpa hak admin (default `%LOCALAPPDATA%\Programs\Prototyper`): shortcut Start Menu, PATH pengguna, dan tray langsung menyala setelah dipasang. Uninstall menutup tray, daemon, dan prototype lebih dulu, serta menghapus "jalankan saat startup".
- **Pembaruan lebih kecil dari tray.** Bila exe tidak perlu diganti, tray cukup mengunduh paket aplikasi `prototyper-<versi>-app-r<runtime>.tar.gz` (sekitar 0,6 MB) alih-alih exe penuh. Aplikasi yang gagal dimuat otomatis kembali ke versi bawaan exe. Instalasi MSI diperbarui lewat MSI. Dari 0.2.0, tray mengunduh exe penuh sekali.
- **Halaman Yang baru**: klik nomor versi di Web UI, atau dari menu klik kanan tray.
- Perintah `prototyper quit`: tutup tray, daemon, dan semua prototype sekaligus.
- Popup tray tertutup saat mengklik di luar popup, dan popup/menu tidak lagi muncul di Alt+Tab maupun taskbar.

## Pilih berkas unduhan

| OS | Biner tunggal (tanpa Node) | Portable (tanpa Node) | Lewat npm (butuh Node ≥ 22.12) |
|---|---|---|---|
| Windows x64 | `prototyper-<versi>-win-x64.exe` | `prototyper-<versi>-win-x64-portable.zip` | `prototyper-<versi>.tgz` |
| Linux x64 (Ubuntu, dll.) | `prototyper-<versi>-linux-x64.tar.gz` | `prototyper-<versi>-linux-x64-portable.tar.gz` | `prototyper-<versi>.tgz` |
| Linux arm64 | `prototyper-<versi>-linux-arm64.tar.gz` | `prototyper-<versi>-linux-arm64-portable.tar.gz` | `prototyper-<versi>.tgz` |
| macOS Apple Silicon | `prototyper-<versi>-macos-arm64.tar.gz` | `prototyper-<versi>-macos-arm64-portable.tar.gz` | `prototyper-<versi>.tgz` |
| macOS Intel | `prototyper-<versi>-macos-x64.tar.gz` | `prototyper-<versi>-macos-x64-portable.tar.gz` | `prototyper-<versi>.tgz` |

- **Windows**: selain biner tunggal ada installer `prototyper-<versi>-win-x64.msi` (per pengguna, tanpa admin; menambahkan shortcut Start Menu dan PATH).
- **Biner tunggal**: satu file berisi Node.js + Prototyper (sekitar 90 MB). Cukup diunduh lalu dijalankan.
- **Portable**: folder berisi `node`, `app/`, dan peluncur `prototyper` / `prototyper.cmd`. Ukuran unduhan lebih kecil, isinya bisa dilihat, dan tidak perlu diinstal.
- **npm**: untuk yang sudah punya Node. Perintah `prototyper` terpasang global.

Prototype mode command (template `vite-vanilla` / `vite-react`) tetap butuh Node.js + npm di PATH. Prototype static tidak butuh Node.

### Windows

```powershell
# installer (disarankan): dobel-klik, atau tanpa wizard
msiexec /i prototyper-<versi>-win-x64.msi /passive

# biner tunggal: taruh di folder yang ada di PATH, misalnya D:\Tools
Rename-Item prototyper-<versi>-win-x64.exe prototyper.exe
prototyper --version

# portable: ekstrak zip, lalu tambahkan foldernya ke PATH
prototyper.cmd --version

# npm
npm install -g .\prototyper-<versi>.tgz
```

Bila `prototyper.exe` di-dobel-klik dari Explorer, Prototyper berjalan sebagai ikon di tray Windows: daemon ikut dinyalakan, lalu jendela konsolnya tertutup sendiri. Klik kiri ikon untuk status dan daftar prototype, klik kanan untuk menu (buka Web UI, jalankan saat startup, periksa pembaruan, keluar), dan klik dua kali untuk membuka Web UI (http://localhost:4000). Perintah lain dijalankan dari terminal (`prototyper --help`).

Karena biner belum ditandatangani, Windows SmartScreen bisa memperingatkan. Pilih **More info → Run anyway**.

### Linux / macOS

```sh
# biner tunggal
tar -xzf prototyper-<versi>-linux-x64.tar.gz      # menghasilkan ./prototyper
mkdir -p ~/.local/bin && mv prototyper ~/.local/bin/
prototyper --version

# portable
tar -xzf prototyper-<versi>-linux-x64-portable.tar.gz
ln -s "$PWD/prototyper-<versi>-linux-x64-portable/prototyper" ~/.local/bin/prototyper

# npm
npm install -g ./prototyper-<versi>.tgz
```

Di macOS, file yang diunduh lewat browser diberi tanda karantina dan Gatekeeper akan menolak menjalankannya. Hapus tandanya sekali:
`xattr -d com.apple.quarantine ~/.local/bin/prototyper` (untuk versi portable: `xattr -dr com.apple.quarantine <folder>`).

Periksa integritas dengan `SHA256SUMS.txt`.
