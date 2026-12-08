import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropshipFlow } from './dropshipFlow.ts';

const base = { state: 'sale', lines: [{ mtppIsDropship: true }], payment: { dpMet: false, dpPercent: 30 } };
const cur = (o: any) => dropshipFlow(o).find((s) => s.status === 'process')?.key;

test('alur dropship hanya untuk SO berbaris dropship', () => {
  assert.deepEqual(dropshipFlow({ state: 'sale', lines: [{ mtppIsDropship: false }] }), []);
  assert.deepEqual(dropshipFlow({ ...base, state: 'draft' }), []);
  assert.equal(dropshipFlow(base).length, 6);
});

test('langkah berjalan berurutan', () => {
  assert.equal(cur(base), 'dp');
  const paid = { ...base, payment: { dpMet: true } };
  assert.equal(cur(paid), 'send');
  const po = (state: string, dpPaid = false) => [{ id: 1, name: 'PO/1', state, isDropship: true, dpPaid }];
  assert.equal(cur({ ...paid, purchaseOrders: po('draft') }), 'send');
  assert.equal(cur({ ...paid, purchaseOrders: po('sent') }), 'podp');
  assert.equal(cur({ ...paid, purchaseOrders: po('sent', true) }), 'confirm');
  const tr = (state: string, r: string | null = null) => [
    { id: 9, name: 'DO/1', code: 'outgoing', state, dropship: true, mtppReceiptState: r },
  ];
  assert.equal(cur({ ...paid, purchaseOrders: po('purchase', true), transfers: tr('waiting') }), 'receive');
  const s = dropshipFlow({ ...paid, purchaseOrders: po('purchase', true), transfers: tr('done', 'pending_proof') });
  assert.equal(s.find((x) => x.key === 'receive')?.status, 'process');
  assert.match(s.find((x) => x.key === 'receive')?.note || '', /bukti terima menyusul/);
  const got = { ...paid, purchaseOrders: po('done', true), transfers: tr('done', 'received') };
  assert.equal(cur({ ...got, invoiceStatus: 'to_invoice' }), 'invoice');
  assert.equal(
    cur({ ...got, invoiceStatus: 'invoiced', invoices: [{ id: 3, moveType: 'out_invoice', state: 'posted' }] }),
    undefined,
  );
});

test('pelanggan baru: uang muka cukup untuk kirim PO dan bayar principal, konfirmasi setelah lunas', () => {
  const nb = { ...base, partner: { mtppIsNewCustomer: true } };
  assert.equal(dropshipFlow(nb).length, 7);
  const po = [{ id: 1, name: 'PO/1', state: 'sent', isDropship: true, dpPaid: true }];
  const dp = { ...nb, purchaseOrders: po, payment: { dpMet: true, paidFull: false } };
  assert.equal(cur({ ...dp, purchaseOrders: [{ ...po[0], dpPaid: false }] }), 'podp');
  assert.equal(cur(dp), 'lunas');
  assert.equal(cur({ ...dp, payment: { dpMet: true, paidFull: true } }), 'confirm');
});
