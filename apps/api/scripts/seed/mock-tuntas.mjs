// Penuntasan akhir data contoh pada tanggal D (setelah mock-6-bulan.mjs): semua PO, SO, surat jalan, invoice dan
// tagihan selesai dan lunas, lalu semua stok bebas >= stok minimum + EXTRA lewat Isi Ulang Stok. PO isi ulang dipesan
// tepat sebesar kekurangannya (bukan 2x minimum), dan stok minimum dikembalikan ke nilai semula sesudahnya.
// Jalankan (hanya stack uji, MOCK_DATE_HEADER=true): D=2026-12-04 API=http://localhost:8081/api node apps/api/scripts/seed/mock-tuntas.mjs
const API = process.env.API || 'http://localhost:8081/api';
const wib = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const D = process.env.D || process.env.END || wib();
const EXTRA = Number(process.env.EXTRA || 3);
const PASS = 'mtpp12345';

async function call(token, method, path, body) {
  // surat jalan gudang dan invoice pelanggan dicetak dulu sebelum Kirim/Posting (tanda cetak di server)
  const pr = method === 'POST' && /^\/(transfers|invoices)\/(\d+)\/(validate|post)$/.exec(path);
  if (pr) await call(token, 'POST', `/${pr[1]}/${pr[2]}/print`, {});
  const headers = { Authorization: `Bearer ${token}`, 'x-mock-date': D };
  let payload;
  if (method === 'POST' && path === '/payments' && body && !(body instanceof FormData)) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(body)) if (v !== undefined && v !== null) fd.append(k, String(v));
    fd.append('file', new Blob(['%PDF-1.4 bukti transfer contoh'], { type: 'application/pdf' }), 'bukti-transfer.pdf');
    payload = fd;
  } else if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const r = await fetch(API + path, { method, headers, body: payload });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${j?.message || t}`);
  return j;
}
const login = async (u) => (await call('', 'POST', '/auth/login', { login: `${u}@mtpp.co.id`, password: PASS })).token;
const [S, O, F] = await Promise.all(['sales', 'operasional', 'finance'].map(login));
const log = (...a) => console.log(' ', ...a);
const proof = (t, name) => {
  const fd = new FormData();
  fd.append('file', new Blob(['%PDF-1.4 bukti terima contoh'], { type: 'application/pdf' }), `${name}-${t.id}.pdf`);
  return call(O, 'POST', `/records/stock_transfers/${t.id}/attachments`, fd);
};
const openT = (q) =>
  call(O, 'GET', `/transfers?${q}`).then((xs) => xs.filter((t) => !['done', 'cancel'].includes(t.state)));

// PO principal: terima barang, tagihan principal, lunasi
async function finishPO(po) {
  for (const t of await openT(`kind=incoming&purchaseId=${po.id}`)) {
    await call(O, 'POST', `/transfers/${t.id}/validate`, {});
    log('penerimaan', t.name);
  }
  let p = await call(F, 'GET', `/purchase-orders/${po.id}`);
  const bills = await call(F, 'GET', `/invoices?type=bill`);
  const has = bills.some((x) => (x.e || x).mtppPurchaseOrderId === po.id && (x.e || x).state !== 'cancel');
  if (!has) {
    try {
      const b = await call(F, 'POST', `/invoices/from-purchase/${po.id}`, {
        ref: `INV-${p.name.split('/').slice(-3).join('')}`,
        date: D,
      });
      await call(F, 'POST', `/invoices/${b.id}/post`);
      log('tagihan principal', p.name);
    } catch (e) {
      if (!/Belum ada barang|sudah/i.test(e.message)) throw e;
    }
  }
  p = await call(F, 'GET', `/purchase-orders/${po.id}`);
  if (Number(p.mtppAmountDue) > 0.5) {
    await call(F, 'POST', '/payments', { purchaseId: po.id, amount: Number(p.mtppAmountDue), method: 'BNK' });
    log('bayar principal', p.name, p.mtppAmountDue);
  }
}

// surat jalan terkirim: Konfirmasi Diterima dengan bukti; bukti menyusul dilengkapi
async function receiveOut(t, who) {
  const x = await call(O, 'GET', `/transfers/${t.id}`);
  if (x.mtppReceiptState === 'received') return;
  await proof(t, 'bukti-terima');
  await call(O, 'POST', `/transfers/${t.id}/receive`, {
    receivedBy: `Penerima gudang ${who}`,
    receivedDate: D,
    proofMode: 'upload',
  });
  log('diterima', t.name);
}

// SO berjalan: uang muka, kirim semua, terima, invoice, lunasi
async function finishSO(id) {
  let so = await call(O, 'GET', `/sales-orders/${id}`);
  if (so.payment?.dpMet === false) {
    const amt = so.partner?.mtppIsNewCustomer
      ? Math.round((Number(so.amountTotal) - Number(so.payment.amount)) * 100) / 100
      : Math.ceil((so.payment.dpNeeded - so.payment.amount) * 100) / 100;
    await call(F, 'POST', '/payments', {
      saleId: id,
      amount: amt,
      kind: so.partner?.mtppIsNewCustomer ? 'lunas' : 'dp',
      method: 'BNK',
      memo: 'Uang muka',
    });
    log('uang muka', so.name, amt);
    so = await call(O, 'GET', `/sales-orders/${id}`);
  }
  if (so.creditHold?.blocking) throw new Error(`${so.name} tertahan: ${JSON.stringify(so.creditHold)}`);
  try {
    await call(O, 'POST', `/transfers/from-sale/${id}`);
  } catch (e) {
    if (!/Tidak ada sisa|sudah/i.test(e.message)) throw e;
  }
  // dropship: principal mengirim langsung; MTPP mencatat No. SJ principal dan bukti terima
  for (const t of (await openT(`kind=outgoing&saleId=${id}`)).filter((t) => t.dropship)) {
    await proof(t, 'bukti-terima');
    await call(O, 'POST', `/transfers/${t.id}/receive`, {
      receivedBy: 'Penerima di lokasi pelanggan',
      receivedDate: D,
      supplierRef: `SJP-${t.name.split('/').slice(-2).join('')}-${t.id}`,
      proofMode: 'upload',
    });
    log('dropship diterima', t.name);
    if (t.purchaseId) await finishPO({ id: t.purchaseId });
  }
  for (const t of (await openT(`kind=outgoing&saleId=${id}`)).filter((t) => !t.dropship)) {
    const x = await call(O, 'GET', `/transfers/${t.id}`);
    await call(O, 'POST', `/transfers/${t.id}/validate`, {
      moves: x.moves.map((m) => ({ id: m.id, quantity: Number(m.productUomQty) })),
    });
    log('surat jalan dikirim', t.name);
    await receiveOut(t, so.name);
  }
  so = await call(F, 'GET', `/sales-orders/${id}`);
  const left = so.lines.some((l) => Number(l.qtyDelivered) < Number(l.productUomQty));
  if (left) throw new Error(`${so.name} masih ada sisa kirim`);
  if (so.invoiceStatus === 'to_invoice') {
    const inv = await call(F, 'POST', `/invoices/from-sale/${id}`, { date: D });
    await call(F, 'POST', `/invoices/${inv.id}/post`);
    log('invoice', so.name);
  }
}

async function payAllOpen() {
  for (const type of ['out', 'bill']) {
    const open = await call(F, 'GET', `/invoices?type=${type}&state=posted&paymentState=not_paid,partial`);
    for (const x of open) {
      const e = x.e || x;
      if (!['out_invoice', 'in_invoice'].includes(e.moveType)) continue;
      const y = await call(F, 'GET', `/invoices/${e.id}`);
      const left = Number(y.amountResidual);
      if (left > 0.5) {
        await call(F, 'POST', '/payments', { invoiceId: e.id, amount: left, method: 'BNK' });
        log('lunas', e.name, left);
      }
    }
  }
}

console.log(`Penuntasan ${D}`);
// 1. PO berjalan (barang SO yang kurang, isi ulang)
for (const po of (await call(F, 'GET', '/purchase-orders')).filter((p) => p.state === 'purchase')) await finishPO(po);
// 2. SO berjalan
for (const so of (await call(S, 'GET', '/sales-orders')).filter((s) => s.state === 'sale')) await finishSO(so.id);
// 3. surat jalan yang masih dalam pengiriman atau buktinya menyusul
for (const t of await call(O, 'GET', '/transfers?kind=outgoing'))
  if (t.state === 'done' && !t.dropship) {
    const x = await call(O, 'GET', `/transfers/${t.id}`);
    if (['shipped', 'pending_proof'].includes(x.mtppReceiptState)) await receiveOut(x, x.partner?.name || x.name);
  }
// 4. stok minimum + EXTRA lewat Isi Ulang Stok: minimum dinaikkan sementara supaya Isi Ulang membuat PO draf,
// lalu qty tiap baris diubah tepat sebesar kekurangan (minimum + EXTRA - stok bebas) sebelum PO dikirim
const rules = await call(O, 'GET', '/stock-rules');
const orig = new Map(rules.map((r) => [r.id, Number(r.minQty)]));
const gap = new Map(); // `${productId}-${warehouseId}` -> qty
for (const r of (await call(O, 'GET', '/stock')).filter((x) => x.minQty != null)) {
  const g = Math.ceil(Number(r.minQty) + EXTRA - Math.max(Number(r.free), 0));
  if (g > 0) gap.set(`${r.productId}-${r.warehouseId}`, g);
}
console.log(`  ${gap.size} produk perlu diisi sampai minimum + ${EXTRA}`);
try {
  for (const r of rules)
    if (gap.has(`${r.productId}-${r.warehouseId}`))
      await call(O, 'PATCH', `/stock-rules/${r.id}`, { minQty: Number(r.minQty) + EXTRA });
  let pos = [];
  try {
    pos = gap.size ? await call(F, 'POST', '/purchase-orders/replenish') : [];
  } catch (e) {
    if (!/tidak ada yang perlu dipesan/.test(e.message)) throw e;
  }
  for (const po of pos) {
    const full = await call(F, 'GET', `/purchase-orders/${po.id}`);
    const lines = full.lines.map((l) => ({
      productId: l.productId,
      name: l.name,
      priceUnit: Number(l.priceUnit),
      productQty: gap.get(`${l.productId}-${full.warehouseId}`) ?? Number(l.productQty),
    }));
    await call(F, 'PATCH', `/purchase-orders/${po.id}`, { lines });
    await call(F, 'POST', `/purchase-orders/${po.id}/send`, {});
    const p = await call(F, 'GET', `/purchase-orders/${po.id}`);
    if (p.dp?.due > 0.5)
      await call(F, 'POST', '/payments', {
        purchaseId: po.id,
        amount: p.dp.due,
        kind: 'dp',
        method: 'BNK',
        memo: `Uang muka ${p.name}`,
      });
    await call(F, 'POST', `/purchase-orders/${po.id}/confirm`);
    log(
      'PO isi ulang',
      p.name,
      'Rp',
      p.amountTotal,
      p.lines.map((l) => `${l.name.split(']')[0].slice(1)} x${Number(l.productQty)}`).join(', '),
    );
    await finishPO(po);
  }
} finally {
  for (const [id, min] of orig) await call(O, 'PATCH', `/stock-rules/${id}`, { minQty: min });
}
// 5. sisa invoice / tagihan
await payAllOpen();

// pemeriksaan
const stock = (await call(O, 'GET', '/stock')).filter((r) => r.minQty != null);
const short = stock.filter((r) => Number(r.free) < Number(r.minQty) + EXTRA);
console.log(`\nStok: ${stock.length} produk bermin, ${short.length} di bawah minimum + ${EXTRA}`);
for (const r of short) console.log('  KURANG', r.code, r.free, '<', Number(r.minQty) + EXTRA);
