import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, DATA_CHANGED, showErr } from './lib';

// Ambil data dari API, muat ulang saat path atau parameter berubah. Data juga dimuat ulang diam-diam setelah aksi
// apa pun yang mengubah data (event DATA_CHANGED dari lib.ts) dan saat tab browser aktif lagi, supaya halaman dan
// halaman terkait (stok, kekurangan, Beranda, lonceng) langsung menampilkan angka terbaru. Muat ulang diam-diam tidak
// menampilkan indikator muat atau pesan galat, dan hanya mengganti data bila isinya berubah, sehingga isian yang
// sedang disunting di halaman yang menyalin data ke state lokal tidak tertimpa tanpa alasan.
export function useFetch<T = any>(path: string | null, params?: any, deps: any[] = []) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(!!path);
  const key = JSON.stringify(params || {});
  const seq = useRef(0);
  const last = useRef<string | null>(null);
  const load = useCallback(
    async (silent: boolean) => {
      if (!path) return;
      const n = ++seq.current;
      if (!silent) setLoading(true);
      try {
        const r = await api.get(path, { params });
        if (n !== seq.current) return;
        const json = JSON.stringify(r.data);
        if (!silent || json !== last.current) {
          last.current = json;
          setData(r.data);
        }
      } catch (e) {
        if (n === seq.current && !silent) showErr(e);
      } finally {
        if (n === seq.current && !silent) setLoading(false);
      }
    },
    [path, key, ...deps],
  );
  const reload = useCallback(() => load(false), [load]);
  useEffect(() => {
    reload();
  }, [reload]);
  useEffect(() => {
    if (!path) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // beberapa aksi berurutan (mis. cetak lalu kirim) cukup memuat ulang sekali
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => load(true), 150);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') soon();
    };
    window.addEventListener(DATA_CHANGED, soon);
    window.addEventListener('focus', soon);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(DATA_CHANGED, soon);
      window.removeEventListener('focus', soon);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [path, load]);
  return { data, loading, reload, setData };
}

// filter daftar disimpan di URL sehingga bisa dibagikan dan dikembalikan
export function useQueryState(defaults: Record<string, string> = {}) {
  const [sp, setSp] = useSearchParams();
  const state: Record<string, string> = { ...defaults };
  sp.forEach((v, k) => (state[k] = v));
  const set = (patch: Record<string, string | undefined | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === null || v === '') n.delete(k);
      else n.set(k, v);
    }
    setSp(n, { replace: true });
  };
  return [state, set] as const;
}
