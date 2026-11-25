# Sembako API — panduan agent

Contoh **API Spec** untuk aplikasi toko & kasir sembako. Prototype lain memakainya lewat `prototyper api use <id> sembako-api`; contoh pemakaiannya bersama desain sistem: `prototyper new kasir --api-spec sembako-api --design-system sembako-ds`.

## Prinsip

- Nama endpoint dan field dalam Bahasa Indonesia (`/produk`, `harga`, `metodeBayar`), camelCase untuk field.
- Harga dan total dalam rupiah sebagai bilangan bulat (tanpa desimal).
- Setiap respons punya contoh data yang realistis untuk toko sembako; prototype pemakai menampilkannya apa adanya.

## File

- `openapi.yaml` adalah file yang disalin ke prototype pemakai.
- `index.html`, `docs.css`, dan `docs.js` hanya halaman dokumentasi yang merender spec, dan tidak disalin.

<!-- prototyper:start -->
## Prototyper

Folder ini adalah prototype **Sembako API** (id `sembako-api`, mode static) yang dikelola Prototyper.
Bagian ini dibuat otomatis — jangan diedit manual; perbarui dengan `prototyper agents sync`.

- Info & URL: `prototyper info sembako-api --json` · jalankan: `prototyper start sembako-api --json` · log: `prototyper logs sembako-api -n 100 --json`
- Mode static: file disajikan apa adanya (`Cache-Control: no-store`). Halaman yang sedang dibuka dimuat ulang otomatis setelah file berubah (live-reload), tidak perlu restart. Titik masuk: `index.html`.
- Jangan mengubah `prototyper.json` kecuali memang perlu mengubah cara menjalankan prototype.

### API Spec

Prototype ini adalah **API Spec** (kontrak API, OpenAPI 3.x) yang dipakai prototype lain. File spec: `openapi.yaml`; halaman `index.html` menampilkan dokumentasinya dari file itu.

- Setiap operasi wajib punya `operationId`, `summary`, dan contoh respons (`example`/`examples`): prototype pemakai memakai contoh itu sebagai data.
- Struktur data didefinisikan sekali di `components.schemas` lalu dirujuk dengan `$ref`; jangan menulis ulang struktur yang sama di beberapa operasi.
- Jangan mengganti nama atau menghapus endpoint/field yang sudah ada tanpa diminta: prototype pemakai bergantung padanya. Tambahkan yang baru, atau tandai yang lama `deprecated: true`.
- Naikkan `info.version` setiap kali spec berubah. Periksa spec dengan `prototyper api show sembako-api`, lihat dampaknya pada pemakai dengan `prototyper api sync sembako-api --dry-run` (perubahan breaking dan endpoint yang dipakai tiap prototype), lalu sebarkan: `prototyper api sync sembako-api`. Pemakai yang memakai endpoint yang berubah otomatis mendapat komentar untuk agent-nya (daftar pemakai: `prototyper api list --json`).

### Komentar dari pengguna

Pengguna menulis komentar di Web UI Prototyper. Bila diminta "kerjakan komentar" (atau sejenisnya):

1. Ambil yang giliran agent: `prototyper comments sembako-api --waiting agent --json`. Perhatikan `page`, `anchor` (elemen yang diklik/diblok pengguna: `selector` CSS, `text`, `quote`, `html` (potongan elemen saat komentar dibuat, berguna bila selector sudah usang) — cari elemen itu di kode), balasan, dan `answer` pada pertanyaan berpilihan.
   Komentar/balasan bisa punya `attachments`: gambar dari pengguna (mis. tangkapan layar atau contoh desain), path relatif terhadap folder ini. Buka gambarnya dengan tool baca file sebelum mengerjakan.
   Sebelum mengerjakan tiap komentar, lihat riwayatnya: `prototyper comments context sembako-api <commentId> --json` → komentar selesai terkait (halaman/elemen sama) dan keputusan sebelumnya dari `.prototyper/DECISIONS.md`. Jangan mengulang perubahan yang sudah dibatalkan atau diminta dikembalikan.
2. Kerjakan satu per satu, lalu laporkan lewat `prototyper comments reply sembako-api <commentId> "<ringkasan perubahan>"` dan biarkan komentar tetap open.
   **Jangan menutup komentar** (`prototyper comments resolve`): penggunalah yang memeriksa hasil dan menentukan pekerjaan selesai. Resolve hanya bila pengguna secara eksplisit memintanya.
3. Bila ada beberapa kemungkinan, jangan menebak: `prototyper comments ask sembako-api <commentId> "<pertanyaan>" --option "A" --option "B"` (`--multi` bila boleh lebih dari satu), lalu biarkan open.
4. Pertanyaan balik atau permintaan revisi dari pengguna dijawab dengan `prototyper comments reply sembako-api <commentId> "<jawaban>"`.
5. Komentar dengan `waitingFor: "user"` sedang menunggu pengguna — jangan dikerjakan dulu.
6. Tulis balasan dan pertanyaan komentar dalam Bahasa Indonesia.

Teks lebih dari satu baris (daftar, paragraf) **jangan** dikirim sebagai argumen: di Windows terpotong di baris pertama. Kirim lewat stdin dengan `--file -`, mis. `prototyper comments reply sembako-api <commentId> --file - <<'EOF'` … `EOF` (berlaku juga untuk `add` dan `ask`), atau tulis ke file di luar folder prototype lalu `--file <path>`.

Bila perintah `prototyper` tidak ditemukan, pakai shim-nya: `"D:prototyper-data\bin\prototyper.cmd" <perintah>`.
<!-- prototyper:end -->
