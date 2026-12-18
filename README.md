# Sistem Distribusi Berbasis Web — PT Mentari Timur Prima Perkasa

Prototipe aplikasi capstone (224117136 · 224117139 · 222117029 · 222117008).
Stack: **NestJS 10 (Node.js + TypeScript, Express)** · **React 18 + TypeScript (Vite, Ant Design)** · **PostgreSQL 16** · **Prisma ORM** · **Nginx** · **Docker** · **Brevo Email API** · Google Cloud Compute Engine (asia-southeast2, Jakarta).

> Catatan: akses database memakai **Prisma ORM 7** dengan driver adapter `pg`. Skema ada di `apps/api/prisma/schema/`, migrasi di `apps/api/prisma/migrations/`. CDM dan PDM di Lampiran C buku Revisi 16 digambar dari struktur tabel yang sama.

Cara menjalankan ada di bagian [Menjalankan aplikasi](#menjalankan-aplikasi).

## Alur kerja

```
Sales        Buat penawaran (PN/...) -> isi PO Pelanggan (wajib, batas minimal di Pengaturan) -> Konfirmasi (SO/...)
                                                                |
             stok kurang ----------- pelanggan baru ----------- stok tersedia
                  |                        |                        |
Finance      Buat PO Principal       Terima pembayaran              |
             -> kirim               (DP / lunas)                    |
             -> bayar DP 30%               | wajib lunas            |
             -> konfirmasi                 |                        |
                  |                        v                        v
Operasional  Terima barang -------> Buat surat jalan -> Validasi surat jalan
                  |                                                 |
Finance      Catat tagihan (- DP),                                  v
             bayar sisa 70%      Buat invoice -> Posting -> Catat pembayaran
```

Satu sales order bisa menempuh beberapa jalur sekaligus. Keterangan **Berikutnya** di detail sales order menyebut langkah yang menunggu.

PO Principal baru bisa dikonfirmasi setelah uang muka 30% dibayar ke principal (**Bayar Uang Muka 30%** di halaman PO). Pimpinan dapat mengecualikan satu PO lewat **Konfirmasi tanpa Uang Muka** dengan alasan. Uang muka otomatis memotong tagihan principal saat diposting. Persennya diatur di Pengaturan → Syarat pesanan & pembayaran (0 = tidak wajib). Penerimaan barang bisa divalidasi dari Stok → Penerimaan Barang atau langsung dengan **Terima Barang** di halaman PO.

## Menjalankan aplikasi

### 1. Yang perlu dipasang

- **Docker** dengan Docker Compose. Di Mac boleh Docker Desktop, atau Colima (`brew install colima docker docker-compose`).
- **Git**, untuk mengambil kode.
- **Node.js 22+**, hanya untuk skrip data contoh dan pengujian (aplikasinya sendiri berjalan di dalam Docker).

### 2. Pertama kali

```bash
git clone https://github.com/SouXBT/mtpp.git
cd mtpp                          # nama folder harus "mtpp": nama volume data diambil dari nama folder
colima start                     # hanya bila memakai Colima; lewati bila Docker Desktop sudah menyala
cp .env.example .env             # lalu ganti DB_PASSWORD, JWT_SECRET, dan WEBHOOK_TOKEN
docker compose up -d --build     # pertama kali butuh beberapa menit
```

Buka **http://localhost:8080** dan masuk dengan salah satu akun contoh di bawah. Saat pertama menyala, backend menerapkan migrasi database lalu mengisi data awal (grup, hak akses, bagan akun, jurnal) beserta data contoh dasar (3 principal + gudang, 8 produk, 4 pelanggan, stok awal). Isi `SEED_DEMO=false` di `.env` untuk database tanpa data contoh.

`DB_PASSWORD` dipakai saat database pertama kali dibuat. Bila diganti sesudahnya, backend tidak bisa masuk ke database lama.

| Akun contoh | Grup |
| --- | --- |
| pimpinan@mtpp.co.id | Pimpinan |
| admin@mtpp.co.id | Admin |
| sales@mtpp.co.id | Sales |
| operasional@mtpp.co.id | Operasional |
| finance@mtpp.co.id | Finance |

Kata sandi semua akun contoh: `mtpp12345`. Ganti lewat menu **Profil** sebelum dipakai sungguhan.

### 3. Sehari-hari

| Keperluan | Perintah |
| --- | --- |
| Menyalakan (setelah komputer dinyalakan ulang) | `colima start` (bila Colima), lalu `docker compose up -d` |
| Melihat keadaan | `docker compose ps` |
| Menghentikan (data tetap aman) | `docker compose stop` |
| Melihat error backend | `docker compose logs --tail=50 api` |
| Memperbarui setelah `git pull` | cadangkan dulu (bagian 4), lalu `docker compose up -d --build` |

Perubahan struktur database diterapkan otomatis saat backend menyala. Bila migrasi gagal, backend tidak menyala; lihat `docker compose logs api`.

### 4. Cadangan dan pemulihan

Data disimpan di Docker volume `mtpp_dbdata` (database) dan `mtpp_storage` (lampiran), bukan di folder proyek, jadi menyalin folder proyek tidak ikut menyalin datanya.

```bash
# cadangkan database
docker compose exec -T db pg_dump -U mtpp mtpp > ~/mtpp-cadangan.sql

# pulihkan (MENGHAPUS data yang ada sekarang)
docker compose stop api web
docker compose exec -T db psql -U mtpp -d postgres -c "DROP DATABASE mtpp WITH (FORCE);" -c "CREATE DATABASE mtpp;"
docker compose exec -T db psql -U mtpp -d mtpp < ~/mtpp-cadangan.sql
docker compose start api web
```

Lampiran (volume `mtpp_storage`) tidak ikut dalam cadangan ini. Pemulihan dari cadangan harian di server: [`docs/restore.md`](docs/restore.md).

**Jangan dijalankan kecuali yakin:** `docker compose down -v` menghapus seluruh database dan lampiran, `colima delete` menghapus VM Docker beserta semua datanya. `docker compose down` tanpa `-v` aman.

### 5. Bila ada masalah

| Gejala | Penyelesaian |
| --- | --- |
| `Cannot connect to the Docker daemon` | Docker belum menyala: `colima start` atau buka Docker Desktop |
| http://localhost:8080 tidak terbuka | `docker compose ps`; bila belum jalan, `docker compose up -d` |
| Port 8080 sudah dipakai | cari programnya dengan `lsof -iTCP:8080 -sTCP:LISTEN`, atau ganti `8080` di bagian `ports` pada `docker-compose.yml` |
| Halaman terbuka tetapi login gagal | backend mungkin masih menyala; tunggu sebentar lalu cek `docker compose logs --tail=50 api` |
| Tampilan masih versi lama | muat ulang tanpa cache: Cmd + Shift + R (Mac) atau Ctrl + Shift + R |

### Data contoh katalog MTPP

```bash
API=http://localhost:8080/api KATALOG_SAJA=1 node apps/api/scripts/seed/mock-data.mjs
```

Mengisi 49 produk dari katalog website MTPP beserta principal, harga principal, pelanggan, stok awal, dan stok minimum per gudang. Harga dan stoknya bukan data sungguhan. Produk dan principal contoh dasar diarsipkan. Tanpa `KATALOG_SAJA=1` skrip juga membuat beberapa transaksi contoh bertanggal hari ini. Skrip menolak berjalan dua kali pada database yang sama.

**Transaksi 6 bulan ke belakang** (`mock-6-bulan.mjs`, setelah katalog tanpa transaksi contoh). Pembukuannya dibuat masuk akal untuk distributor sekelas MTPP:

- saldo awal modal disetor Rp 25,15 miliar di bank dan kas, sehari sebelum periode (`MODAL_BANK`, `MODAL_KAS`);
- sekitar 3–6 penawaran per minggu ditambah pesanan proyek rutin dari data MTPP Finance (Gardu PJD Unit 3 tiap dua bulan, Maintenance Elektrindo tiap bulan, Cubicle IBN Line B dengan DP 30%), omzet sekitar Rp 2–5 miliar per bulan;
- stok selalu datang dari pembelian: PO karena kekurangan SO dan **isi ulang stok minimum** tiap Senin, lalu uang muka 30% ke principal, penerimaan, tagihan, dan pembayaran principal;
- pelanggan lama dengan termin, masa tenggang, pembayaran tepat waktu, terlambat, dan sebagian, cicilan, pengingat, serta izin kirim Pimpinan; lima pelanggan baru dengan proforma, DP, dan pelunasan sebelum kirim;
- pembayaran pelanggan lewat bank, tunai hanya untuk tagihan kecil; beban operasional bulanan (sewa, listrik, ATK dan transportasi dari kas kecil, ongkos kirim, gaji, administrasi bank);
- setoran PPN masa tiap tanggal 15 bulan berikutnya (lebih bayar dikompensasikan ke masa berikutnya);
- di akhir periode semua produk dengan stok minimum berstatus aman (lewat PO yang diterima, bukan impor stok), dan periode sampai akhir bulan lalu dikunci.

Persediaan memakai metode periodik, jadi pembelian langsung menjadi beban: pada bulan-bulan awal pembelian lebih besar dari penjualan karena stok minimum diisi lebih dulu. Setiap dokumen bertanggal dan bernomor sesuai harinya, sehingga laporan per bulan, umur piutang, dan beranda terisi. API harus berjalan dengan `MOCK_DATE_HEADER=true` (stack uji sudah memakainya). Jalankan pada database baru di stack uji, jangan pada database utama:

```bash
API=http://localhost:8081/api KATALOG_SAJA=1 node apps/api/scripts/seed/mock-data.mjs
API=http://localhost:8081/api node apps/api/scripts/seed/mock-6-bulan.mjs   # DAYS=180 bawaan, END=tanggal akhir
```

### Data contoh dari awal tahun sampai hari ini

`apps/api/scripts/seed/data-setahun.sh` membangun data contoh (semua lunas, stok minimal stok minimum + 3) di stack uji port 8081, lalu menyimpannya ke `~/Downloads/mtpp-data-<awal>-sd-<akhir>`. Rentang lain: `START=2026-09-18 END=2026-12-18 apps/api/scripts/seed/data-setahun.sh`.

Memasangnya sebagai database utama (cadangkan dulu, data yang ada DIGANTI; `<folder>` = folder hasil skrip):

```bash
docker compose stop api
docker compose exec -T db psql -U mtpp -d postgres -c "DROP DATABASE mtpp WITH (FORCE);" -c "CREATE DATABASE mtpp;"
docker compose exec -T db pg_restore -U mtpp -d mtpp --no-owner < <folder>/mtpp.dump
docker run --rm -v mtpp-nav_storage:/src:ro -v mtpp_storage:/dst -v <folder>/lampiran.txt:/f.txt:ro \
  alpine sh -c 'while read f; do cp -p "/src/$f" "/dst/$f"; done < /f.txt'
docker compose start api
```

## Pengujian

Skrip yang menulis data dijalankan pada lingkungan uji terpisah di port 8081, bukan pada database utama:

```bash
# nyalakan lingkungan uji dengan database bersih
docker compose -p mtpp-nav -f docker-compose.yml -f infra/compose/test.yml up -d --build

# uji alur lewat API, berurutan pada database bersih
API=http://localhost:8081/api node tests/flows/demo-flow.mjs
API=http://localhost:8081/api node tests/flows/edge-flow.mjs
API=http://localhost:8081/api node tests/flows/collection-flow.mjs   # cicilan, masa tenggang

# uji aturan menu dan langkah berikutnya
cd apps/web && node --test src/app/nav.test.ts src/features/sales/nextSteps.test.ts && cd ../..

# uji lewat browser (sekali: cd tests/e2e && npm install)
node tests/e2e/nav-audit.mjs
node tests/e2e/alur-po-pelanggan.mjs
node tests/e2e/alur-surat-jalan.mjs
node tests/e2e/alur-berikutnya.mjs

# matikan dan hapus lingkungan uji
docker compose -p mtpp-nav -f docker-compose.yml -f infra/compose/test.yml down -v
```

`nav-audit.mjs` hanya membuka halaman, sehingga boleh dijalankan pada instance utama dengan `BASE=http://localhost:8080`.

## Menjalankan tanpa Docker (pengembangan)

Butuh Node.js 22+ dan PostgreSQL 16.

```bash
# backend
cd apps/api
cp .env.example .env            # isi DATABASE_URL
npm install
npm run build                   # prisma generate + nest build
npx prisma migrate deploy       # terapkan migrasi
npm start                       # http://localhost:3000/api  (data awal otomatis bila kosong)
# atau mode pengembangan: npm run dev

# frontend (terminal lain)
cd apps/web
npm install
npm run dev                     # http://localhost:5173  (proxy /api → :3000)
```

Perubahan skema: ubah berkas di `apps/api/prisma/schema/`, lalu `npm run db:migrate` (membuat migrasi baru di `apps/api/prisma/migrations/`). Dengan Docker, `prisma migrate deploy` dijalankan otomatis setiap backend dinyalakan.

## Email (Brevo)

Tanpa `BREVO_API_KEY`, email berjalan dalam **mode simulasi**: log email dibuat dan status `simulasi`, sehingga alur dapat diuji tanpa mengirim email sungguhan.
Dengan kunci Brevo, atur webhook transactional di Brevo ke `https://<domain>/api/email/webhook/<WEBHOOK_TOKEN>` untuk event *delivered, hard bounce, soft bounce, blocked, invalid, error*. Status masuk ke menu **Pengaturan → Email Keluar** dan tampil pada setiap dokumen.

## Perintah

| Keperluan | Perintah |
| --- | --- |
| Menjalankan di komputer sendiri | `docker compose up -d --build` lalu buka http://localhost:8080 |
| Pemeriksaan cepat: format, lint, tipe, uji unit | `npm install && npm run check` |
| Pemeriksaan penuh di lingkungan uji port 8081 | `tests/run-check.sh` |
| Menjalankan produksi | isi `COMPOSE_FILE=docker-compose.yml:infra/compose/production.yml` di `.env`, lalu `docker compose up -d --build` |

Produksi menolak berjalan bila `DB_PASSWORD`, `JWT_SECRET`, atau `WEBHOOK_TOKEN` kosong atau masih bawaan, tidak mengisi data contoh, dan aplikasinya hanya bisa diakses lewat Nginx di VM.

`tests/run-check.sh` membandingkan hasil dengan rekaman di `tests/baseline/expected` bila folder itu ada. Rekaman tidak disimpan di git dan bergantung pada tanggal, jadi buat dulu sebelum mengubah kode, pada hari yang sama: `tests/baseline/fresh-run.sh tests/baseline/expected /tmp/log`.

Setelah mengubah skema, jalankan `npm run db:gen-columns` di `apps/api`.

## Struktur proyek

```
apps/api        backend NestJS
  src/db          koneksi Prisma + penyesuai tipe, seed
  src/shared      auth & hak akses (group_permissions), penomoran, PPN, PDF, catatan/riwayat, file
  src/modules     auth, users, master, sales, purchasing, stock, billing, accounting,
                  email, records, settings, reports, dashboard, importer, public-api, documents
  prisma          schema dan migrasi SQL
  scripts         seed/mock-data.mjs (katalog contoh), seed/mock-6-bulan.mjs (transaksi 6 bulan), examples/api-client.mjs (contoh REST API)
apps/web        frontend React (warna website MTPP: merah #90241D, kuning, putih; logo matahari MTPP; Inter)
  src/app         titik masuk, Shell, login, menu, gaya
  src/features    satu folder per bagian: home, sales, purchasing, billing, stock, accounting, master, settings, reports, documents
  src/shared      komponen dan fungsi bersama: ui, Crud, Chart, Chatter, hooks, lib
infra           nginx/ (HTTPS di VM), backup/ (harian ke Cloud Storage), compose/ (test, production)
docs            restore.md (prosedur pemulihan), alur order (HTML/PDF), sitemap, screenshots, video alur
tests           flows/ (uji alur API), e2e/ (uji browser), baseline/ (rekaman pembanding)
```

## Modul dan penanggung jawab

Sama dengan bagian "Modul dan pemilik" di rencana build (berdasarkan Tabel 1.1 buku).

| Modul NestJS | Isi | Folder backend | Halaman frontend | PJ |
| --- | --- | --- | --- | --- |
| auth, users | Login, 5 grup, hak akses CRUD, profil dan kata sandi, tanda tangan | auth, users | Home (login, profil), Settings (pengguna, grup) | Marco |
| master | Pelanggan, alamat kirim, principal, gudang, produk, kategori, satuan, term of payment, pricelist jual, data perusahaan, impor data awal | master, importer, settings | Master, Settings (perusahaan, dokumen, impor) | Marco |
| sales | Penawaran, sales order, margin, salin, masa berlaku, pembatalan, proforma | sales | Sales | Marco |
| shared | Penomoran, PDF, lampiran, catatan, riwayat perubahan, aktivitas | shared, records | shared (Chatter, Crud, ui) | Marco dan Brivio |
| purchasing | PO Principal dari SO, pricelist principal, penerimaan dan susulan, dropship | purchasing | Purchasing | Brivio |
| stock | Stok per gudang, mutasi, stok minimum | stock (stock.service) | Stock (stok, minimum, mutasi) | Brivio |
| delivery | Surat jalan 3 lembar, pengiriman bertahap, jadwal kirim, blokir pelanggan baru belum lunas | stock (transfers.service) | Stock (surat jalan) | Shannon |
| email, REST API | Email API Brevo, webhook, email keluar, kirim ulang, API key | email, public-api | Settings (email keluar, API key) | Shannon |
| billing | Invoice, pembayaran, uang muka, tagihan dan pembayaran principal, status bayar PO | billing | Billing | Bryant |
| accounting | Bagan akun, jurnal otomatis dan penyesuaian, buku besar, neraca saldo, kas, rekonsiliasi bank | accounting | Accounting | Bryant |
| reports, dashboard | 12 laporan (3 per anggota) dan beranda per peran | reports, dashboard | Reports, Home | Semua |
| infra | Docker, Nginx HTTPS, deploy VM, cadangan harian | docker-compose.yml, infra, docs | – | Shannon |

## Pemetaan 60 fitur

**Seluruh peran** — Login dan akses menurut grup (`/login`, AuthGuard + `group_permissions`) · Dashboard per peran (`/`) · Dokumen berurutan (penawaran → SO → PO → penerimaan → surat jalan → invoice; PDF dwibahasa + tanda tangan) · Laporan dan filter (`/laporan`, 12 laporan; jumlah mengikuti grup: Pimpinan 12, Admin 12, Finance 7, Sales 5, Operasional 3) · Ekspor laporan (spreadsheet/PDF) · Pencarian dan filter favorit (bilah cari + ★ Favorit) · Catatan internal · Lampiran · Aktivitas terjadwal (lonceng di bilah atas) · Profil dan kata sandi (`/profil`).

**Pimpinan** — Term of payment pelanggan (data pelanggan) · Riwayat perubahan (tab Catatan dan Riwayat) · Pricelist penjualan · Laporan penjualan per periode/pelanggan/produk · margin · piutang jatuh tempo (belum JT, 1–30, 31–60, 61–90, >90) · pembelian dan utang principal · stok per gudang · kas · buku besar dan neraca saldo.

**Admin** — Memegang semua hak akses: semua menu (Baca/Buat/Ubah/Hapus), semua 12 laporan, dan harga pokok ·  Akun dan grup (matriks Baca/Buat/Ubah/Hapus) · Master pelanggan + alamat kirim · Master principal + gudang otomatis · Master produk · Arsip master (hapus ditolak bila sudah dipakai) · Pengaturan PPN, syarat, dan penomoran `<kode>/MTPP/<tahun>/<bulan>/<urut>` · Pencadangan (`infra/backup/backup.sh`, `docs/restore.md`) · Kategori dan satuan · Data perusahaan, logo, tanda tangan · Impor data awal (pelanggan, alamat, principal, produk, pricelist principal, stok awal, saldo awal akun, invoice & tagihan terbuka).

**Sales** — Surat penawaran · Margin (hanya Pimpinan/Sales/Finance, tidak tercetak) · Kirim email · Konfirmasi menjadi SO · Salin · Masa berlaku & tanda kedaluwarsa · Cetak PDF · Batal & kembali ke draf · Riwayat transaksi pelanggan · Status terkirim/tertagih per baris · PO Pelanggan dicatat di penawaran dan SO · teks Pembayaran bawaan penawaran baru: "DP 30% saat PO diterima, 70% sebelum barang dikirim" (tercetak saja, bukan tagihan DP; Sales dapat mengubahnya per penawaran) · keterangan "Berikutnya" di detail SO menunjukkan langkah yang menunggu (PO Principal, pembayaran, surat jalan, invoice).

**Operasional** — Pemantauan PO Principal & penerimaan terlambat · Barang masuk + bukti penerimaan · Stok fisik/terikat/bebas + mutasi · Surat jalan 3 lembar & pengiriman bertahap · Penerimaan susulan · Dropship · Stok minimum · Jadwal pengiriman & filter terlambat · Alamat kirim · Laporan stok & pengiriman · Buat Surat Jalan dari detail SO atau daftar Siap Dikirim · Operasional melihat harga beli di PO Principal; harga pokok dan margin di halaman SO tetap tersembunyi.

**Finance** — Pricelist & diskon principal · PO dari SO terkonfirmasi (kekurangan stok, satu PO per principal, dropship dipisah) · Uang muka ke principal sebelum PO dikonfirmasi (bawaan 30%, diatur di Pengaturan → Syarat pesanan & pembayaran; Pimpinan dapat mengecualikan per PO dengan alasan; dipotong otomatis dari tagihan principal) · Tagihan & pembayaran principal (status: menunggu barang → lunas) · Proforma invoice (persen ⇄ nominal, tanpa jurnal) · Invoice (DPP, PPN 12% × 11/12, terbilang, jatuh tempo) · Pembayaran & umur piutang (uang muka pelanggan baru dipakai otomatis) · Kas · Bagan akun & jurnal otomatis seimbang · Jurnal penyesuaian, pembalik, buku besar · Rekonsiliasi bank (impor CSV, cocok otomatis).

## Pembuat dokumen (menu Dokumen)

Tata letak semua PDF mengikuti MTPP Docs, dengan warna merah `#90241D`: kop dengan kontak rata kanan, judul besar dwibahasa, tabel bergaris tipis, deskripsi bertingkat (baris pertama tebal, berikutnya spesifikasi), terbilang Indonesia dan Inggris, kotak meterai otomatis pada kuitansi di atas Rp5.000.000.

Empat dokumen di luar alur transaksi dibuat lewat formulir dengan pratinjau PDF langsung: **Surat Resmi** (`SP`), **Berita Acara Serah Terima** (`BA`), **Berita Acara Commissioning** (`BC`), **Laporan Pemeliharaan** (`LM`). Tersedia pilih pelanggan, ambil dari sales order, katalog barang, duplikat, dan "Buat dari ini" yang membawa data ke jenis dokumen lain. Dokumen ini tidak memengaruhi stok maupun jurnal.

Penawaran, invoice, surat jalan, PO, proforma, dan kuitansi tetap dibuat dari transaksinya supaya stok, PPN, dan jurnal tetap benar. Profil perusahaan ada di **Pengaturan → Perusahaan**; syarat cetak di **Pengaturan → Format Cetak**.

## Aturan bisnis utama

- Pelanggan baru (ditetapkan Admin atau Pimpinan) wajib melunasi seluruh nilai SO sebelum surat jalan dapat dibuat atau divalidasi. Finance memilih **uang muka** (wajib mengisi tanggal pelunasan sisa, dicetak di proforma dan kuitansi) atau **lunasi langsung**; setiap pembayaran pelanggan wajib melampirkan bukti transfer (gambar/PDF). Riwayatnya ada di **Penagihan → Pembayaran → Per sales order** (uang muka ke-n, pelunasan, lunas langsung, uang muka hangus); penanda berakhir otomatis saat SO pertama lunas dan barangnya dikonfirmasi diterima seluruhnya; pembayaran sebelum invoice dicatat sebagai **Uang Muka Pelanggan** dan otomatis dipakai saat invoice diposting.
- PO Principal hanya dibuat dari SO yang sudah dikonfirmasi: kekurangan = sisa kirim − stok bebas − yang sudah dipesan.
- Stok bebas = stok fisik − stok terikat (sisa kirim SO berstatus Sales Order); stok tidak boleh minus. Surat jalan dibatasi stok bebas: SO yang lebih dulu dikonfirmasi berhak atas stok lebih dulu, dan surat jalan tetap di gudang tempat stoknya terikat. Persediaan periodik: mutasi stok tidak membuat jurnal.
- Harga pokok = harga principal yang berlaku (tanggal mulai terbaru, kuantitas minimum terbesar); harga pokok dan margin disaring di server untuk grup Admin dan Operasional.
- Jurnal yang sudah diposting tidak dapat diubah; pembatalan melalui jurnal pembalik. Pembayaran dibatalkan dari menu Penagihan supaya sisa tagihan ikut kembali.
- Tanggal *Berlaku sampai* penawaran wajib setelah tanggal penawaran (tidak boleh sama).
- SO tidak dapat dibatalkan selama PO Principal masih berjalan. Uang muka tidak dikembalikan: saat SO dibatalkan, uang muka yang belum terpakai **hangus** menjadi Pendapatan Lain-lain (4-2000), dan SO itu tidak dapat dikembalikan ke Draf.
- **Tutup sisa PO**: bila principal tidak mengirim sisanya, kuantitas PO menjadi sebesar yang diterima dan sisanya dapat dipesan ulang.
- **Uang muka pelanggan lama:** sebelum surat jalan, pelanggan lama wajib membayar uang muka minimal 30% dari total SO (diatur Admin di Pengaturan > Format Cetak > tab Penagihan, 0 = tanpa uang muka). Dicatat Finance lewat Catat Pembayaran (DP / Lunas) atau Proforma di SO, lalu dipotong dari invoice. Pelanggan baru tetap lunas sebelum kirim.
- **Dropship:**
  - satu sales order berisi barang gudang saja **atau** barang dropship saja; pesanan campuran dipecah menjadi dua penawaran (sistem menolak simpan dan konfirmasi SO campuran, form penawaran menampilkan peringatannya);
  - principal mengirim langsung ke pelanggan dengan surat jalan principal;
  - MTPP tetap menerbitkan surat jalan `DO/MTPP/...` sebagai dokumen ke pelanggan dan dasar invoice (PDF "Surat Jalan – Dropship", lembar 2 menyertai barang dari principal);
  - uang muka pelanggan minimal (bawaan 30%, sama dengan pengaturan uang muka pelanggan lama) ditagih sebelum PO dropship dikirim atau dibayari uang muka ke principal, untuk pelanggan lama maupun baru;
  - PO dropship dikonfirmasi setelah itu; konfirmasi menerbitkan surat jalan dropship dan principal mengirim barang. **Pelanggan baru harus melunasi sales order sebelum konfirmasi**, jadi barang baru dikirim dan surat jalan baru terbit setelah lunas; sampai syaratnya terpenuhi, tombol di PO dropship nonaktif dan halaman PO menampilkan kekurangannya;
  - setelah barang sampai, Operasional menekan **Konfirmasi Diterima Pelanggan** dan mencatat No. SJ principal, nama penerima, tanggal, dan bukti terima;
  - kartu **Alur dropship** di detail SO menunjukkan langkah yang sudah dan belum dijalankan, beserta peran dan dokumennya.
- **Nominal:** harga, diskon, dan kuantitas disimpan 2 desimal dan subtotal dihitung dari angka yang tersimpan (kuantitas paling sedikit 0,01). Pembayaran yang menyisakan Rp 0,01–0,50 melunasi dokumen, dan sisanya dibukukan sebagai selisih pembulatan pada jurnal pembayaran yang sama (dibalik bila pembayaran dibatalkan).
- **Saldo kas/bank minus:** pembayaran keluar, kas keluar, jurnal manual, atau pembatalan penerimaan yang membuat saldo akun kas atau bank di bawah nol tidak langsung dicatat. Muncul peringatan "Saldo akan minus" dengan saldo dan sisanya, dan transaksi baru dicatat bila pengguna memilih *Tetap lanjutkan* (mis. setoran pelanggan belum dicatat). Uang masuk tidak pernah ditahan.
- **Surat jalan gudang: Kirim lalu Konfirmasi Diterima.**
  - **Kirim (barang keluar):** stok berkurang dan status menjadi *Dalam Pengiriman*. Sopir dan kendaraan/No. polisi bisa diisi dan tercetak di surat jalan.
  - **Konfirmasi Diterima:** nama penerima, tanggal diterima, qty diterima, dan bukti terima (lembar 1 bertanda tangan, BAST, atau foto) diunggah. Status menjadi *Diterima*.
  - **Bukti belum ada:** pilih *bukti menyusul* (konfirmasi WhatsApp, telepon, atau foto) dengan catatan wajib. Status menjadi *Diterima – bukti menyusul* dan harus dilengkapi paling lambat 7 hari (diatur di Pengaturan > Format Cetak > tab Penagihan). Lewat batas, surat jalannya muncul di lonceng dan Beranda Operasional.
  - **Barang ditolak/rusak:** qty diterima yang lebih kecil dari qty dikirim dikembalikan ke stok gudang, dan sisa SO dapat dikirim ulang. Barang yang sudah ditagih tidak bisa ditolak sebelum invoice-nya dibalik.
  - **Invoice:** tetap boleh dibuat sebelum bukti terima ada, tapi diberi tanda. Setelan *Tahan invoice sampai bukti terima lengkap* menahannya untuk Finance (Pimpinan tetap boleh). Tanggal invoice tidak boleh sebelum tanggal surat jalan terakhir.
  - **Pelanggan baru** berhenti menjadi pelanggan baru setelah SO pertamanya lunas dan semua barangnya dikonfirmasi diterima (bukti menyusul ikut dihitung).
- **Penagihan → Menunggu Pembayaran:** daftar SO yang belum boleh dikirim karena pembayarannya (pelanggan baru belum lunas, termasuk yang baru membayar DP; pelanggan lama belum uang muka minimal), lengkap dengan kekurangannya dan tombol **Catat Pembayaran** sehingga Finance tidak perlu membuka SO satu per satu. SO keluar dari daftar begitu syaratnya terpenuhi.
- **Cicilan** (hanya pelanggan lama): Finance mengajukan jadwal 2–12 termin untuk sisa tagihan invoice, termin terakhir paling lambat 12 bulan setelah tanggal invoice; jadwal berlaku setelah disetujui pengguna dengan hak ubah Penagihan. Pembayaran dialokasikan ke termin terlama; umur piutang dihitung per termin. Jurnal tidak berubah.
- **Masa tenggang**: ditetapkan Pimpinan per pelanggan (0–90 hari; kosong = bawaan 7 hari di Pengaturan → Format Cetak → Penagihan). Setelah jatuh tempo + masa tenggang, konfirmasi SO memberi peringatan dan surat jalan baru ditahan, kecuali Pimpinan memberi **Izin Kirim** beralasan pada SO tersebut. Umur piutang tetap dihitung dari tanggal jatuh tempo; denda hanya teks pada invoice.
- **Masa tenggang proforma invoice**: bawaan 7 hari setelah tanggal proforma (Pengaturan → Format Cetak → Penagihan), paling sedikit 7 hari dan boleh diatur lebih lama, sampai 90 hari, baik bawaannya maupun per proforma. Batas bayarnya tercetak di PDF proforma sebagai *Bayar paling lambat*.
- **Stok rendah**: produk dengan stok bebas di bawah batas minimum muncul di lonceng pemberitahuan (dengan pop-up sekali per sesi) untuk peran yang dapat melihat stok, selain di beranda.
- **Status stok minimum** (Stok → Stok Minimum) memakai satu definisi untuk halaman itu, lonceng, Beranda, dan halaman Stok:
  - *Aman*: stok bebas ≥ batas.
  - *Sudah dipesan*: stok bebas < batas, tapi barang PO isi ulang yang belum datang menutupinya; PO-nya ditampilkan.
  - *Perlu dipesan*: belum cukup dan harus dipesan lewat Isi Ulang.
  - *Tidak bisa dipesan*: ada yang perlu diperbaiki (principal, harga, atau gudang), dengan alasannya.

  Operasional dapat melihat statusnya. Pemesanan ke principal dilakukan Finance.
- **Isi ulang stok minimum** (Pengadaan → Perlu PO Principal, Stok, atau Stok Minimum → *Isi Ulang Stok Minimum*): seperti reordering rule Odoo, produk yang proyeksi stok bebasnya (stok bebas ditambah barang PO yang belum datang) di bawah batas minimum dipesan sampai 2× minimum, satu PO per principal tanpa sales order. Barang yang sudah dipesan tidak dipesan dua kali.
- **Navigasi dokumen**: SO, PO, invoice, dan surat jalan menampilkan baris dokumen terkait (jumlah PO, surat jalan, invoice, tagihan, pembayaran, nilai yang sudah dibayar) di bawah toolbar; kotak *Berikutnya* di SO memuat tombol langkahnya sesuai peran; daftar SO punya kolom dan filter **Pembayaran** (lunas, sebagian, belum dibayar, lewat jatuh tempo). Semua pembayaran ada di **Penagihan → Pembayaran** (tab *Semua pembayaran* dan *Per sales order*). Menu *Surat & Berita Acara* menjadi **Dokumen**.
- **Pengaman akuntansi** (mengikuti validasi `account.move` Odoo): jurnal harus seimbang dan tidak bernilai nol, satu baris tidak boleh berisi debit dan kredit sekaligus, akun yang diarsipkan tidak dapat dipakai, baris piutang/utang wajib berpartner, jatuh tempo tidak sebelum tanggal dokumen, jurnal hanya dapat dibalik sekali, nomor tagihan principal tidak boleh dicatat dua kali, pencocokan mutasi bank harus sama nilai dan arahnya, dan **tanggal kunci periode** (Pengaturan → Format Cetak → Kunci periode) mencegah jurnal dibuat, diposting, dihapus, atau dibalik di periode yang sudah ditutup.

## REST API untuk aplikasi lain

Buat kunci di **Pengaturan → API Key**, lalu:

```bash
curl -H "X-API-Key: mtpp_xxx" http://localhost:8080/api/v1/sales-orders?state=sale
curl -H "X-API-Key: mtpp_xxx" http://localhost:8080/api/v1/invoices?paymentState=not_paid
curl -H "X-API-Key: mtpp_xxx" http://localhost:8080/api/v1/stock
```

Contoh klien Node.js: `apps/api/scripts/examples/api-client.mjs`.

## Produksi di Google Cloud

1. VM Compute Engine (e2-medium, Ubuntu 24.04, region asia-southeast2) dengan Docker + Docker Compose.
2. `git clone` ke `/opt/mtpp`, isi `.env` (`COMPOSE_FILE=docker-compose.yml:infra/compose/production.yml`, `JWT_SECRET` panjang dan acak, `SEED_DEMO=false`), `docker compose up -d --build`. Dengan `APP_ENV=production` backend menolak berjalan bila `JWT_SECRET` kosong atau masih bawaan; `SEED_DEMO=false` menyembunyikan akun contoh pada halaman login.
3. Nginx di VM untuk HTTPS: `infra/nginx/nginx-https.conf` + `certbot --nginx -d <domain>`.
4. Backup harian: buat bucket `gs://mtpp-backup`, beri service account VM akses tulis, lalu `crontab -e`:
   `15 1 * * * /opt/mtpp/infra/backup/backup.sh >> /var/log/mtpp-backup.log 2>&1`. Pemulihan: `docs/restore.md`.
