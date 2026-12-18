import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Col, sortRows } from './reports.helpers';

const cols: Col[] = [
  { key: 'name', title: 'Nama' },
  { key: 'total', title: 'Total', type: 'money' },
  { key: 'date', title: 'Tanggal', type: 'date' },
];
const rows = [
  { name: 'budi', total: 200, date: '2026-03-01' },
  { name: 'Andi', total: 1000, date: null },
  { name: 'citra', total: null, date: '2026-01-15' },
];

test('urut naik menurut angka, bukan teks', () => {
  assert.deepEqual(
    sortRows(rows, cols, 'total', 'asc').map((r) => r.total),
    [200, 1000, null],
  );
});
test('urut turun, nilai kosong tetap di akhir', () => {
  assert.deepEqual(
    sortRows(rows, cols, 'total', 'desc').map((r) => r.total),
    [1000, 200, null],
  );
  assert.deepEqual(
    sortRows(rows, cols, 'date', 'desc').map((r) => r.date),
    ['2026-03-01', '2026-01-15', null],
  );
});
test('teks tanpa membedakan huruf besar', () => {
  assert.deepEqual(
    sortRows(rows, cols, 'name', 'asc').map((r) => r.name),
    ['Andi', 'budi', 'citra'],
  );
});
test('kolom tidak dikenal: urutan asli', () => {
  assert.equal(sortRows(rows, cols, 'x', 'desc'), rows);
});
