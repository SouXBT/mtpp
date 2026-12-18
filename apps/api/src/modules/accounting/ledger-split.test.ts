import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitInstallments } from './ledger-split';

const inv = { moveId: 7, debit: 1000, credit: 0, label: 'INV/1' };
const pay = { moveId: 9, debit: 0, credit: 400, label: 'Bayar' };

test('invoice bercicilan 2 termin menjadi 2 baris, total debit tetap', () => {
  const plans = new Map([
    [
      7,
      [
        { sequence: 1, dateDue: '2027-01-10', amount: 600 },
        { sequence: 2, dateDue: '2027-02-10', amount: 400 },
      ],
    ],
  ]);
  const out = splitInstallments([inv, pay], plans);
  assert.equal(out.length, 3);
  assert.deepEqual(
    out.map((x) => x.debit),
    [600, 400, 0],
  );
  assert.match(out[0].label!, /Cicilan 1\/2, jatuh tempo 10 Jan 2027/);
  assert.equal(out[2], pay);
});

test('bagian yang dibayar sebelum jadwal jadi baris sendiri', () => {
  const plans = new Map([
    [
      7,
      [
        { sequence: 1, dateDue: '2027-01-10', amount: 350.5 },
        { sequence: 2, dateDue: '2027-02-10', amount: 349.5 },
      ],
    ],
  ]);
  const out = splitInstallments([inv], plans);
  assert.deepEqual(
    out.map((x) => x.debit),
    [300, 350.5, 349.5],
  );
  assert.match(out[0].label!, /di luar jadwal cicilan/);
});

test('tanpa jadwal atau jadwal melebihi baris: tidak diubah', () => {
  assert.deepEqual(splitInstallments([inv], new Map()), [inv]);
  const big = new Map([[7, [{ sequence: 1, dateDue: '2027-01-10', amount: 2000 }]]]);
  assert.deepEqual(splitInstallments([inv], big), [inv]);
});
