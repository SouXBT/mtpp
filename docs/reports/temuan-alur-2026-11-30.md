# Temuan alur janggal (30 November 2026)

Sumber: pengujian pemilik di stack redesign (:8081, branch `feat/ui-redesign`), pemeriksaan data dengan SQL baca-saja, dan pembacaan kode. Kolom **Status** diperbarui saat temuan dikerjakan.

| # | Temuan | Bukti | Status |
|---|---|---|---|
| 1 | Catat Pembayaran yang dibuka lagi setelah DP masih memilih "Uang muka (DP)" 30% dari sisa, bukan pelunasan. Akibatnya pelanggan tercatat membayar tiga kali. | SO/MTPP/2026/11/0024: DP Rp 549,45 jt → DP Rp 384,6 jt → pelunasan Rp 897,4 jt. `AdvanceModal` (`apps/web/src/features/sales/Sales.tsx`). | Dikerjakan: bila sudah ada pembayaran, bawaannya "Lunasi sisa". |
| 2 | Pelanggan lama yang sudah membayar DP tidak bisa melunasi lewat SO, karena tombol Catat Pembayaran hilang setelah DP minimal terpenuhi. Sisanya hanya bisa dibayar lewat invoice. | `needsPay` di `Sales.tsx`. | Menunggu keputusan pemilik. |
| 3 | Riwayat SO pelanggan lama tertulis "sisa … dilunasi paling lambat -" (tanggal kosong). | SO 0018–0025; pesan pembayaran DP di `billing.service.ts`. | Dikerjakan: "sisa ditagih lewat invoice sesuai term of payment". |
| 4 | Surat jalan dropship: tidak jelas siapa yang menerbitkan, tidak ada No. SJ principal maupun bukti terima, teks SO memakai alur gudang, dan PDF mencetak "Lembar 2 – Gudang". | `createDropship` (`transfers.service.ts`), `nextSteps.ts`. | Dikerjakan (rencana B). |
| 5 | Stok minimum: "Stok rendah" memakai stok bebas < minimum, sedangkan tombol Isi Ulang memakai (stok bebas + barang dalam perjalanan) < minimum. Akibatnya tanda merah muncul tapi tombolnya nonaktif. Halaman Stok Minimum tanpa status dan tanpa tombol, dan Operasional tidak tahu siapa yang memesan. | `replenishPlan` (`purchasing.service.ts`), `StockRules` (`Stock.tsx`), `Shell.tsx`. | Dikerjakan (rencana C). |
| 6 | Validasi surat jalan gudang langsung dianggap sampai. Tidak ada status dalam pengiriman, nama penerima, tanggal diterima, bukti terima (lembar 1 bertanda tangan), sopir/kendaraan, atau qty ditolak, dan tidak ada jalan keluar bila barang diterima tapi buktinya belum ada. | `validate` (`transfers.service.ts`); kotak "Diterima oleh" di PDF tidak pernah dicatat balik. | Dikerjakan (rencana D). |
| 7 | Tanggal invoice bisa lebih awal dari tanggal barang dikirim. | invoice dari SO (`billing.service.ts`). | Dikerjakan: tanggal invoice ≥ tanggal surat jalan terakhir yang ditagih. |
| 8 | SO yang barangnya sudah terkirim penuh tidak diingatkan untuk ditagih. Di :8081 ada 7 SO masih "siap ditagih", termasuk SO/0024 yang sudah lunas. | SQL :8081. | Dikerjakan: kartu "Siap Ditagih" di Beranda Finance. |
| 9 | Admin bisa menyetujui jadwal cicilan yang diajukannya sendiri (tanpa pemeriksaan empat mata). | Uji N6. | Menunggu keputusan pemilik. |
| 10 | Pembayaran bank tidak dicek terhadap saldo, sehingga saldo bisa minus. | Uji di stack tanpa saldo awal. | Dikerjakan (1 Des 2026): transaksi yang membuat saldo kas/bank minus memunculkan peringatan dan baru dicatat setelah dikonfirmasi. |
| 11 | SO yang dibatalkan untuk mengubah baris membuat DP hangus, dan SO itu tidak bisa dikembalikan ke Draf. | `forfeitAdvances` (`sales.service.ts`). | Menunggu keputusan: hangus, dipindah ke SO salinan, atau dikembalikan. |
| 12 | Catatan lama: laba-rugi persediaan periodik, kode akun masih bisa diubah, teks PO "Sisa utang Rp 0" setelah DP, kolom catatan di Atur Cicilan. | Putaran uji sebelumnya. | Tercatat. |
| 13 | Halaman Stok Minimum menampilkan angka (mis. "3", "4", "7") sebagai nama produk untuk aturan milik produk yang sudah diarsipkan. | Ditemukan saat uji tampilan di stack uji. | Dikerjakan: nama produk tetap tampil, ditandai "(diarsipkan)". |
