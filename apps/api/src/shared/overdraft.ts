import { AsyncLocalStorage } from 'node:async_hooks';

// Saldo kas/bank minus: jurnal yang membuat saldo akun kas atau bank di bawah nol ditolak dengan kode SALDO_MINUS,
// kecuali pengguna sudah mengonfirmasi peringatannya. Layar mengirim ulang permintaan yang sama dengan header
// "x-confirm-negative-balance: 1" (mis. setoran pelanggan belum dicatat sehingga saldo di sistem tertinggal).
export const overdraft = new AsyncLocalStorage<boolean>();
export const negativeConfirmed = () => overdraft.getStore() === true;
export const OVERDRAFT_HEADER = 'x-confirm-negative-balance';
