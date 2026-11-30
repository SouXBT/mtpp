import { useState } from 'react';
import { Button, Modal, Tooltip } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useCan } from '../../app/auth';
import { useFetch } from '../../shared/hooks';
import { api, qf, run } from '../../shared/lib';

// Isi ulang stok minimum (seperti reordering rule Odoo): produk yang stok bebasnya ditambah barang PO yang belum datang
// di bawah batas minimum dipesan sampai 2x minimum, satu PO per principal. Dipakai di Perlu PO Principal dan Stok.
export function ReplenishButton({ type = 'default', onDone }: { type?: 'default' | 'primary'; onDone?: () => void }) {
  const can = useCan();
  const nav = useNavigate();
  const allowed = can('pengadaan', 'create');
  const plan = useFetch<any[]>(allowed ? '/purchase-orders/replenish/plan' : null);
  const [busy, setBusy] = useState(false);
  if (!allowed) return null;
  const n = (plan.data || []).filter((x) => !x.issue).length;
  const skipped = (plan.data || []).filter((x) => x.issue);
  const open = () =>
    Modal.confirm({
      title: 'Buat PO isi ulang stok minimum?',
      width: 560,
      content: (
        <>
          <p>Dipesan sampai 2× batas minimum, satu PO per principal:</p>
          <ul style={{ paddingLeft: 18, maxHeight: 260, overflow: 'auto' }}>
            {(plan.data || [])
              .filter((x) => !x.issue)
              .map((x) => (
                <li key={`${x.productId}-${x.warehouseId}`}>
                  {x.product} ({x.warehouse}): {qf(x.qty)} · bebas {qf(x.free)}, dalam perjalanan {qf(x.incoming)},
                  minimum {qf(x.minQty)}
                </li>
              ))}
          </ul>
          {skipped.length > 0 && (
            <>
              <p className="muted">Dilewati, perlu diperbaiki dulu:</p>
              <ul className="muted" style={{ paddingLeft: 18 }}>
                {skipped.map((x) => (
                  <li key={`s-${x.productId}-${x.warehouseId}`}>
                    {x.product} ({x.warehouse}): {x.issue}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      ),
      okText: 'Buat PO',
      cancelText: 'Batal',
      onOk: async () => {
        setBusy(true);
        const r = await run(api.post('/purchase-orders/replenish'), 'PO isi ulang stok dibuat');
        setBusy(false);
        plan.reload();
        onDone?.();
        if (r?.length === 1) nav(`/pengadaan/${r[0].id}`);
        else if (r?.length) nav('/pengadaan?state=draft');
      },
    });
  // tombol nonaktif menjelaskan alasannya (dibungkus span karena tombol nonaktif tidak memicu tooltip)
  const why = n
    ? ''
    : skipped.length
      ? `Tidak ada yang bisa dipesan. ${skipped.length} produk perlu diperbaiki dulu: ${skipped
          .map((x) => `${x.product} (${x.issue})`)
          .join('; ')}`
      : 'Tidak ada yang perlu dipesan: stok bebas di atas batas minimum, atau stok rendah sudah dipesan dan menunggu barang datang (lihat Stok Minimum).';
  return (
    <Tooltip title={why}>
      <span>
        <Button type={type} loading={busy} disabled={!n} onClick={open}>
          Isi Ulang Stok Minimum{n ? ` (${n} produk)` : ''}
        </Button>
      </span>
    </Tooltip>
  );
}

// Status stok minimum (GET /purchase-orders/replenish/status): satu sumber untuk halaman Stok Minimum,
// pemberitahuan lonceng, Beranda, dan halaman Stok. reloadKey: muat ulang saat halaman berganti.
export function useMinStatus(reloadKey?: any) {
  const can = useCan();
  const st = useFetch<any[]>(can('stok') ? '/purchase-orders/replenish/status' : null, undefined, [reloadKey]);
  const rows = st.data || [];
  const by = (k: string) => rows.filter((r) => r.status === k);
  return {
    rows,
    loading: st.loading,
    reload: st.reload,
    perlu: by('perlu'),
    dipesan: by('dipesan'),
    tidakBisa: by('tidak_bisa'),
  };
}

// ringkasan satu baris: "3 perlu dipesan, 2 sudah dipesan, 1 perlu diperbaiki"
export function minStatusText(m: { perlu: any[]; dipesan: any[]; tidakBisa: any[] }) {
  return [
    m.perlu.length ? `${m.perlu.length} perlu dipesan` : null,
    m.dipesan.length ? `${m.dipesan.length} sudah dipesan` : null,
    m.tidakBisa.length ? `${m.tidakBisa.length} perlu diperbaiki` : null,
  ]
    .filter(Boolean)
    .join(', ');
}
