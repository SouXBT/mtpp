// Uji nominal tidak bulat: harga bersen, diskon desimal, kuantitas pecahan, bayar kurang/lebih sedikit,
// cicilan dan uang muka yang tidak habis dibagi, kirim sebagian dengan PPN dibulatkan per dokumen.
// Jalankan setelah demo-flow pada database uji:  API=http://localhost:8081/api node tests/flows/nominal-flow.mjs
// Skrip ini menulis data, jadi jangan dijalankan pada database utama.
const RUN_TAG = process.env.RUN_TAG || Date.now() % 100000;
const API = process.env.API || 'http://localhost:8081/api';
const PASS = process.env.DEMO_PASSWORD || 'mtpp12345';
if (/:8080\b/.test(API)) throw new Error('nominal-flow menulis data: jangan dijalankan pada database utama (:8080)');

const withProof = (method, path, body) => {
  if (method !== 'POST' || path !== '/payments' || !body || body instanceof FormData) return body;
  if (body.saleId && !body.settleDate && (body.kind === 'dp' || !body.kind)) {
    const d = new Date(Date.now() + 14 * 86400000);
    body = { ...body, settleDate: d.toISOString().slice(0, 10) };
  }
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) if (v !== undefined && v !== null) fd.append(k, String(v));
  fd.append('file', new Blob(['%PDF-1.4 bukti transfer uji'], { type: 'application/pdf' }), 'bukti-transfer.pdf');
  return fd;
};
async function call(token, method, path, body) {
  const pr = method === 'POST' && /^\/(transfers|invoices)\/(\d+)\/(validate|post)$/.exec(path);
  if (pr) await call(token, 'POST', `/${pr[1]}/${pr[2]}/print`, {});
  body = withProof(method, path, body);
  const headers = { Authorization: `Bearer ${token}`, 'x-confirm-negative-balance': '1' };
  let payload;
  if (body instanceof FormData) payload = body;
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
  if (!r.ok) {
    const e = new Error(`${method} ${path} -> ${r.status} ${j?.message || t}`);
    e.status = r.status;
    e.msg = j?.message;
    throw e;
  }
  return j;
}

let log = [],
  errors = 0,
  passed = 0,
  failed = 0;
const check = (c, m) => {
  if (c) log.push(`  ✓ ${m}`);
  else {
    errors++;
    log.push(`  ✗ ${m}`);
  }
};
const note = (m) => log.push(`  · ${m}`);
// ditolak dengan pesan yang jelas (400), bukan galat server (500) dan bukan diterima diam-diam
const rejected = async (p, m) => {
  try {
    const r = await p;
    check(false, `${m} (seharusnya ditolak, diterima: ${JSON.stringify(r).slice(0, 120)})`);
    return r;
  } catch (e) {
    check(e.status === 400, `${m} → ${e.status} ${e.msg}`);
  }
};
async function test(name, fn) {
  log = [];
  errors = 0;
  try {
    await fn();
  } catch (e) {
    errors++;
    log.push(`  ✗ galat: ${e.message}`);
  }
  console.log(`${errors ? 'FAIL' : 'PASS'} ${name}`);
  for (const l of log) console.log(l);
  if (errors) failed++;
  else passed++;
}
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const rp = (n) => 'Rp ' + Number(n).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const login = async (email) => (await call('', 'POST', '/auth/login', { login: email, password: PASS })).token;
const A = await login('admin@mtpp.co.id'),
  S = await login('sales@mtpp.co.id'),
  O = await login('operasional@mtpp.co.id'),
  F = await login('finance@mtpp.co.id');
await call(A, 'PUT', '/settings/collection', {
  ...((await call(A, 'GET', '/settings')).collection || {}),
  dpPercent: 0,
});
const taxCfg = (await call(A, 'GET', '/settings')).tax;
const ppn = (untaxed) =>
  Math.round((((untaxed * Number(taxCfg.dppNum)) / Number(taxCfg.dppDen)) * Number(taxCfg.rate)) / 100);
const accounts = await call(F, 'GET', '/accounts');
const accReceivable = accounts.find((a) => /piutang usaha/i.test(a.name));
const accPayable = accounts.find((a) => /^utang usaha/i.test(a.name));
const customers = await call(S, 'GET', '/partners?kind=customer');
const regular = customers.find((c) => c.name.includes('Husada'));
const suppliers = await call(S, 'GET', '/partners?kind=supplier');
const seedProducts = await call(S, 'GET', '/products');
const sample = seedProducts.find((p) => p.code === 'MCB-3P-63');

let seq = 0;
async function newProduct({ cost = 10000, list = 15000 } = {}) {
  seq++;
  const c = `NOM-${RUN_TAG}-${seq}`;
  const p = await call(A, 'POST', '/products', {
    code: c,
    defaultCode: c,
    name: `Produk Nominal ${c}`,
    uomId: sample.uomId,
    categoryId: sample.categoryId,
    mainSupplierId: suppliers[0].id,
    listPrice: list,
    type: 'product',
  });
  const row = (await call(S, 'GET', '/products')).find((x) => x.id === p.id);
  await call(F, 'POST', '/supplier-prices', {
    partnerId: suppliers[0].id,
    productTmplId: row.tmplId,
    price: cost,
    discount: 0,
    minQty: 0,
    dateStart: '2026-01-01',
  });
  return { ...row, id: p.id };
}
const quote = (lines) => call(S, 'POST', '/sales-orders', { partnerId: regular.id, lines });
const confirm = async (q) => {
  await call(S, 'POST', `/sales-orders/${q.id}/confirm`, { clientOrderRef: 'PO-NOMINAL' });
  return call(S, 'GET', `/sales-orders/${q.id}`);
};
const line = (p, qty, extra = {}) => ({ productId: p.id, productUomQty: qty, ...extra });
async function payDp(poId) {
  const po = await call(F, 'GET', `/purchase-orders/${poId}`);
  if (po.dp?.due > 0.5)
    await call(F, 'POST', '/payments', { purchaseId: poId, amount: po.dp.due, kind: 'dp', method: 'BNK' });
}
async function receiveAll(poId) {
  const d = await call(F, 'GET', `/purchase-orders/${poId}`);
  const t = await call(O, 'GET', `/transfers/${d.transfers.find((x) => !['done', 'cancel'].includes(x.state)).id}`);
  return call(O, 'POST', `/transfers/${t.id}/validate`, {
    moves: t.moves.map((m) => ({ id: m.id, quantity: m.productUomQty })),
  });
}
// SO dikonfirmasi lalu barangnya dibeli dari principal sampai diterima, siap dikirim
async function orderWithStock(lines) {
  const q = await quote(lines);
  const so = await confirm(q);
  const pos = await call(F, 'POST', `/purchase-orders/from-sale/${q.id}`);
  for (const po of pos) {
    await payDp(po.id);
    await call(F, 'POST', `/purchase-orders/${po.id}/confirm`);
    await receiveAll(po.id);
  }
  return so;
}
async function deliverInvoice(soId, qtyOf) {
  const [ds] = await call(O, 'POST', `/transfers/from-sale/${soId}`);
  const t = await call(O, 'GET', `/transfers/${ds.id}`);
  await call(
    O,
    'POST',
    `/transfers/${ds.id}/validate`,
    qtyOf ? { moves: t.moves.map((m) => ({ id: m.id, quantity: qtyOf(m) })) } : {},
  );
  const inv = await call(F, 'POST', `/invoices/from-sale/${soId}`, {});
  return call(F, 'POST', `/invoices/${inv.id}/post`);
}
const getInv = (id) => call(F, 'GET', `/invoices/${id}`);
// saldo buku besar per dokumen: baris jurnal pada akun itu yang berlabel nomor dokumen
async function glOf(acc, name) {
  const l = await call(F, 'GET', `/ledger?accountId=${acc.id}&from=2026-01-01&to=2026-12-31`);
  const lines = (l.accounts[0]?.lines || []).filter((x) => x.label === name || x.name === name);
  return r2(lines.reduce((a, x) => a + Number(x.debit) - Number(x.credit), 0));
}
const balanced = async () => {
  const tb = await call(F, 'GET', '/trial-balance?from=2026-01-01&to=2026-12-31');
  return Math.abs(tb.totalDebit - tb.totalCredit) < 0.005;
};
// SO, invoice, dan PDF harus bicara angka yang sama
function soConsistent(so, label) {
  const sum = r2(so.lines.reduce((a, l) => a + Number(l.priceSubtotal), 0));
  check(same(sum, so.amountUntaxed), `${label}: jumlah baris ${rp(sum)} = DPP SO ${rp(so.amountUntaxed)}`);
  for (const l of so.lines) {
    const fromStored = r2(Number(l.priceUnit) * Number(l.productUomQty) * (1 - Number(l.discount) / 100));
    check(
      same(fromStored, l.priceSubtotal),
      `${label}: subtotal baris ${rp(l.priceSubtotal)} = harga tersimpan ${l.priceUnit} × ${l.productUomQty} − diskon ${l.discount}% (${rp(fromStored)})`,
    );
  }
  check(same(so.amountTax, ppn(so.amountUntaxed)), `${label}: PPN ${rp(so.amountTax)} dibulatkan rupiah`);
  check(same(so.amountTotal, r2(Number(so.amountUntaxed) + Number(so.amountTax))), `${label}: total = DPP + PPN`);
}
const paid = (inv) => call(F, 'GET', `/invoices/${inv.id}`);

// ---------- harga, diskon, dan kuantitas tidak bulat ----------
await test('N1 harga bersen dan diskon 7,5%: SO = invoice = jurnal', async () => {
  const p = await newProduct({ cost: 20000.5 });
  const so = await orderWithStock([line(p, 3, { priceUnit: 33333.33, discount: 7.5 })]);
  soConsistent(so, 'SO');
  const inv = await deliverInvoice(so.id);
  check(same(inv.amountTotal, so.amountTotal), `invoice ${rp(inv.amountTotal)} = SO ${rp(so.amountTotal)}`);
  check(same(await glOf(accReceivable, inv.name), inv.amountTotal), 'piutang di buku besar = nilai invoice');
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: inv.amountResidual, method: 'BNK' });
  const i = await paid(inv);
  check(i.paymentState === 'paid' && same(i.amountResidual, 0), `lunas, sisa ${rp(i.amountResidual)}`);
  check(same(await glOf(accReceivable, inv.name), 0), 'piutang di buku besar nol');
});

await test('N2 harga 3 desimal (10.000,555): yang tersimpan sama dengan yang dihitung', async () => {
  const p = await newProduct();
  const so = await orderWithStock([line(p, 3, { priceUnit: 10000.555 })]);
  note(`harga tersimpan ${so.lines[0].priceUnit}, subtotal ${so.lines[0].priceSubtotal}`);
  soConsistent(so, 'SO');
  const inv = await deliverInvoice(so.id);
  check(
    same(inv.amountUntaxed, so.amountUntaxed),
    `DPP invoice ${rp(inv.amountUntaxed)} = DPP SO ${rp(so.amountUntaxed)}`,
  );
});

await test('N3 diskon 3 desimal (33,333%): yang tersimpan sama dengan yang dihitung', async () => {
  const p = await newProduct();
  const so = await orderWithStock([line(p, 7, { priceUnit: 123457, discount: 33.333 })]);
  note(`diskon tersimpan ${so.lines[0].discount}%, subtotal ${so.lines[0].priceSubtotal}`);
  soConsistent(so, 'SO');
  const inv = await deliverInvoice(so.id);
  check(same(inv.amountTotal, so.amountTotal), `invoice ${rp(inv.amountTotal)} = SO ${rp(so.amountTotal)}`);
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: so.amountTotal, method: 'BNK' }).then(
    () => note('pelanggan membayar sesuai SO: diterima'),
    (e) => note(`pelanggan membayar sesuai SO ${rp(so.amountTotal)}: ${e.msg}`),
  );
});

await test('N4 kuantitas sangat kecil 0,004 tidak tersimpan sebagai 0', async () => {
  const p = await newProduct();
  try {
    const q = await quote([line(p, 0.004, { priceUnit: 1000 })]);
    const so = await call(S, 'GET', `/sales-orders/${q.id}`);
    check(Number(so.lines[0].productUomQty) > 0, `SO diterima dengan kuantitas tersimpan ${so.lines[0].productUomQty}`);
  } catch (e) {
    check(e.status === 400, `ditolak → ${e.status} ${e.msg}`);
  }
});

await test('N5 kuantitas pecahan 2,5 dan 1,25 dengan harga bersen', async () => {
  const p1 = await newProduct(),
    p2 = await newProduct();
  const q = await quote([
    line(p1, 2.5, { priceUnit: 19999.99 }),
    line(p2, 1.25, { priceUnit: 7777.77, discount: 12.5 }),
  ]);
  soConsistent(await call(S, 'GET', `/sales-orders/${q.id}`), 'SO');
});

await test('N6 harga sangat besar ditolak rapi, bukan galat server', async () => {
  const p = await newProduct();
  try {
    const q = await quote([line(p, 1000, { priceUnit: 999999999999999 })]);
    const so = await call(S, 'GET', `/sales-orders/${q.id}`);
    check(false, `diterima dengan total ${so.amountTotal} (melebihi Decimal(18,2))`);
  } catch (e) {
    check(e.status === 400, `→ ${e.status} ${e.msg}`);
  }
});

// ---------- pembayaran yang meleset sedikit ----------
async function openInvoice(price = 33333.33, qty = 3) {
  const p = await newProduct();
  const so = await orderWithStock([line(p, qty, { priceUnit: price })]);
  return deliverInvoice(so.id);
}

await test('N7 bayar kurang Rp 0,40: sisa dibukukan sebagai selisih pembulatan, pembatalan membaliknya', async () => {
  const inv = await openInvoice();
  const pay = await call(F, 'POST', '/payments', {
    invoiceId: inv.id,
    amount: r2(inv.amountResidual - 0.4),
    method: 'BNK',
  });
  let i = await paid(inv);
  let gl = await glOf(accReceivable, inv.name);
  check(i.paymentState === 'paid' && same(i.amountResidual, 0), `invoice lunas, sisa ${rp(i.amountResidual)}`);
  check(same(gl, 0), `piutang di buku besar nol (${rp(gl)})`);
  const aging = await call(F, 'GET', '/reports/umur_piutang?detail=true');
  check(!JSON.stringify(aging).includes(inv.name), 'tidak lagi muncul di umur piutang');
  await call(F, 'POST', `/payments/${pay.id}/cancel`, {});
  i = await paid(inv);
  gl = await glOf(accReceivable, inv.name);
  check(
    i.paymentState === 'not_paid' && same(i.amountResidual, inv.amountTotal),
    `pembatalan: invoice kembali utuh ${rp(i.amountResidual)}`,
  );
  check(same(gl, inv.amountTotal), `pembatalan: piutang di buku besar kembali ${rp(gl)}`);
});

await test('N8 bayar kurang Rp 1 lalu lunasi Rp 1', async () => {
  const inv = await openInvoice();
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: r2(inv.amountResidual - 1), method: 'BNK' });
  let i = await paid(inv);
  check(i.paymentState === 'partial' && same(i.amountResidual, 1), `sebagian, sisa ${rp(i.amountResidual)}`);
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: 1, method: 'KAS' });
  i = await paid(inv);
  check(i.paymentState === 'paid' && same(i.amountResidual, 0), `lunas, sisa ${rp(i.amountResidual)}`);
  check(same(await glOf(accReceivable, inv.name), 0), 'piutang di buku besar nol');
});

await test('N9 nominal pembayaran tidak wajar', async () => {
  const inv = await openInvoice();
  const res = Number(inv.amountResidual);
  await rejected(
    call(F, 'POST', '/payments', { invoiceId: inv.id, amount: r2(res + 0.01), method: 'BNK' }),
    'lebih bayar Rp 0,01',
  );
  await rejected(
    call(F, 'POST', '/payments', { invoiceId: inv.id, amount: 0.004, method: 'BNK' }),
    'bayar Rp 0,004 (bulat menjadi 0)',
  );
  await rejected(call(F, 'POST', '/payments', { invoiceId: inv.id, amount: -1000, method: 'BNK' }), 'bayar minus');
  await rejected(
    call(F, 'POST', '/payments', { invoiceId: inv.id, amount: '1.000,50', method: 'BNK' }),
    'format "1.000,50"',
  );
  await rejected(call(F, 'POST', '/payments', { invoiceId: inv.id, amount: 'abc', method: 'BNK' }), 'bukan angka');
  // Rp 0,005 di atas sisa: dibulatkan dulu baru dibandingkan
  try {
    await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: res + 0.004, method: 'BNK' });
    const i = await paid(inv);
    check(
      i.paymentState === 'paid' && same(i.amountResidual, 0),
      `sisa + Rp 0,004 dibulatkan, lunas (${rp(i.amountResidual)})`,
    );
  } catch (e) {
    check(e.status === 400, `sisa + Rp 0,004 → ${e.status} ${e.msg}`);
  }
});

await test('N10 tiga kali bayar sepertiga dari total yang tidak habis dibagi 3', async () => {
  const inv = await openInvoice(10000.01, 1);
  const res = Number(inv.amountResidual);
  const part = Math.floor((res / 3) * 100) / 100;
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: part, method: 'BNK' });
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: part, method: 'BNK' });
  const mid = await paid(inv);
  check(same(mid.amountResidual, r2(res - 2 * part)), `sisa setelah 2× ${rp(part)} = ${rp(mid.amountResidual)}`);
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: mid.amountResidual, method: 'BNK' });
  const i = await paid(inv);
  check(i.paymentState === 'paid' && same(i.amountResidual, 0), 'lunas tepat');
  check(same(await glOf(accReceivable, inv.name), 0), 'piutang di buku besar nol');
});

await test('N11 cicilan 3 termin dari sisa yang tidak habis dibagi', async () => {
  const inv = await openInvoice(33333.33, 1);
  const res = Number(inv.amountResidual);
  const t = Math.round((res / 3) * 100) / 100;
  const d = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const termins = [
    { dateDue: d(10), amount: t },
    { dateDue: d(40), amount: t },
    { dateDue: d(70), amount: r2(res - 2 * t) },
  ];
  await rejected(
    call(F, 'POST', `/invoices/${inv.id}/installments`, {
      termins: termins.map((x, i) => (i === 2 ? { ...x, amount: r2(x.amount + 0.01) } : x)),
    }),
    'termin lebih Rp 0,01 dari sisa',
  );
  await call(F, 'POST', `/invoices/${inv.id}/installments`, { termins });
  await call(F, 'POST', `/invoices/${inv.id}/installments/approve`);
  for (const x of termins) await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: x.amount, method: 'BNK' });
  const i = await paid(inv);
  check(
    i.paymentState === 'paid' && same(i.amountResidual, 0),
    `3 termin (${termins.map((x) => rp(x.amount)).join(' + ')}) lunas`,
  );
  check(
    i.installments.rows.every((x) => x.status === 'lunas'),
    'semua termin lunas',
  );
  check(same(await glOf(accReceivable, inv.name), 0), 'piutang di buku besar nol');
});

// ---------- uang muka dan kirim sebagian ----------
await test('N12 dibayar lunas di muka, dikirim 1 + 2 (PPN dibulatkan per invoice)', async () => {
  const p = await newProduct();
  const so = await orderWithStock([line(p, 3, { priceUnit: 33333.33 })]);
  await call(F, 'POST', '/payments', { saleId: so.id, amount: so.amountTotal, kind: 'lunas', method: 'BNK' });
  const [ds] = await call(O, 'POST', `/transfers/from-sale/${so.id}`);
  const t = await call(O, 'GET', `/transfers/${ds.id}`);
  const v = await call(O, 'POST', `/transfers/${ds.id}/validate`, {
    moves: t.moves.map((m) => ({ id: m.id, quantity: 1 })),
  });
  const inv1 = await call(F, 'POST', `/invoices/from-sale/${so.id}`, {});
  const i1 = await call(F, 'POST', `/invoices/${inv1.id}/post`);
  const bo = await call(O, 'GET', `/transfers/${v.backorders[0].id}`);
  await call(O, 'POST', `/transfers/${bo.id}/validate`, {
    moves: bo.moves.map((m) => ({ id: m.id, quantity: m.productUomQty })),
  });
  const inv2 = await call(F, 'POST', `/invoices/from-sale/${so.id}`, {});
  const i2 = await call(F, 'POST', `/invoices/${inv2.id}/post`);
  const sum = r2(Number(i1.amountTotal) + Number(i2.amountTotal));
  note(
    `SO ${rp(so.amountTotal)}; invoice ${rp(i1.amountTotal)} + ${rp(i2.amountTotal)} = ${rp(sum)} (selisih ${rp(r2(sum - so.amountTotal))})`,
  );
  const a = await paid(i1),
    b = await paid(i2);
  check(
    a.paymentState === 'paid' && same(a.amountResidual, 0),
    `invoice 1 lunas dari uang muka (sisa ${rp(a.amountResidual)})`,
  );
  check(
    b.paymentState === 'paid' && same(b.amountResidual, 0),
    `invoice 2 lunas dari uang muka (sisa ${rp(b.amountResidual)})`,
  );
  check(
    same(await glOf(accReceivable, i1.name), 0) && same(await glOf(accReceivable, i2.name), 0),
    'piutang kedua invoice nol',
  );
  const s = await call(S, 'GET', `/sales-orders/${so.id}`);
  note(`pembayaran SO: ${JSON.stringify(s.payment)}`);
  check(!(s.payment?.available > 0.005), `tidak ada sisa uang muka menggantung (${rp(s.payment?.available || 0)})`);
});

await test('N13 uang muka 30% dari total ganjil, lalu pelunasan sisa', async () => {
  const p = await newProduct();
  const so = await orderWithStock([line(p, 7, { priceUnit: 14285.71 })]);
  const dp = r2(Number(so.amountTotal) * 0.3);
  await call(F, 'POST', '/payments', { saleId: so.id, amount: dp, kind: 'dp', method: 'BNK' });
  const inv = await deliverInvoice(so.id);
  const i0 = await paid(inv);
  check(
    same(i0.amountResidual, r2(so.amountTotal - dp)),
    `sisa invoice ${rp(i0.amountResidual)} = total − DP ${rp(dp)}`,
  );
  await call(F, 'POST', '/payments', { invoiceId: inv.id, amount: i0.amountResidual, method: 'BNK' });
  const i = await paid(inv);
  check(i.paymentState === 'paid' && same(i.amountResidual, 0), 'invoice lunas');
  const s = await call(S, 'GET', `/sales-orders/${so.id}`);
  check(s.payment?.paidFull, 'SO lunas');
  check(same(await glOf(accReceivable, inv.name), 0), 'piutang di buku besar nol');
});

// ---------- pembelian ----------
await test('N14 PO harga beli bersen: DP 30% + tagihan + dibayar kurang Rp 0,30', async () => {
  const p = await newProduct({ cost: 12345.67 });
  const q = await quote([line(p, 7, { priceUnit: 20000 })]);
  await confirm(q);
  const [po0] = await call(F, 'POST', `/purchase-orders/from-sale/${q.id}`);
  await payDp(po0.id);
  await call(F, 'POST', `/purchase-orders/${po0.id}/confirm`);
  await receiveAll(po0.id);
  const po = await call(F, 'GET', `/purchase-orders/${po0.id}`);
  const b = await call(F, 'POST', `/invoices/from-purchase/${po.id}`, { ref: `NOM-${RUN_TAG}` });
  const bill = await call(F, 'POST', `/invoices/${b.id}/post`);
  check(same(bill.amountTotal, po.amountTotal), `tagihan ${rp(bill.amountTotal)} = PO ${rp(po.amountTotal)}`);
  await call(F, 'POST', '/payments', { purchaseId: po.id, amount: r2(bill.amountResidual - 0.3), method: 'BNK' });
  const s = await call(F, 'GET', `/purchase-orders/${po.id}`);
  check(
    s.mtppPaymentState === 'lunas' && same(s.mtppAmountDue, 0),
    `PO ${s.mtppPaymentState}, sisa ${rp(s.mtppAmountDue)}`,
  );
  if (accPayable) check(same(await glOf(accPayable, bill.name), 0), 'utang di buku besar nol');
});

await test('N15 neraca saldo tetap seimbang', async () => {
  check(await balanced(), 'total debit = total kredit');
});

console.log(`\nRingkasan nominal-flow: ${passed} lulus, ${failed} gagal`);
process.exit(failed ? 1 : 0);
