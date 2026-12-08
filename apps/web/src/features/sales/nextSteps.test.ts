import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextSteps } from './nextSteps.ts';

const PO = 'Berikutnya: Finance membuat PO Principal.';
const BAYAR =
  'Berikutnya: Finance mencatat pembayaran pelanggan (uang muka atau langsung lunas) beserta bukti transfer.';
const KIRIM = 'Berikutnya: Operasional membuat surat jalan.';
const POSTING = 'Berikutnya: Finance memposting invoice.';
const BAYARINV = 'Berikutnya: Finance mencatat pembayaran invoice.';
const VALIDASI = 'Berikutnya: Operasional mengirim barang dengan surat jalan (Kirim).';
const TERIMA = 'Berikutnya: Operasional mengonfirmasi barang diterima pelanggan (nama penerima dan bukti terima).';
const BUKTI = 'Berikutnya: Operasional melengkapi bukti terima surat jalan yang masih menyusul.';
const TAGIH = 'Berikutnya: Finance membuat invoice.';

test('langkah berikutnya menurut keadaan SO', () => {
  assert.deepEqual(nextSteps({ state: 'draft', shortage: [{ shortage: 1 }] }), []);
  assert.deepEqual(nextSteps({ state: 'cancel', readyItems: 1, canDeliver: true }), []);
  assert.deepEqual(nextSteps({ state: 'sale', shortage: [{ shortage: 2 }] }), [PO]);
  assert.deepEqual(nextSteps({ state: 'sale', shortage: [{ shortage: 0 }] }), []);
  assert.deepEqual(
    nextSteps({
      state: 'sale',
      partner: { mtppIsNewCustomer: true },
      payment: { paidFull: false },
      readyItems: 1,
      canDeliver: false,
    }),
    [BAYAR],
  );
  assert.deepEqual(nextSteps({ state: 'sale', readyItems: 1, canDeliver: true }), [KIRIM]);
  assert.deepEqual(nextSteps({ state: 'sale', readyItems: 0, canDeliver: true }), []);
  assert.deepEqual(nextSteps({ state: 'done', invoiceStatus: 'to_invoice' }), [TAGIH]);
  assert.deepEqual(
    nextSteps({
      state: 'sale',
      shortage: [{ shortage: 1 }],
      readyItems: 1,
      canDeliver: true,
      invoiceStatus: 'to_invoice',
    }),
    [PO, KIRIM, TAGIH],
  );
  assert.deepEqual(nextSteps({ state: 'done', invoiceStatus: 'invoiced' }), []);
});

test('invoice draf memposting, bukan membuat', () => {
  const inv = [{ moveType: 'out_invoice', state: 'draft' }];
  assert.deepEqual(nextSteps({ state: 'sale', invoiceStatus: 'to_invoice', invoices: inv }), [POSTING]);
  assert.deepEqual(nextSteps({ state: 'done', invoiceStatus: 'to_invoice', invoices: inv }), [POSTING]);
});

test('invoice posted belum lunas meminta pembayaran', () => {
  const p = (paymentState: string) => [{ moveType: 'out_invoice', state: 'posted', paymentState }];
  assert.deepEqual(nextSteps({ state: 'sale', invoiceStatus: 'invoiced', invoices: p('not_paid') }), [BAYARINV]);
  assert.deepEqual(nextSteps({ state: 'sale', invoiceStatus: 'to_invoice', invoices: p('partial') }), [
    TAGIH,
    BAYARINV,
  ]);
  assert.deepEqual(nextSteps({ state: 'done', invoiceStatus: 'invoiced', invoices: p('paid') }), []);
});

test('surat jalan keluar yang belum selesai memberi langkah validasi', () => {
  for (const st of ['draft', 'waiting', 'assigned'])
    assert.deepEqual(nextSteps({ state: 'sale', transfers: [{ code: 'outgoing', state: st }] }), [VALIDASI]);
  assert.deepEqual(nextSteps({ state: 'sale', transfers: [{ code: 'outgoing', state: 'done' }] }), []);
  assert.deepEqual(
    nextSteps({ state: 'sale', transfers: [{ code: 'outgoing', state: 'done', mtppReceiptState: 'received' }] }),
    [],
  );
  assert.deepEqual(nextSteps({ state: 'sale', transfers: [{ code: 'incoming', state: 'draft' }] }), []);
});

test('pelanggan baru lunas dengan stok memberi KIRIM; invoiceStatus partial tanpa TAGIH', () => {
  assert.deepEqual(
    nextSteps({
      state: 'sale',
      partner: { mtppIsNewCustomer: true },
      payment: { paidFull: true },
      readyItems: 2,
      canDeliver: true,
    }),
    [KIRIM],
  );
  assert.deepEqual(nextSteps({ state: 'sale', invoiceStatus: 'partial' }), []);
});

test('tagihan lewat masa tenggang menahan surat jalan', () => {
  const s = nextSteps({ state: 'sale', canDeliver: false, readyItems: 2, creditHold: { blocking: true } });
  assert.ok(s.some((x) => x.includes('lewat masa tenggang')));
  assert.ok(!s.some((x) => x.includes('membuat surat jalan')));
});

test('pelanggan baru sudah DP: tagih pelunasan pada tanggal yang disepakati', () => {
  const s = nextSteps({
    state: 'sale',
    partner: { mtppIsNewCustomer: true },
    payment: { paidFull: false, amount: 1000 },
    mtppSettleDate: '2026-12-04',
  });
  assert.ok(s.some((x) => x.includes('menagih pelunasan sisa paling lambat') && x.includes('2026')));
});

test('surat jalan dalam pengiriman dan bukti menyusul meminta konfirmasi diterima', () => {
  const t = (r: string) => [{ code: 'outgoing', state: 'done', mtppReceiptState: r }];
  assert.deepEqual(nextSteps({ state: 'sale', transfers: t('shipped') }), [TERIMA]);
  assert.deepEqual(nextSteps({ state: 'done', transfers: t('pending_proof') }), [BUKTI]);
});

test('dropship: PO dropship setelah uang muka, konfirmasi diterima dari principal', () => {
  const s = nextSteps({
    state: 'sale',
    lines: [{ mtppIsDropship: true }],
    payment: { dpMet: false, dpPercent: 30 },
    purchaseOrders: [{ name: 'PO/1', state: 'draft', isDropship: true }],
  });
  assert.ok(s.some((x) => x.includes('PO dropship ke principal dan surat jalan setelah uang muka masuk')));
  assert.ok(!s.some((x) => x.includes('Menunggu barang dari principal')));
  assert.ok(!s.some((x) => x.includes('mengirim PO dropship')));
  const s2 = nextSteps({
    state: 'sale',
    payment: { dpMet: true },
    purchaseOrders: [{ name: 'PO/1', state: 'sent', isDropship: true }],
  });
  assert.ok(s2.some((x) => x.includes('mengirim PO dropship (PO/1)')));
  const s3 = nextSteps({
    state: 'sale',
    payment: { dpMet: true },
    purchaseOrders: [{ name: 'PO/1', state: 'purchase', isDropship: true }],
    transfers: [{ code: 'outgoing', state: 'waiting', dropship: true }],
  });
  assert.ok(s3.some((x) => x.includes('Principal mengirim barang langsung ke pelanggan')));
  assert.ok(!s3.some((x) => x.includes('Kirim)')));
});

test('menunggu barang dari principal: menurut qty diterima per PO, bukan status PO', () => {
  const tunggu = (s: string[]) => s.some((x) => x.includes('Menunggu barang dari principal'));
  const po = (qtyReceived: number) => ({ name: 'PO/1', state: 'purchase', qtyOrdered: 5, qtyReceived });
  assert.ok(tunggu(nextSteps({ state: 'sale', purchaseOrders: [po(0)] })), 'belum diterima');
  assert.ok(tunggu(nextSteps({ state: 'sale', purchaseOrders: [po(3)] })), 'diterima sebagian');
  // PO tetap berstatus Pesanan (menunggu tagihan) setelah barang diterima semua: tidak lagi menunggu barang
  assert.ok(!tunggu(nextSteps({ state: 'sale', purchaseOrders: [po(5)] })), 'diterima semua');
  assert.ok(!tunggu(nextSteps({ state: 'sale', purchaseOrders: [{ ...po(0), state: 'cancel' }] })), 'PO batal');
  // PO draf atau terkirim belum ada barang diterima: tetap ditunggu
  assert.ok(tunggu(nextSteps({ state: 'sale', purchaseOrders: [{ ...po(0), state: 'draft' }] })), 'PO draf');
});

test('dropship pelanggan baru: PO dikirim setelah uang muka, konfirmasi setelah lunas', () => {
  const po = {
    state: 'sale',
    lines: [{ mtppIsDropship: true }],
    partner: { mtppIsNewCustomer: true },
    purchaseOrders: [{ name: 'PO/1', state: 'draft', isDropship: true }],
  };
  const dp = nextSteps({ ...po, payment: { dpMet: true, paidFull: false, amount: 300 } });
  assert.ok(dp.some((x) => x.includes('mengirim PO dropship (PO/1)') && x.includes('setelah pelanggan baru lunas')));
  assert.ok(dp.some((x) => x.includes('surat jalan dropship terbit setelah lunas')));
  const lunas = nextSteps({ ...po, payment: { dpMet: true, paidFull: true } });
  assert.ok(lunas.some((x) => x.includes('mengirim PO dropship (PO/1)') && !x.includes('setelah pelanggan baru')));
});

test('dropship pelanggan baru: konfirmasi diterima setelah lunas', () => {
  const base = {
    state: 'sale',
    partner: { mtppIsNewCustomer: true },
    transfers: [{ code: 'outgoing', state: 'waiting', dropship: true }],
  };
  const belum = nextSteps({ ...base, payment: { paidFull: false, amount: 1000 } });
  assert.ok(belum.some((x) => x.includes('setelah pelanggan baru melunasi')));
  assert.ok(!belum.some((x) => x.includes('Operasional mengonfirmasi diterima dengan No. SJ principal')));
  const lunas = nextSteps({ ...base, payment: { paidFull: true } });
  assert.ok(lunas.some((x) => x.includes('Operasional mengonfirmasi diterima dengan No. SJ principal')));
});
