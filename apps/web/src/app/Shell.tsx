import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, ConfigProvider, Dropdown, Popover, List, Empty, notification } from 'antd';
import { BellOutlined, DownOutlined, LogoutOutlined, UserOutlined, WarningFilled } from '@ant-design/icons';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, useCan } from './auth';
import { Module, activeItem, activeModule, moduleEntry, visibleModules } from './nav';
import { initials, rp, tgl } from '../shared/lib';
import { useFetch } from '../shared/hooks';
import { minStatusText, useMinStatus } from '../features/purchasing/Replenish';

interface Task {
  key: string;
  rows: any[];
  text: string;
  to: string;
  href: (r: any) => string;
  sub: (r: any) => string;
  bad?: boolean;
}

export interface ShellContext {
  setNavHint(h: string | null): void;
}

export function useModules() {
  const { me } = useAuth();
  return visibleModules(me as any) as Module[];
}

export default function Shell() {
  const { me, logout } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const mods = useModules();
  const cur = activeModule(loc.pathname, mods);
  // Petunjuk dari halaman terikat ke rute yang memasangnya, jadi hilang sendiri saat rute berganti.
  const [hint, setHint] = useState<{ path: string; h: string | null }>({ path: '', h: null });
  const setNavHint = useCallback((h: string | null) => setHint({ path: loc.pathname, h }), [loc.pathname]);
  const item = cur ? activeItem(loc.pathname, loc.search, cur, hint.path === loc.pathname ? hint.h : null) : null;
  const acts = useFetch<any[]>('/activities', undefined, [loc.pathname]);
  const due = (acts.data || []).filter((a) => a.overdue || a.dueToday);
  // stok rendah: stok bebas di bawah batas minimum, hanya untuk yang boleh melihat stok
  const can = useCan();
  const low = useFetch<any[]>(can('stok') ? '/stock' : null, { low: 'true' }, [loc.pathname]);
  const lowRows = low.data || [];
  // status stok minimum (perlu dipesan / sudah dipesan / perlu diperbaiki) dan kekurangan untuk SO tanpa aturan minimum
  const minSt = useMinStatus(loc.pathname);
  const soShort = lowRows.filter((r) => r.minQty == null && Number(r.free) + Number(r.incoming || 0) < 0).length;
  const lowText = [minStatusText(minSt), soShort ? `${soShort} kurang untuk SO (lewat Perlu PO Principal)` : null]
    .filter(Boolean)
    .join(', ');
  // bukti terima surat jalan yang menyusul dan sudah lewat batas (Pengaturan > Penagihan)
  const proof = useFetch<any[]>(
    can('gudang') ? '/transfers' : null,
    { kind: 'outgoing', state: 'done', receipt: 'pending_proof', proofOverdue: 'true' },
    [loc.pathname],
  );
  const proofRows = proof.data || [];
  // tugas yang menunggu per peran, dari data transaksi yang sudah ada (sales -> surat jalan -> invoice -> pembayaran)
  const pw = [loc.pathname];
  const canShip = can('penjualan') && can('gudang', 'create');
  const canBill = can('penagihan', 'create');
  const canBuy = can('pengadaan', 'create');
  const tReady = useFetch<any[]>(canShip ? '/sales-orders/worklist/ready' : null, undefined, pw);
  const tOut = useFetch<any[]>(
    can('gudang', 'write') ? '/transfers' : null,
    { kind: 'outgoing', state: 'draft,waiting,assigned' },
    pw,
  );
  const tIn = useFetch<any[]>(
    can('gudang', 'write') ? '/transfers' : null,
    { kind: 'incoming', state: 'draft,waiting,assigned' },
    pw,
  );
  const tPay = useFetch<any[]>(can('penagihan') ? '/sales-orders/worklist/need-payment' : null, undefined, pw);
  const tInvSo = useFetch<any[]>(canBill ? '/sales-orders' : null, { state: 'sale,done' }, pw);
  const tInvDraft = useFetch<any[]>(canBill ? '/invoices' : null, { type: 'invoice', state: 'draft' }, pw);
  const tInvLate = useFetch<any[]>(can('penagihan') ? '/invoices' : null, { type: 'invoice', overdue: 'true' }, pw);
  const tNeedPo = useFetch<any[]>(canBuy && can('penjualan') ? '/sales-orders/worklist/need-po' : null, undefined, pw);
  const tBill = useFetch<any[]>(
    canBuy ? '/invoices' : null,
    { type: 'bill', state: 'posted', paymentState: 'not_paid,partial' },
    pw,
  );
  // setiap tugas membawa dokumennya supaya lonceng bisa menampilkan rincian (nomor, mitra, nominal, tanggal)
  const so = (r: any) => `/penjualan/${r.id}`;
  const dok = (r: any) => `/stok/dok/${r.id}`;
  const inv = (r: any) => `/penagihan/${r.id}`;
  const transferSub = (r: any) =>
    `${r.partner || '-'}${r.origin ? ` · ${r.origin}` : ''} · jadwal ${tgl(r.scheduledDate)}`;
  const rawTasks: Task[] = [
    {
      key: 'ready',
      rows: tReady.data || [],
      text: 'sales order siap dibuatkan surat jalan',
      to: '/stok/siap-dikirim',
      href: so,
      sub: (r) => `${r.partner} · ${rp(r.amountTotal)}${r.indenItems ? ` · ${r.indenItems} barang inden` : ''}`,
    },
    {
      key: 'out',
      rows: tOut.data || [],
      text: 'surat jalan menunggu divalidasi',
      to: '/stok/surat-jalan',
      href: dok,
      sub: transferSub,
    },
    {
      key: 'in',
      rows: tIn.data || [],
      text: 'penerimaan barang menunggu divalidasi',
      to: '/stok/penerimaan',
      href: dok,
      sub: transferSub,
    },
    {
      key: 'pay',
      rows: tPay.data || [],
      text: 'sales order menunggu pembayaran',
      to: '/penagihan/menunggu-bayar',
      href: so,
      sub: (r) => {
        const p = r.payment || {};
        const left = Math.max(0, Number(p.total ?? r.amountTotal) - Number(p.amount || 0));
        return `${r.partner} · perlu ${r.need === 'dp' ? 'DP' : 'lunas'} · sisa ${rp(left)}`;
      },
    },
    {
      key: 'inv',
      rows: (tInvSo.data || []).filter((r) => r.invoiceStatus === 'to_invoice'),
      text: 'sales order siap dibuatkan invoice',
      to: '/penagihan/siap',
      href: so,
      sub: (r) => `${r.partner} · ${rp(r.amountTotal)}`,
    },
    {
      key: 'draft',
      rows: tInvDraft.data || [],
      text: 'invoice draf belum diposting',
      to: '/penagihan?state=draft',
      href: inv,
      sub: (r) => `${r.partner} · ${rp(r.amountTotal)}${r.invoiceOrigin ? ` · ${r.invoiceOrigin}` : ''}`,
    },
    {
      key: 'late',
      rows: (tInvLate.data || []).filter((r) => r.overdue),
      text: 'invoice pelanggan lewat jatuh tempo',
      to: '/penagihan?overdue=true',
      href: inv,
      sub: (r) => `${r.partner} · sisa ${rp(r.amountResidual)} · jatuh tempo ${tgl(r.invoiceDateDue)}`,
      bad: true,
    },
    {
      key: 'po',
      rows: tNeedPo.data || [],
      text: 'sales order perlu PO ke principal',
      to: '/pengadaan/perlu-pesanan',
      href: so,
      sub: (r) =>
        `${r.partner} · kurang ${(r.lines || []).map((x: any) => `${x.name} ${x.shortage}`).join(', ') || `${r.items} produk`}`,
    },
    {
      key: 'bill',
      rows: tBill.data || [],
      text: 'tagihan principal belum lunas',
      to: '/pengadaan/tagihan',
      href: (r) => `/pengadaan/tagihan/${r.id}`,
      sub: (r) => `${r.partner} · sisa ${rp(r.amountResidual)} · jatuh tempo ${tgl(r.invoiceDateDue)}`,
    },
  ];
  const tasks = rawTasks.map((t) => ({ ...t, n: t.rows.length })).filter((t) => t.n > 0);
  const total = due.length + lowRows.length + proofRows.length + tasks.length;
  // pemberitahuan sekali per sesi login, dan lagi bila jumlah produk stok rendah bertambah
  useEffect(() => {
    // pop-up hanya untuk yang dapat menindaklanjuti (gudang atau pengadaan); peran lain cukup lewat lonceng
    if (!lowRows.length || !me || !(can('pengadaan', 'create') || can('gudang', 'write'))) return;
    // tunggu status stok minimum dimuat supaya ringkasannya ikut tampil
    if (minSt.loading) return;
    const key = `mtpp-low-stock-${me.id}`;
    const seen = Number(sessionStorage.getItem(key) || 0);
    if (lowRows.length <= seen) return;
    sessionStorage.setItem(key, String(lowRows.length));
    notification.warning({
      key: 'low-stock',
      message: `Stok rendah: ${lowRows.length} produk`,
      description: (
        <>
          {lowRows
            .slice(0, 3)
            .map((r) => `${r.product} (${r.warehouse})`)
            .join(', ')}
          {lowRows.length > 3 && `, dan ${lowRows.length - 3} lainnya`}. Stok bebas di bawah batas minimum
          {lowText ? `: ${lowText}` : ''}.{!can('pengadaan', 'create') && ' Pemesanan ke principal dilakukan Finance.'}
        </>
      ),
      placement: 'bottomRight',
      duration: 8,
      btn: (
        <a
          onClick={() => {
            notification.destroy('low-stock');
            nav('/stok/minimum');
          }}
        >
          {can('pengadaan', 'create') && minSt.perlu.length ? 'Pesan ulang' : 'Lihat status'}
        </a>
      ),
    });
  }, [lowRows.length, me, minSt.loading]);
  const modMenu = { items: mods.map((m) => ({ key: m.key, label: m.label, onClick: () => nav(moduleEntry(m)) })) };

  const subRef = useRef<HTMLElement>(null);
  const fade = useCallback(() => {
    const el = subRef.current;
    if (!el) return;
    el.dataset.left = String(el.scrollLeft > 2);
    el.dataset.right = String(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);
  useEffect(() => {
    const el = subRef.current;
    if (!el) return;
    el.querySelector('a.active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    fade();
    window.addEventListener('resize', fade);
    return () => window.removeEventListener('resize', fade);
  }, [loc.pathname, loc.search, item, cur, fade]);

  return (
    <>
      <div className="appbar">
        <header className="topbar">
          <Link className="brand" to="/">
            <img className="logo" src="/logo.png" alt="Logo MTPP" />
            <span>MTPP Distribusi</span>
          </Link>
          <nav className="nav" aria-label="Modul">
            {mods.map((m) => (
              <Link
                key={m.key}
                to={moduleEntry(m)}
                className={m.key === cur?.key ? 'active' : ''}
                aria-current={m.key === cur?.key ? 'page' : undefined}
              >
                {m.label}
              </Link>
            ))}
          </nav>
          {/* tanpa animasi: daftar modul langsung bisa diklik, tidak tersangkut di tengah gerak saat halaman sibuk */}
          <ConfigProvider theme={{ token: { motion: false } }}>
            <Dropdown menu={modMenu} trigger={['click']}>
              <button type="button" className="mod">
                {cur ? cur.label : 'Menu'}
                <DownOutlined style={{ fontSize: 10, opacity: 0.7 }} />
              </button>
            </Dropdown>
          </ConfigProvider>
          <span className="topspace" />
          <Popover
            placement="bottomRight"
            trigger="click"
            title="Pemberitahuan"
            content={
              <div style={{ width: 380, maxHeight: '70vh', overflowY: 'auto' }}>
                {tasks.map((t) => (
                  <List
                    key={t.key}
                    size="small"
                    header={
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Badge count={t.n} color="#90241D" overflowCount={99} />
                        <b>{t.text}</b>
                      </span>
                    }
                    dataSource={t.rows.slice(0, 3)}
                    footer={<Link to={t.to}>{t.n > 3 ? `Lihat semua ${t.n} dokumen` : 'Buka daftar'}</Link>}
                    renderItem={(r: any) => (
                      <List.Item style={{ cursor: 'pointer' }} onClick={() => nav(t.href(r))}>
                        <List.Item.Meta
                          title={r.name}
                          description={<span className={t.bad ? 'loss' : ''}>{t.sub(r)}</span>}
                        />
                      </List.Item>
                    )}
                  />
                ))}
                {proofRows.length > 0 && (
                  <List
                    size="small"
                    header={<b>Bukti terima terlambat</b>}
                    dataSource={proofRows.slice(0, 5)}
                    footer={<Link to="/stok/surat-jalan?tab=proof">Lihat semua surat jalan bukti belum lengkap</Link>}
                    renderItem={(r: any) => (
                      <List.Item style={{ cursor: 'pointer' }} onClick={() => nav(`/stok/dok/${r.id}`)}>
                        <List.Item.Meta
                          avatar={<WarningFilled style={{ color: '#90241D' }} />}
                          title={r.name}
                          description={
                            <span className="loss">
                              {r.partner} · diterima {tgl(r.mtppReceivedDate)}, bukti belum diunggah
                            </span>
                          }
                        />
                      </List.Item>
                    )}
                  />
                )}
                {lowRows.length > 0 && (
                  <List
                    size="small"
                    header={
                      <>
                        <b>Stok rendah</b>
                        {lowText && (
                          <div className="muted" style={{ fontSize: 12 }}>
                            {lowText}
                          </div>
                        )}
                      </>
                    }
                    dataSource={lowRows.slice(0, 5)}
                    footer={
                      <span style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                        <Link to="/stok?low=true">
                          {lowRows.length > 5 ? `Lihat semua ${lowRows.length} produk` : 'Buka Stok per Gudang'}
                        </Link>
                        <Link to="/stok/minimum">
                          {can('pengadaan', 'create') && minSt.perlu.length
                            ? `Pesan ulang (${minSt.perlu.length} perlu dipesan)`
                            : 'Status stok minimum'}
                        </Link>
                      </span>
                    }
                    renderItem={(r: any) => (
                      <List.Item style={{ cursor: 'pointer' }} onClick={() => nav('/stok?low=true')}>
                        <List.Item.Meta
                          avatar={<WarningFilled style={{ color: '#90241D' }} />}
                          title={r.product}
                          description={
                            <span className="loss">
                              {r.warehouse} · bebas {r.free}
                              {r.minQty != null ? `, minimum ${r.minQty}` : ' (terikat SO melebihi stok)'}
                            </span>
                          }
                        />
                      </List.Item>
                    )}
                  />
                )}
                {due.length ? (
                  <List
                    size="small"
                    header={
                      lowRows.length > 0 || tasks.length > 0 || proofRows.length > 0 ? (
                        <b>Aktivitas jatuh tempo</b>
                      ) : undefined
                    }
                    dataSource={due}
                    renderItem={(a: any) => (
                      <List.Item style={{ cursor: 'pointer' }} onClick={() => nav(linkOf(a.resModel, a.resId))}>
                        <List.Item.Meta
                          title={a.summary}
                          description={
                            <span className={a.overdue ? 'loss' : ''}>
                              {a.resName || ''} · {tgl(a.dateDeadline)}
                            </span>
                          }
                        />
                      </List.Item>
                    )}
                  />
                ) : (
                  !lowRows.length &&
                  !proofRows.length &&
                  !tasks.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Tidak ada pemberitahuan" />
                )}
              </div>
            }
          >
            <button type="button" className="bell" aria-label="Pemberitahuan">
              <Badge count={total} size="small">
                <BellOutlined style={{ fontSize: 18 }} />
              </Badge>
            </button>
          </Popover>
          <Dropdown
            menu={{
              items: [
                { key: 'p', icon: <UserOutlined />, label: 'Profil dan kata sandi', onClick: () => nav('/profil') },
                {
                  key: 'o',
                  icon: <LogoutOutlined />,
                  label: 'Keluar',
                  onClick: () => {
                    logout();
                    nav('/login');
                  },
                },
              ],
            }}
            trigger={['click']}
          >
            <button type="button" className="userbox" aria-label="Akun">
              <span className="who">
                {me?.name?.split(' ')[0]} · {me?.groupName}
              </span>
              <span className="avatar">{initials(me?.name || '')}</span>
            </button>
          </Dropdown>
        </header>
        {cur && cur.items.length > 0 && (
          <nav className="subnav" aria-label={`Menu ${cur.label}`} ref={subRef} onScroll={fade}>
            {cur.items.map((i) => (
              <Link
                key={i.to}
                to={i.to}
                className={i === item || (item && i.to === item.to && i.match === item.match) ? 'active' : ''}
                aria-current={item && i.to === item.to && i.match === item.match ? 'page' : undefined}
              >
                {i.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <main className="page">
        <Outlet context={{ setNavHint } satisfies ShellContext} />
      </main>
    </>
  );
}

export const linkOf = (model: string, id: number) =>
  (
    ({
      sales_orders: `/penjualan/${id}`,
      purchase_orders: `/pengadaan/${id}`,
      stock_transfers: `/stok/dok/${id}`,
      journal_entries: `/penagihan/${id}`,
      partners: `/master/pelanggan/${id}`,
      products: `/master/produk/${id}`,
    }) as any
  )[model] || '/';
