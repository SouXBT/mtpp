// Alur dosen: pesan melebihi stok -> Perlu PO Principal -> PO -> penerimaan -> surat jalan. Setiap langkah memeriksa
// angka di halaman terkait (Stok per Gudang, Perlu PO Principal, baris SO, detail PO, keterangan SO), termasuk bahwa
// halaman yang sudah terbuka menampilkan angka baru tanpa muat ulang saat tab browser aktif lagi.
// MENULIS DATA: hanya untuk instance uji mtpp-nav (8081). Playwright headless.
import { chromium } from 'playwright';
const BASE = (process.env.BASE || 'http://localhost:8081').replace(/\/$/, '');
if (new URL(BASE).port !== '8081') {
  console.error('Ditolak: hanya port 8081');
  process.exit(2);
}
const SANDI = 'mtpp12345';
let gagal = 0;
const cek = (ok, m) => {
  console.log(`${ok ? '  ✓' : '  ✗'} ${m}`);
  if (!ok) gagal++;
};
const tok = {};
for (const a of ['sales', 'finance', 'operasional']) {
  const r = await (
    await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: `${a}@mtpp.co.id`, password: SANDI }),
    })
  ).json();
  tok[a] = r.accessToken || r.access_token || r.token;
}
const api = async (t, method, path, body) => {
  let payload;
  const headers = { Authorization: `Bearer ${t}`, 'x-confirm-negative-balance': '1' };
  if (method === 'POST' && path === '/payments') {
    // pembayaran pelanggan wajib disertai bukti transfer
    payload = new FormData();
    for (const [k, v] of Object.entries(body)) payload.append(k, String(v));
    payload.append('file', new Blob(['%PDF-1.4 bukti uji'], { type: 'application/pdf' }), 'bukti.pdf');
  } else if (body) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const r = await fetch(`${BASE}/api${path}`, { method, headers, body: payload });
  const x = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${x.slice(0, 200)}`);
  return x ? JSON.parse(x) : null;
};

// produk stok dengan stok bebas kecil; pesanan melebihi stok sebanyak LEBIH
const LEBIH = 5;
const stok0 = await api(tok.operasional, 'GET', '/stock');
const row0 = stok0.find((r) => r.free > 0 && r.free < 50 && r.minQty != null && !r.reserved);
if (!row0) throw new Error('Tidak ada produk stok yang cocok untuk uji');
const qty = row0.free + LEBIH;
const pel = (await api(tok.sales, 'GET', '/partners?kind=customer')).find((c) => !c.mtppIsNewCustomer);
const q = await api(tok.sales, 'POST', '/sales-orders', {
  partnerId: pel.id,
  lines: [{ productId: row0.productId, productUomQty: qty }],
});
console.log(`Produk ${row0.code}: stok bebas ${row0.free}, dipesan ${qty} (lebih ${LEBIH})`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.locator('input').first().fill('admin@mtpp.co.id');
await page.locator('input[type=password]').fill(SANDI);
await page.keyboard.press('Enter');
await page.waitForFunction(() => !location.pathname.startsWith('/login'), null, { timeout: 15000 });
const idle = () => page.waitForLoadState('networkidle').catch(() => {});
const buka = async (path) => {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await idle();
  await page.waitForTimeout(600);
};
// tab browser aktif lagi: halaman yang terbuka memuat ulang datanya diam-diam
const aktifLagi = async () => {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(400);
  await idle();
  await page.waitForTimeout(400);
};
// baris Stok per Gudang: Produk, Gudang, Fisik, Siap kirim, Inden, Bebas, Dalam pemesanan, Minimum, Satuan, Status
const stokBaris = async () => {
  const tr = page.locator('tbody tr', { hasText: row0.code }).first();
  await tr.waitFor({ timeout: 10000 });
  const td = (await tr.locator('td').allInnerTexts()).map((x) => x.trim());
  const n = (s) => (s === '-' ? 0 : Number(String(s).replace(/\./g, '').replace(',', '.')));
  return { fisik: n(td[2]), siap: n(td[3]), inden: n(td[4]), bebas: n(td[5]), pesan: n(td[6]) };
};
const teksSO = async () =>
  (await page.locator('main, .ant-layout-content, body').first().innerText()).replace(/\s+/g, ' ');

// 1. penawaran (belum ada PO pelanggan): kolom kurang tampil, tetapi belum masuk Perlu PO Principal
await buka(`/penjualan/${q.id}`);
cek((await teksSO()).includes(`kurang ${LEBIH}`), `penawaran: baris menampilkan kurang ${LEBIH}`);
await buka('/pengadaan/perlu-pesanan');
cek(!(await page.locator('tbody tr', { hasText: q.name }).count()), 'penawaran belum masuk Perlu PO Principal');

// 2. SO dikonfirmasi dengan PO pelanggan: masuk Perlu PO Principal, stok menunjukkan inden
await api(tok.sales, 'POST', `/sales-orders/${q.id}/confirm`, { clientOrderRef: 'PO-UJI-STOK' });
const so = await api(tok.sales, 'GET', `/sales-orders/${q.id}`);
await buka('/pengadaan/perlu-pesanan');
cek((await page.locator('tbody tr', { hasText: so.name }).count()) > 0, 'SO terkonfirmasi masuk Perlu PO Principal');
await buka(`/stok?q=${encodeURIComponent(row0.code)}`);
let s = await stokBaris();
cek(
  s.inden === LEBIH && s.siap === row0.free && s.pesan === 0,
  `stok: siap ${s.siap}, inden ${s.inden}, dipesan ${s.pesan}`,
);

// 3. PO principal dibuat dan dikonfirmasi dari "tab lain": halaman Stok yang terbuka ikut berubah
if (so.payment.dpMet === false)
  await api(tok.finance, 'POST', '/payments', {
    saleId: q.id,
    amount: Math.ceil(so.payment.dpNeeded - so.payment.amount),
    kind: 'dp',
    method: 'BNK',
  });
const [po] = await api(tok.finance, 'POST', `/purchase-orders/from-sale/${q.id}`);
await api(tok.finance, 'POST', `/purchase-orders/${po.id}/send`, {});
const pod = await api(tok.finance, 'GET', `/purchase-orders/${po.id}`);
if (pod.dp?.due > 0.5)
  await api(tok.finance, 'POST', '/payments', { purchaseId: po.id, amount: pod.dp.due, kind: 'dp', method: 'BNK' });
await api(tok.finance, 'POST', `/purchase-orders/${po.id}/confirm`);
await aktifLagi();
s = await stokBaris();
cek(s.pesan === LEBIH && s.fisik === row0.free, `tanpa muat ulang: dalam pemesanan ${s.pesan}, fisik tetap ${s.fisik}`);

// 4. detail PO: langkah Pesanan, banner barang belum diterima dengan tautan penerimaan, stok bebas di samping qty
await buka(`/pengadaan/${po.id}`);
let t = await teksSO();
cek(
  t.includes('Barang belum diterima: Operasional perlu memvalidasi Penerimaan Barang'),
  'PO: banner barang belum diterima',
);
cek((await page.locator('a[href^="/stok/dok/"]').count()) > 0, 'PO: tautan ke dokumen penerimaan');
cek(t.includes('Dibutuhkan SO') && t.includes('Stok bebas'), 'PO: kolom Dibutuhkan SO dan Stok bebas');
cek(
  (await page.locator('.statusbar .ant-segmented-item-selected').first().innerText()).includes('Pesanan'),
  'PO: langkah Pesanan',
);

// 5. SO menunggu barang; penerimaan divalidasi dari tab lain -> keterangan dan kolom stok SO berubah
await buka(`/penjualan/${q.id}`);
cek((await teksSO()).includes('Menunggu barang dari principal'), 'SO: menunggu barang dari principal');
cek((await teksSO()).includes(`inden ${LEBIH}`), `SO: baris menampilkan inden ${LEBIH}`);
const rec = (await api(tok.operasional, 'GET', `/transfers?kind=incoming&purchaseId=${po.id}`)).find(
  (x) => !['done', 'cancel'].includes(x.state),
);
await api(tok.operasional, 'POST', `/transfers/${rec.id}/validate`, {});
await aktifLagi();
t = await teksSO();
cek(
  !t.includes('Menunggu barang dari principal'),
  'tanpa muat ulang: keterangan menunggu barang hilang setelah diterima',
);
cek(t.includes('cukup'), 'tanpa muat ulang: baris SO menunjukkan stok cukup');
await buka(`/pengadaan/${po.id}`);
cek(
  (await page.locator('.statusbar .ant-segmented-item-selected').first().innerText()).includes('Diterima'),
  'PO: langkah Diterima',
);
await buka(`/stok?q=${encodeURIComponent(row0.code)}`);
s = await stokBaris();
cek(
  s.fisik === qty && s.inden === 0 && s.siap === qty && s.pesan === 0,
  `stok setelah diterima: fisik ${s.fisik}, siap ${s.siap}`,
);

// 6. surat jalan: Kirim nonaktif sampai dicetak; setelah dikirim, stok fisik dan terikat berkurang
const [sj] = await api(tok.operasional, 'POST', `/transfers/from-sale/${q.id}`);
await buka(`/stok/dok/${sj.id}`);
cek(
  await page.getByRole('button', { name: 'Kirim (barang keluar)', exact: true }).isDisabled(),
  'surat jalan: Kirim nonaktif sebelum dicetak',
);
await api(tok.operasional, 'POST', `/transfers/${sj.id}/print`, {});
await api(tok.operasional, 'POST', `/transfers/${sj.id}/validate`, {});
await buka(`/stok?q=${encodeURIComponent(row0.code)}`);
s = await stokBaris();
cek(s.fisik === 0 && s.siap === 0 && s.inden === 0, `stok setelah dikirim: fisik ${s.fisik}, terikat 0`);

await browser.close();
console.log(gagal ? `\nalur-stok: ${gagal} pemeriksaan gagal` : '\nalur-stok: semua pemeriksaan lulus');
process.exit(gagal ? 1 : 0);
