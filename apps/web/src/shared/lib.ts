import axios from 'axios';
import dayjs from 'dayjs';
import 'dayjs/locale/id';
import { Modal, message } from 'antd';

dayjs.locale('id');

export const TOKEN_KEY = 'mtpp_token';
export const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};
export const setToken = (t: string) => {
  try {
    t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);
  } catch {}
};

export const api = axios.create({ baseURL: '/api' });
api.interceptors.request.use((c) => {
  const t = getToken();
  if (t) c.headers.Authorization = `Bearer ${t}`;
  return c;
});
// Saldo kas/bank akan minus (kode SALDO_MINUS dari server): tanyakan dulu, lalu kirim ulang permintaan yang sama
// dengan konfirmasi. Berlaku untuk semua pembayaran keluar, kas keluar, jurnal manual, dan pembatalan pembayaran.
const OVERDRAFT_HEADER = 'x-confirm-negative-balance';
const confirmOverdraft = (text: string) =>
  new Promise<boolean>((resolve) =>
    Modal.confirm({
      title: 'Saldo akan minus',
      content: text,
      okText: 'Tetap lanjutkan',
      okButtonProps: { danger: true },
      cancelText: 'Batal',
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  );
// Setelah aksi yang mengubah data berhasil, semua useFetch yang sedang tampil (halaman, Beranda, lonceng) memuat
// ulang diam-diam sehingga angka stok, kekurangan, dan status di halaman terkait ikut berubah tanpa muat ulang manual.
export const DATA_CHANGED = 'mtpp:data-changed';
const MUTATES = ['post', 'put', 'patch', 'delete'];
api.interceptors.response.use(
  (r) => {
    const m = String(r.config?.method || '').toLowerCase();
    if (MUTATES.includes(m) && !String(r.config?.url).includes('/auth/')) window.dispatchEvent(new Event(DATA_CHANGED));
    return r;
  },
  async (e) => {
    if (e.response?.status === 401 && !String(e.config?.url).includes('/auth/login')) {
      setToken('');
      if (location.pathname !== '/login') location.href = '/login';
    }
    if (e.response?.data?.code === 'SALDO_MINUS' && e.config && !e.config.headers?.[OVERDRAFT_HEADER]) {
      if (await confirmOverdraft(String(e.response.data.message))) {
        e.config.headers[OVERDRAFT_HEADER] = '1';
        return api.request(e.config);
      }
      e.overdraftCancelled = true;
    }
    return Promise.reject(e);
  },
);

export const errMsg = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(', ') : m || e?.message || 'Terjadi kesalahan';
};
export const showErr = (e: any) =>
  e?.overdraftCancelled ? message.info('Dibatalkan: saldo tidak jadi dibuat minus') : message.error(errMsg(e));

// panggilan dengan pesan sukses/gagal standar
export async function run(p: Promise<{ data: any }>, ok?: string): Promise<any> {
  try {
    const r = await p;
    if (ok) message.success(ok);
    return r.data;
  } catch (e) {
    showErr(e);
    return undefined;
  }
}

// file (PDF/xlsx) dibuka memakai token pada query string
export const fileUrl = (path: string) =>
  `/api${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(getToken())}`;
export const openFile = (path: string) => window.open(fileUrl(path), '_blank');
// Simpan tanda cetak di server lalu buka PDF. Tab dibuka saat klik (bukan setelah menunggu server) supaya tidak
// diblokir sebagai pop-up; bila server menolak, tab ditutup lagi.
export async function printThen(mark: (() => Promise<{ data: any }>) | null, path: string): Promise<boolean> {
  const w = window.open('about:blank', '_blank');
  if (mark && (await run(mark())) === undefined) {
    w?.close();
    return false;
  }
  if (w) w.location.href = fileUrl(path);
  else openFile(path);
  return true;
}

// pembayaran dikirim sebagai multipart supaya bukti transfer (field "file") ikut tersimpan
export const paymentForm = (body: Record<string, any>, file?: File | null) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) if (v !== undefined && v !== null && v !== '') fd.append(k, String(v));
  if (file) fd.append('file', file);
  return fd;
};
export const nf = (n: any, d = 0) =>
  Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
// rupiah selalu dengan dua desimal, mis. 1.500.000,00
export const idr = (n: any) => nf(n, 2);
// input rupiah gaya Indonesia (titik ribuan, koma desimal): 33.333,33 <-> 33333.33, paling banyak 2 desimal
export const rupiahInput = {
  precision: 2,
  formatter: (v: any) => {
    if (v === undefined || v === null || v === '') return '';
    const [i, d] = String(v).split('.');
    return i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d !== undefined ? ',' + d : '');
  },
  parser: (s: any) =>
    String(s ?? '')
      .replace(/\./g, '')
      .replace(',', '.') as any,
};
export const rp = (n: any) => 'Rp ' + idr(n);
export const qf = (n: any) => nf(n, Number(n) % 1 ? 2 : 0);
export const pct = (n: any) => nf(n, 1) + '%';
export const short = (n: any) => {
  const v = Number(n || 0),
    a = Math.abs(v);
  if (a >= 1e12) return nf(v / 1e12, 2) + ' T';
  if (a >= 1e9) return nf(v / 1e9, 2) + ' M';
  if (a >= 1e6) return nf(v / 1e6, a >= 1e8 ? 0 : 1) + ' jt';
  if (a >= 1e3) return nf(v / 1e3, 0) + ' rb';
  return nf(v);
};
export const tgl = (d: any) => (d ? dayjs(d).format('D MMM YYYY') : '-');
export const tglJam = (d: any) => (d ? dayjs(d).format('D MMM YYYY HH:mm') : '-');
export const today = () => dayjs().format('YYYY-MM-DD');
export const initials = (n: string) =>
  (n || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();
