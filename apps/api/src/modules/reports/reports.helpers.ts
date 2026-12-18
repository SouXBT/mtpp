export interface Col {
  key: string;
  title: string;
  type?: 'money' | 'qty' | 'date' | 'pct' | 'text';
}

export const REPORT_TITLES: Record<string, string> = {
  penjualan_periode: 'Penjualan per Periode',
  penjualan_pelanggan: 'Penjualan per Pelanggan',
  penjualan_produk: 'Penjualan per Produk dan Principal',
  margin: 'Laporan Margin',
  pembelian_utang: 'Pembelian dan Utang Principal',
  pesanan_belum_diterima: 'PO Principal yang Belum Diterima',
  stok_gudang: 'Stok per Gudang',
  pengiriman: 'Pengiriman per Periode',
  umur_piutang: 'Umur Piutang',
  kas: 'Laporan Kas',
  status_bayar_po: 'Status Pembayaran PO Principal',
  buku_besar: 'Buku Besar dan Neraca Saldo',
};

// Urutkan baris laporan menurut satu kolom, naik (asc) atau turun (desc); nilai kosong selalu di akhir.
// Angka dibandingkan sebagai angka, teks menurut abjad Indonesia, tanggal (YYYY-MM-DD) sebagai teks.
export function sortRows<T extends Record<string, any>>(rows: T[], cols: Col[], sort?: string, dir?: string): T[] {
  const col = cols.find((c) => c.key === sort);
  if (!col) return rows;
  const sign = dir === 'desc' ? -1 : 1;
  const numeric = ['money', 'qty', 'pct'].includes(col.type || '');
  const empty = (v: any) => v === null || v === undefined || v === '';
  return [...rows].sort((a, b) => {
    const x = a[col.key],
      y = b[col.key];
    if (empty(x) || empty(y)) return empty(x) === empty(y) ? 0 : empty(x) ? 1 : -1;
    const d = numeric
      ? Number(x) - Number(y)
      : String(x).localeCompare(String(y), 'id', { numeric: true, sensitivity: 'base' });
    return sign * d;
  });
}
