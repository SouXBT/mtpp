// Rekam video 4 jalur order. MENULIS DATA: hanya stack uji mtpp-nav (8081).
// Pakai (stack uji, DB segar): node tests/e2e/video-alur.mjs <A|B|C|D> <folder-keluaran>
// Hasil .webm diubah ke MP4 di docs/video/ dengan ffmpeg (libx264, crf 26).
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://localhost:8081';
const API = BASE + '/api';
const PASS = 'mtpp12345';
const JALUR = process.argv[2];
const OUT = process.argv[3];

const ROLE = {
  S: {
    name: 'SALES',
    email: 'sales@mtpp.co.id',
    color: '#2f5d50',
    pov: 'Membuat penawaran dan sales order. Melihat harga pokok dan margin. Tidak mencatat pembayaran dan tidak mengirim barang.',
  },
  F: {
    name: 'FINANCE',
    email: 'finance@mtpp.co.id',
    color: '#90241D',
    pov: 'Menagih dan mencatat uang masuk/keluar: proforma, pembayaran, PO principal, invoice. Memegang syarat bayar.',
  },
  O: {
    name: 'OPERASIONAL',
    email: 'operasional@mtpp.co.id',
    color: '#8a6416',
    pov: 'Gudang dan pengiriman: surat jalan, cetak, kirim, konfirmasi diterima. Tidak melihat harga pokok penjualan.',
  },
  P: {
    name: 'PIMPINAN',
    email: 'pimpinan@mtpp.co.id',
    color: '#5b4a46',
    pov: 'Memantau semua dokumen dan laporan. Satu-satunya yang boleh memberi pengecualian (izin kirim, bebas DP principal).',
  },
};
const JUDUL = {
  A: 'Jalur A · Barang gudang · Pelanggan baru',
  B: 'Jalur B · Barang gudang · Pelanggan lama',
  C: 'Jalur C · Dropship · Pelanggan baru',
  D: 'Jalur D · Dropship · Pelanggan lama',
};
const ATURAN = {
  A: 'Pelanggan baru wajib lunas 100% sebelum surat jalan terbit.',
  B: 'Pelanggan lama cukup uang muka 30% sebelum surat jalan; sisa ditagih lewat invoice.',
  C: 'Barang dikirim principal langsung ke pelanggan. DP pelanggan 30% sebelum PO dikirim, lunas 100% sebelum PO dikonfirmasi.',
  D: 'Barang dikirim principal langsung ke pelanggan. Cukup DP pelanggan 30% sebelum PO dikirim dan dikonfirmasi.',
};

// ---------- API ----------
const tokens = {};
async function call(r, method, path, body) {
  const pr = method === 'POST' && /^\/(transfers|invoices)\/(\d+)\/(validate|post)$/.exec(path);
  if (pr) await call(r, 'POST', `/${pr[1]}/${pr[2]}/print`, {});
  const headers = { Authorization: `Bearer ${tokens[r]}`, 'x-confirm-negative-balance': '1' };
  let payload;
  if (
    (method === 'POST' && path === '/payments' && body.saleId !== undefined) ||
    (method === 'POST' && path === '/payments' && body.invoiceId)
  ) {
    if (body.saleId && !body.settleDate) body.settleDate = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
    const fd = new FormData();
    for (const [k, v] of Object.entries(body)) if (v != null) fd.append(k, String(v));
    fd.append('file', new Blob(['%PDF-1.4 bukti transfer'], { type: 'application/pdf' }), 'bukti-transfer.pdf');
    payload = fd;
  } else if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(API + path, { method, headers, body: payload });
  const t = await res.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${j?.message || t}`);
  return j;
}
for (const k of Object.keys(ROLE)) {
  const r = await fetch(API + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: ROLE[k].email, password: PASS }),
  });
  tokens[k] = (await r.json()).token;
}
const prods = await call('S', 'GET', '/products');
const pid = (c) => prods.find((p) => (p.code || p.defaultCode) === c).id;
const custs = await call('S', 'GET', '/partners?kind=customer');
let cust = ['A', 'C'].includes(JALUR)
  ? custs.find((c) => c.mtppIsNewCustomer)
  : custs.find((c) => c.name.includes('Graha'));
if (!cust) {
  const r = await fetch(API + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'admin@mtpp.co.id', password: PASS }),
  });
  tokens.X = (await r.json()).token;
  cust = await call('X', 'POST', '/partners', {
    kind: 'customer',
    name: 'CV Sinar Baru Teknik',
    city: 'Sidoarjo',
    street: 'Jl. Raya Waru 12',
    mtppIsNewCustomer: true,
  });
}
const dropship = ['C', 'D'].includes(JALUR);
const lines = dropship
  ? [{ productId: pid('GNS-150KVA'), productUomQty: 1 }]
  : [{ productId: pid('MCB-3P-63'), productUomQty: 10 }];

// ---------- browser ----------
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
});
const page = await ctx.newPage();
const wait = (ms) => page.waitForTimeout(ms);
let cur = null;
let stepNo = 0;
let stepText = '';

async function overlay() {
  if (!cur) return;
  const r = ROLE[cur];
  await page.evaluate(
    ({ judul, role, color, text, n }) => {
      let el = document.getElementById('__cap');
      if (!el) {
        el = document.createElement('div');
        el.id = '__cap';
        document.body.appendChild(el);
      }
      el.style.cssText =
        'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;display:flex;align-items:stretch;font:15px/1.35 system-ui,-apple-system,sans-serif;box-shadow:0 -4px 18px rgba(0,0,0,.25);pointer-events:none';
      el.innerHTML = `<div style="background:${color};color:#fff;padding:12px 20px;min-width:190px;display:flex;flex-direction:column;justify-content:center">
      <div style="font-size:11px;letter-spacing:.12em;opacity:.8">PERAN</div><div style="font-size:22px;font-weight:800;letter-spacing:.04em">${role}</div></div>
      <div style="background:#fffdf8;color:#222;padding:10px 18px;flex:1;border-top:4px solid ${color}">
      <div style="font-size:12px;color:#777">${judul}${n ? ' · Langkah ' + n : ''}</div><div style="font-size:17px;font-weight:600;margin-top:2px">${text}</div></div>`;
      let tag = document.getElementById('__tag');
      if (!tag) {
        tag = document.createElement('div');
        tag.id = '__tag';
        document.body.appendChild(tag);
      }
      tag.style.cssText = `position:fixed;top:10px;right:14px;z-index:2147483647;background:${color};color:#fff;padding:5px 12px;border-radius:14px;font:700 13px system-ui;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.3)`;
      tag.textContent = 'Login sebagai ' + role;
    },
    { judul: JUDUL[JALUR], role: r.name, color: r.color, text: stepText, n: stepNo },
  );
}

async function card(html, ms, color = '#90241D') {
  await page.evaluate(
    ({ html, color }) => {
      const el = document.createElement('div');
      el.id = '__card';
      el.style.cssText = `position:fixed;inset:0;z-index:2147483647;background:rgba(255,253,248,.97);display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;border-left:14px solid ${color}`;
      el.innerHTML = `<div style="max-width:880px;padding:40px">${html}</div>`;
      document.body.appendChild(el);
    },
    { html, color },
  );
  await wait(ms);
  await page.evaluate(() => document.getElementById('__card')?.remove());
}

async function settle() {
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(600);
  await overlay();
}

async function as(role) {
  if (cur === role) return;
  const r = ROLE[role];
  const prev = cur;
  cur = role;
  await page.evaluate((t) => localStorage.setItem('mtpp_token', t), tokens[role]);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(500);
  await card(
    `<div style="font-size:15px;color:#777;letter-spacing:.1em">${prev ? 'GANTI PERAN' : 'PERAN PERTAMA'}</div>
    <div style="font-size:64px;font-weight:800;color:${r.color};margin:6px 0 14px">${r.name}</div>
    <div style="font-size:22px;color:#333;line-height:1.45"><b>Sudut pandang:</b> ${r.pov}</div>`,
    3600,
    r.color,
  );
  stepText = 'Beranda ' + r.name.toLowerCase() + ': menu di kiri hanya berisi yang boleh dibuka peran ini';
  await overlay();
  await wait(2200);
}

async function go(path) {
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
  await settle();
}

async function step(text) {
  stepNo++;
  stepText = text;
  await overlay();
}

async function mark(re, { click = false, esc = false, ms = 1800 } = {}) {
  const b = page.getByRole('button', { name: re }).filter({ visible: true }).first();
  if (!(await b.count())) return false;
  await b.scrollIntoViewIfNeeded().catch(() => {});
  await b.evaluate((e) => {
    e.style.outline = '4px solid #e0b100';
    e.style.outlineOffset = '3px';
    e.style.boxShadow = '0 0 0 10px rgba(224,177,0,.35)';
  });
  await wait(ms);
  if (click) {
    await b.click().catch(() => {});
    await wait(1600);
    await overlay();
    await wait(2200);
    if (esc) {
      await page.keyboard.press('Escape');
      await wait(700);
    }
  }
  await b
    .evaluate((e) => {
      e.style.outline = '';
      e.style.boxShadow = '';
    })
    .catch(() => {});
  return true;
}

async function scroll(y) {
  await page.mouse.wheel(0, y);
  await wait(1400);
}

// ---------- alur ----------
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await card(
  `<div style="font-size:15px;color:#777;letter-spacing:.1em">ALUR ORDER MTPP</div>
  <div style="font-size:48px;font-weight:800;color:#90241D;margin:8px 0 16px">${JUDUL[JALUR]}</div>
  <div style="font-size:22px;color:#333;line-height:1.5">${ATURAN[JALUR]}</div>
  <div style="font-size:17px;color:#666;margin-top:22px">Pelanggan contoh: <b>${cust.name}</b>${dropship ? ' · Produk dropship: Genset Silent 150 kVA' : ' · Produk dari stok gudang'}</div>
  <div style="margin-top:26px;display:flex;gap:10px">${['S', 'F', 'O', 'P'].map((k) => `<span style="background:${ROLE[k].color};color:#fff;padding:6px 14px;border-radius:14px;font:700 14px system-ui">${ROLE[k].name}</span>`).join('')}</div>`,
  6000,
);

// 1. Sales: penawaran → SO
await as('S');
const so0 = await call('S', 'POST', '/sales-orders', { partnerId: cust.id, lines });
await step(`Sales membuat penawaran ${so0.name} untuk ${cust.name}`);
await go(`/penjualan/${so0.id}`);
await wait(2500);
await step('Pelanggan mengirim PO → Sales klik Konfirmasi dan mengisi nomor PO pelanggan');
await mark(/^Konfirmasi$/, { ms: 1500 });
await page
  .getByRole('button', { name: /^Konfirmasi$/ })
  .first()
  .click();
const dlg = page.locator('.ant-modal-confirm');
await dlg.waitFor();
await overlay();
await wait(800);
await dlg
  .getByLabel('PO Pelanggan')
  .pressSequentially(`PO-${cust.name.split(' ')[1].toUpperCase()}-${JALUR}01`, { delay: 60 });
await wait(900);
await dlg.getByRole('button', { name: 'Konfirmasi' }).click();
await wait(2000);
let so = await call('S', 'GET', `/sales-orders/${so0.id}`);
await step(`Penawaran menjadi Sales Order ${so.name}. Kotak "Berikutnya" menunjukkan langkah peran lain`);
await settle();
await wait(3500);
await scroll(500);
await wait(1500);
await scroll(-2000);

const doTransfer = async (doId, wa) => {
  await as('O');
  await step('Operasional membuka surat jalan. Wajib Cetak dulu: tombol Kirim belum bisa dipakai');
  await go(`/stok/dok/${doId}`);
  await mark(/Cetak/, { ms: 2200 });
  await mark(/^Kirim$/, { ms: 1500 });
  await call('O', 'POST', `/transfers/${doId}/print`, {});
  await step('Surat jalan dicetak (3 lembar), lalu Operasional klik Kirim: stok keluar dari gudang');
  await go(`/stok/dok/${doId}`);
  await mark(/^Kirim$/, { ms: 2000 });
  await call('O', 'POST', `/transfers/${doId}/validate`, {});
  await go(`/stok/dok/${doId}`);
  await step('Status Dalam Pengiriman. Setelah barang sampai: Konfirmasi Diterima + bukti tanda tangan');
  await wait(1500);
  await mark(/Konfirmasi Diterima/, { click: true, esc: true });
  const fd = new FormData();
  fd.append('file', new Blob(['%PDF-1.4 bukti terima'], { type: 'application/pdf' }), 'bukti-terima.pdf');
  await call('O', 'POST', `/records/stock_transfers/${doId}/attachments`, fd);
  await call('O', 'POST', `/transfers/${doId}/receive`, {
    receivedBy: 'Budi (penerima pelanggan)',
    proofMode: 'upload',
  });
  await go(`/stok/dok/${doId}`);
  await step('Surat jalan Diterima dengan bukti terima. Tugas Operasional untuk order ini selesai');
  await wait(3500);
};

const doInvoice = async (closingPay) => {
  await as('F');
  await step('Finance klik Buat Invoice dari sales order');
  await go(`/penjualan/${so.id}`);
  await mark(/Buat Invoice/, { ms: 2200 });
  const inv = await call('F', 'POST', `/invoices/from-sale/${so.id}`, {});
  await go(`/penagihan/${inv.id}`);
  await step(`Invoice ${inv.name || ''} dibuat. Wajib Cetak dulu, lalu Posting (jurnal penjualan terbentuk)`);
  await mark(/Cetak/, { ms: 1800 });
  await mark(/Posting/, { ms: 1800 });
  await call('F', 'POST', `/invoices/${inv.id}/post`);
  await go(`/penagihan/${inv.id}`);
  const iv = await call('F', 'GET', `/invoices/${inv.id}`);
  if (iv.amountResidual > 0.5 && closingPay) {
    await step(
      `Uang muka otomatis dipotong. Sisa tagihan Rp ${Math.round(iv.amountResidual).toLocaleString('id-ID')} jatuh tempo ${iv.invoiceDateDue}`,
    );
    await wait(3500);
    await mark(/Atur Cicilan/, { click: true, esc: true });
    await step('Pelanggan melunasi sisa: Finance klik Catat Pembayaran dan unggah bukti transfer');
    await mark(/Catat Pembayaran/, { click: true, esc: true });
    await call('F', 'POST', '/payments', {
      invoiceId: inv.id,
      amount: iv.amountResidual,
      method: 'BNK',
      memo: 'Pelunasan invoice',
    });
    await go(`/penagihan/${inv.id}`);
    await step('Invoice Lunas');
    await wait(3500);
  } else {
    await step('Uang yang sudah dibayar otomatis dipakai: invoice langsung Lunas');
    await wait(4000);
  }
};

const payCust = async (amount, label, kind) => {
  await step(`${label}: Finance klik Catat Pembayaran dan unggah bukti transfer`);
  await go(`/penjualan/${so.id}`);
  await mark(/Catat Pembayaran/, { click: true, esc: true });
  await call('F', 'POST', '/payments', {
    saleId: so.id,
    amount: Math.round(amount),
    method: 'BNK',
    memo: label,
    ...(kind ? { kind } : {}),
  });
  so = await call('F', 'GET', `/sales-orders/${so.id}`);
  await go(`/penjualan/${so.id}`);
  await wait(2500);
};

if (!dropship) {
  // pengecekan dari sisi Operasional: belum boleh kirim
  await as('O');
  await step(
    JALUR === 'A'
      ? 'Operasional membuka SO: surat jalan belum bisa dibuat karena pelanggan baru belum lunas'
      : 'Operasional membuka SO: surat jalan belum bisa dibuat sebelum uang muka 30% masuk',
  );
  await go(`/penjualan/${so.id}`);
  await mark(/Buat Surat Jalan/, { ms: 3500 });
  await as('F');
  if (JALUR === 'A') {
    await step('Finance membuat Proforma Invoice (tagihan sebelum barang dikirim, tanpa jurnal)');
    await go(`/penjualan/${so.id}`);
    await mark(/Proforma/, { click: true, esc: true });
    await call('F', 'POST', `/sales-orders/${so.id}/proforma`, {
      mode: 'lunas',
      note: 'Pelunasan sebelum kirim',
      settleDate: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10),
    }).catch((e) => console.log('proforma', e.message));
    await payCust(so.amountTotal, 'Pelanggan baru membayar lunas 100%');
  } else {
    await payCust(so.payment?.dpNeeded || so.amountTotal * 0.3, 'Pelanggan lama membayar uang muka 30%', 'dp');
  }
  await step('Syarat bayar terpenuhi: daftar Siap Dikirim milik Operasional sekarang memuat SO ini');
  await go('/stok/siap-dikirim');
  await wait(3000);
  await as('O');
  await step('Operasional klik Buat Surat Jalan dari sales order');
  await go(`/penjualan/${so.id}`);
  await mark(/Buat Surat Jalan/, { ms: 2200 });
  const dos = await call('O', 'POST', `/transfers/from-sale/${so.id}`);
  await doTransfer(dos[0].id);
  await doInvoice(JALUR === 'B');
} else {
  await as('F');
  await step('Finance klik Buat PO Principal: barang dipesan ke principal untuk dikirim langsung ke pelanggan');
  await go(`/penjualan/${so.id}`);
  await mark(/Buat PO Principal/, { ms: 2200 });
  const pos = await call('F', 'POST', `/purchase-orders/from-sale/${so.id}`);
  const poId = pos[0].id;
  await go(`/pengadaan/${poId}`);
  await step('PO dropship ditahan: belum boleh dikirim ke principal sebelum DP pelanggan 30% masuk');
  await mark(/Kirim/, { ms: 3500 });
  await payCust(so.payment?.dpNeeded || so.amountTotal * 0.3, 'Pelanggan membayar uang muka 30%', 'dp');
  await step('DP pelanggan masuk: Finance mengirim PO ke principal');
  await go(`/pengadaan/${poId}`);
  await mark(/Kirim/, { ms: 2000 });
  await call('F', 'POST', `/purchase-orders/${poId}/send`, {});
  const po = await call('F', 'GET', `/purchase-orders/${poId}`);
  await step('Finance membayar uang muka 30% ke principal (Bayar Principal)');
  await go(`/pengadaan/${poId}`);
  await mark(/Bayar Principal|Catat Pembayaran|Uang Muka/, { click: true, esc: true });
  if (po.dp?.due > 0.5)
    await call('F', 'POST', '/payments', {
      purchaseId: poId,
      amount: po.dp.due,
      kind: 'dp',
      method: 'BNK',
      memo: 'Uang muka principal',
    });
  if (JALUR === 'C') {
    await go(`/pengadaan/${poId}`);
    await step('PO belum boleh dikonfirmasi: pelanggan baru wajib lunas 100% dulu');
    await mark(/Konfirmasi/, { ms: 3500 });
    await payCust(so.amountTotal - (so.payment?.paid ?? so.amountTotal * 0.3), 'Pelanggan baru melunasi 100%');
  }
  await step('Principal menyanggupi: Finance klik Konfirmasi PO. Surat jalan dropship MTPP terbit otomatis');
  await go(`/pengadaan/${poId}`);
  await mark(/Konfirmasi/, { ms: 2000 });
  await call('F', 'POST', `/purchase-orders/${poId}/confirm`);
  await go(`/pengadaan/${poId}`);
  await wait(2500);
  const outs = await call('O', 'GET', '/transfers?kind=outgoing');
  const t = outs.find((x) => x.saleId === so.id || x.origin === so.name);
  await as('O');
  await step('Barang tidak masuk gudang MTPP. Operasional menunggu kabar barang sampai di pelanggan');
  await go(`/stok/dok/${t.id}`);
  await wait(3000);
  await step('Barang sampai: Konfirmasi Diterima Pelanggan, isi No. SJ principal dan unggah bukti terima');
  await mark(/Konfirmasi Diterima/, { click: true, esc: true });
  const d = await call('O', 'GET', `/transfers/${t.id}`);
  const fd = new FormData();
  fd.append('file', new Blob(['%PDF-1.4 bukti terima'], { type: 'application/pdf' }), 'bukti-terima.pdf');
  await call('O', 'POST', `/records/stock_transfers/${t.id}/attachments`, fd);
  await call('O', 'POST', `/transfers/${t.id}/receive`, {
    receivedBy: 'Sari (proyek pelanggan)',
    supplierRef: `SJP-${t.id}`,
    proofMode: 'upload',
    moves: d.moves.map((m) => ({ id: m.id, quantity: m.productUomQty })),
  });
  await go(`/stok/dok/${t.id}`);
  await step('Surat jalan dropship Diterima. No. SJ principal tercatat');
  await wait(3500);
  await doInvoice(JALUR === 'D');
}

// Pimpinan
await as('P');
await step(`Pimpinan memantau ${so.name}: semua dokumen terhubung (pembayaran, surat jalan, invoice)`);
await go(`/penjualan/${so.id}`);
await wait(3000);
await scroll(700);
await wait(1500);
await scroll(700);
await wait(1500);
cur = null;
await card(
  `<div style="font-size:15px;color:#777;letter-spacing:.1em">SELESAI</div>
  <div style="font-size:44px;font-weight:800;color:#90241D;margin:8px 0 16px">${JUDUL[JALUR]}</div>
  <div style="font-size:21px;color:#333;line-height:1.6">${ATURAN[JALUR]}</div>`,
  4000,
);

const vpath = await page.video().path();
await ctx.close();
await browser.close();
console.log('VIDEO', vpath, so.name);
