import { useEffect, useState } from 'react';
import { Alert, Button, DatePicker, Descriptions, Input, InputNumber, Modal, Radio, Select, Table, Tag } from 'antd';
import { PrinterOutlined, WarningFilled } from '@ant-design/icons';
import dayjs from 'dayjs';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCan } from '../../app/auth';
import { useFetch, useQueryState } from '../../shared/hooks';
import { api, openFile, printThen, qf, run, tgl, tglJam } from '../../shared/lib';
import { LABEL, emptyText, PageHead, Pill, RelatedBar, SearchBar, StatusBar } from '../../shared/ui';
import { ReplenishButton, minStatusText, useMinStatus } from '../purchasing/Replenish';
import { GroupSelect, groupCols, groupRows } from '../../shared/ui';
import Chatter from '../../shared/Chatter';
import Crud from '../../shared/Crud';
import { useCreateDelivery } from './createDelivery';
import { ReceiveModal } from './ReceiveModal';

export function StockOverview() {
  const [qs, set] = useQueryState({});
  const list = useFetch<any[]>('/stock', {
    warehouseId: qs.warehouseId,
    categoryId: qs.categoryId,
    low: qs.low,
    q: qs.q,
  });
  const low = useFetch<any[]>('/stock', { low: 'true' });
  const minSt = useMinStatus();
  const wh = useFetch<any[]>('/warehouses');
  const cats = useFetch<any[]>('/categories');
  const [q, setQ] = useState(qs.q || '');
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Stok per Gudang</h1>
        <div className="toolbar" style={{ margin: 0 }}>
          <Input.Search
            allowClear
            placeholder="cari produk..."
            style={{ width: 360 }}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (!e.target.value) set({ q: undefined });
            }}
            onSearch={(v) => set({ q: v || undefined })}
          />
          <Select
            allowClear
            placeholder="Gudang"
            style={{ width: 230 }}
            value={qs.warehouseId ? +qs.warehouseId : undefined}
            onChange={(v) => set({ warehouseId: v ? String(v) : undefined })}
            options={(wh.data || []).map((w) => ({ value: w.id, label: w.name }))}
          />
          <Select
            allowClear
            placeholder="Kategori"
            style={{ width: 170 }}
            value={qs.categoryId ? +qs.categoryId : undefined}
            onChange={(v) => set({ categoryId: v ? String(v) : undefined })}
            options={(cats.data || []).map((c) => ({ value: c.id, label: c.name }))}
          />
          <Button type={qs.low ? 'primary' : 'default'} onClick={() => set({ low: qs.low ? undefined : 'true' })}>
            Stok rendah
          </Button>
        </div>
      </div>
      <div className="toolbar">
        <Button
          onClick={() =>
            openFile(`/reports/stok_gudang/export?format=xlsx${qs.warehouseId ? '&warehouseId=' + qs.warehouseId : ''}`)
          }
        >
          Ekspor
        </Button>
        <span className="spacer" />
        {(low.data?.length || 0) > 0 && (
          <Link to="/stok/minimum">
            <span className="pill red">
              <WarningFilled /> Stok rendah: {low.data!.length} produk
              {minStatusText(minSt) ? ` (${minStatusText(minSt)})` : ''}
            </span>
          </Link>
        )}
        {/* masalah dan tindakannya di satu tempat: stok rendah langsung bisa dipesan ulang ke principal */}
        <ReplenishButton type={minSt.perlu.length > 0 ? 'primary' : 'default'} onDone={minSt.reload} />
      </div>
      <div className="card" style={{ padding: 0 }}>
        <Table<any>
          rowKey="key"
          loading={list.loading}
          dataSource={list.data || []}
          pagination={{ pageSize: 30, hideOnSinglePage: true }}
          columns={[
            {
              title: 'Produk',
              dataIndex: 'product',
              render: (v, r) => (
                <>
                  <div>{v}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {r.code} · {r.category || '-'}
                  </div>
                </>
              ),
            },
            { title: 'Gudang principal', dataIndex: 'warehouse' },
            { title: 'Stok fisik', dataIndex: 'physical', align: 'center', render: qf },
            {
              title: 'Terikat SO',
              children: [
                { title: 'Siap kirim', dataIndex: 'readyQty', align: 'center', render: (v: any) => (v ? qf(v) : '-') },
                {
                  title: 'Inden',
                  dataIndex: 'inden',
                  align: 'center',
                  render: (v: any) => (v ? <span className="loss">{qf(v)}</span> : '-'),
                },
              ],
            },
            {
              title: 'Stok bebas',
              dataIndex: 'free',
              align: 'center',
              render: (v) => <b className={v < 0 ? 'loss' : ''}>{qf(v)}</b>,
            },
            {
              title: 'Dalam pemesanan',
              dataIndex: 'incoming',
              align: 'center',
              render: (v: any) => (v ? <span title="PO principal yang barangnya belum diterima">{qf(v)}</span> : '-'),
            },
            { title: 'Stok minimum', dataIndex: 'minQty', align: 'center', render: (v) => (v == null ? '-' : qf(v)) },
            { title: 'Satuan', dataIndex: 'uom' },
            { title: 'Status', dataIndex: 'status', render: (v) => <Pill v={v} /> },
          ]}
        />
      </div>
      <div className="note">
        Stok bebas = stok fisik dikurangi stok terikat sales order yang belum dikirim. Terikat SO dibagi menjadi Siap
        kirim (sudah ada di gudang) dan Inden (menunggu barang dari principal). Dalam pemesanan = barang PO principal
        yang belum diterima; stok fisik baru bertambah saat Operasional memvalidasi Penerimaan Barang, bukan saat PO
        dikonfirmasi. Persediaan memakai metode periodik sehingga mutasi stok tidak membuat jurnal.
      </div>
    </>
  );
}

export function TransferList({ kind }: { kind: 'incoming' | 'outgoing' }) {
  const [qs, set] = useQueryState({ tab: 'open' });
  const list = useFetch<any[]>('/transfers', {
    kind,
    q: qs.q,
    late: qs.late,
    from: qs.from,
    to: qs.to,
    state:
      qs.tab === 'open' ? 'draft,waiting,assigned' : ['done', 'shipped', 'proof'].includes(qs.tab) ? 'done' : undefined,
    receipt: qs.tab === 'shipped' ? 'shipped' : qs.tab === 'proof' ? 'pending_proof' : undefined,
    sort: 'date',
  });
  const nav = useNavigate();
  return (
    <>
      <PageHead
        title={kind === 'incoming' ? 'Penerimaan Barang' : 'Surat Jalan'}
        sub={
          kind === 'incoming'
            ? 'PO Principal yang barangnya belum diterima beserta perkiraan tanggal tiba.'
            : 'Jadwal pengiriman diurutkan menurut tanggal rencana kirim.'
        }
      />
      <SearchBar
        resource={`transfers-${kind}`}
        value={qs.q}
        onChange={(q) => set({ q })}
        filter={qs}
        onApply={(f) => set(f)}
      >
        <Radio.Group
          optionType="button"
          value={qs.tab}
          onChange={(e) => set({ tab: e.target.value })}
          options={[
            { value: 'open', label: kind === 'outgoing' ? 'Belum dikirim' : 'Belum selesai' },
            ...(kind === 'outgoing'
              ? [
                  { value: 'shipped', label: 'Dalam pengiriman' },
                  { value: 'proof', label: 'Bukti belum lengkap' },
                ]
              : []),
            { value: 'done', label: kind === 'outgoing' ? 'Sudah dikirim' : 'Selesai' },
            { value: 'all', label: 'Semua' },
          ]}
        />
        <DatePicker.RangePicker
          format="D MMM YYYY"
          placeholder={['Tanggal kirim dari', 'sampai']}
          value={qs.from ? [dayjs(qs.from), dayjs(qs.to)] : null}
          onChange={(r) => set({ from: r?.[0]?.format('YYYY-MM-DD'), to: r?.[1]?.format('YYYY-MM-DD') })}
        />
        <Button
          type={qs.late ? 'primary' : 'default'}
          danger={!!qs.late}
          onClick={() => set({ late: qs.late ? undefined : 'true' })}
        >
          Terlambat
        </Button>
        <GroupSelect
          value={qs.group}
          onChange={(v) => set({ group: v })}
          options={[
            { value: 'partner', label: kind === 'incoming' ? 'Per principal' : 'Per pelanggan' },
            { value: 'warehouse', label: 'Per gudang' },
            { value: 'date', label: 'Per tanggal' },
            { value: 'state', label: 'Per status' },
          ]}
        />
      </SearchBar>
      <div className="card" style={{ padding: 0 }}>
        <Table<any>
          key={`${qs.group || 'none'}-${list.data?.length || 0}`}
          rowKey="id"
          loading={list.loading}
          dataSource={groupRows(
            list.data,
            qs.group,
            qs.group === 'state'
              ? (r) => r.stateLabel || LABEL.tr[r.state]
              : qs.group === 'date'
                ? (r) => String(r.scheduledDate || '-')
                : undefined,
          )}
          expandable={{ defaultExpandAllRows: true }}
          pagination={{ pageSize: 30, hideOnSinglePage: true }}
          locale={{
            emptyText: emptyText(
              qs,
              qs.tab === 'done'
                ? 'Tidak ada data di tab ini.'
                : kind === 'incoming'
                  ? (qs.tab === 'open' ? 'Tidak ada penerimaan yang belum selesai.' : 'Belum ada penerimaan.') +
                    ' Penerimaan muncul setelah PO dikonfirmasi.'
                  : (qs.tab === 'open' ? 'Tidak ada surat jalan yang belum selesai.' : 'Belum ada surat jalan.') +
                    ' Surat jalan dibuat dari sales order.',
            ),
          }}
          onRow={(r) => ({ onClick: () => !r.__group && nav(`/stok/dok/${r.id}`), className: 'row-link' })}
          columns={groupCols(
            [
              {
                title: 'Nomor',
                dataIndex: 'name',
                render: (v: any, r: any) => (
                  <>
                    <b>{v}</b> {r.dropship && <Tag color="purple">dropship</Tag>} {r.backorderId && <Tag>susulan</Tag>}
                  </>
                ),
              },
              { title: kind === 'incoming' ? 'Principal' : 'Pelanggan / alamat', dataIndex: 'partner' },
              { title: 'Dokumen asal', dataIndex: 'origin' },
              { title: 'Gudang', dataIndex: 'warehouse' },
              {
                title: kind === 'incoming' ? 'Perkiraan tiba' : 'Rencana kirim',
                dataIndex: 'scheduledDate',
                render: (v: any, r: any) => (
                  <span className={r.late ? 'loss' : ''}>
                    {tgl(v)}
                    {r.late ? ' · terlambat' : ''}
                  </span>
                ),
              },
              { title: kind === 'outgoing' ? 'Keluar / selesai' : 'Selesai', dataIndex: 'dateDone', render: tgl },
              {
                title: 'Status',
                dataIndex: 'state',
                render: (v: any, r: any) =>
                  v === 'done' && r.mtppReceiptState && r.mtppReceiptState !== 'received' ? (
                    <Pill v={r.proofOverdue ? 'gagal' : r.mtppReceiptState === 'shipped' ? 'diproses' : 'waiting'}>
                      {r.stateLabel}
                      {r.proofOverdue ? ' · terlambat' : ''}
                    </Pill>
                  ) : (
                    <Pill v={v}>{v === 'done' && kind === 'outgoing' ? 'Diterima' : r.stateLabel}</Pill>
                  ),
              },
            ],
            [],
          )}
        />
      </div>
    </>
  );
}

export function ReadyToShipList() {
  const list = useFetch<any[]>('/sales-orders/worklist/ready');
  const can = useCan();
  const delivery = useCreateDelivery(() => list.reload());
  return (
    <>
      <PageHead
        title="Siap Dikirim"
        sub="Sales order yang stok bebasnya tersedia dan belum dibuatkan surat jalan. Pelanggan baru tampil setelah lunas."
      />
      <div className="card" style={{ padding: 0 }}>
        <Table<any>
          rowKey="id"
          loading={list.loading}
          dataSource={list.data || []}
          pagination={false}
          locale={{ emptyText: 'Tidak ada sales order yang siap dikirim' }}
          columns={[
            { title: 'Sales order', dataIndex: 'name', render: (v, r) => <Link to={`/penjualan/${r.id}`}>{v}</Link> },
            {
              title: 'Pelanggan',
              dataIndex: 'partner',
              render: (v, r) => (
                <>
                  {v} {r.isNewCustomer && <Tag color="gold">baru</Tag>}
                </>
              ),
            },
            { title: 'Tanggal konfirmasi', dataIndex: 'dateConfirm', render: tgl },
            { title: 'Rencana kirim', dataIndex: 'commitmentDate', render: tgl },
            { title: 'Produk siap kirim', dataIndex: 'items', align: 'right' },
            {
              title: 'Produk inden',
              dataIndex: 'indenItems',
              align: 'right',
              render: (v: any) =>
                v ? (
                  <span className="loss" title="Masih menunggu barang dari principal; dikirim menyusul">
                    {v} (menyusul)
                  </span>
                ) : (
                  '-'
                ),
            },
            ...(can('gudang', 'create')
              ? [
                  {
                    title: '',
                    key: 'aksi',
                    align: 'right' as const,
                    render: (_: any, r: any) => (
                      <Button
                        size="small"
                        type="primary"
                        disabled={delivery.isCreating(r.id)}
                        onClick={() => delivery.create(r.id)}
                      >
                        Buat Surat Jalan
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>
    </>
  );
}

export function TransferDetail() {
  const { id } = useParams();
  const can = useCan();
  const doc = useFetch<any>(`/transfers/${id}`);
  const wh = useFetch<any[]>('/warehouses');
  const [t, setT] = useState<any>(null);
  const [dirty, setDirty] = useState(false);
  const [rk, setRk] = useState(0);
  const [recvOpen, setRecvOpen] = useState(false);
  useEffect(() => {
    if (doc.data) {
      setT(JSON.parse(JSON.stringify(doc.data)));
      setDirty(false);
    }
  }, [doc.data]);
  if (!t) return null;
  const open = !['done', 'cancel'].includes(t.state);
  const w = can('gudang', 'write') && open;
  const reload = () => {
    doc.reload();
    setRk(rk + 1);
  };
  const body = () => ({
    scheduledDate: t.scheduledDate,
    note: t.note,
    driver: t.mtppDriver || '',
    vehicle: t.mtppVehicle || '',
    moves: t.moves.map((m: any) => ({ id: m.id, quantity: m.quantity })),
  });
  const save = async () => {
    if (await run(api.patch(`/transfers/${id}`, body()), 'Perubahan disimpan')) reload();
  };
  const act = async (p: string, msg: string, b?: any) => {
    // validasi: qty dikirim bersama validasi (tidak disimpan dulu), data kepala (sopir, kendaraan, catatan) disimpan
    if (dirty) {
      const { moves, ...head } = body();
      if ((await run(api.patch(`/transfers/${id}`, p === 'validate' ? head : { ...head, moves }))) === undefined)
        return;
    }
    if ((await run(api.post(`/transfers/${id}/${p}`, b || {}), msg)) !== undefined) reload();
  };
  const incoming = t.kind === 'incoming';
  const outGudang = t.kind === 'outgoing' && !t.dropship;
  // surat jalan gudang dicetak dulu (tanda cetak di server) sebelum Kirim
  const needPrint = outGudang && open && !t.mtppPrintedDate;
  const print = async () => {
    const ok = await printThen(
      outGudang && open ? () => api.post(`/transfers/${id}/print`, {}) : null,
      `/transfers/${id}/pdf`,
    );
    if (ok && needPrint) reload();
  };
  const partial = t.moves.some((m: any) => Number(m.quantity) < Number(m.productUomQty));
  // penerimaan barang: Validasi. Surat jalan gudang: Kirim (barang keluar) lalu Konfirmasi Diterima.
  // Dropship: langsung Konfirmasi Diterima (No. SJ principal dan bukti terima).
  const validate = () =>
    Modal.confirm({
      title: incoming ? 'Validasi penerimaan barang?' : 'Kirim barang sekarang?',
      content: (
        <>
          {partial
            ? 'Kuantitas kurang dari pesanan; sisanya dibuat sebagai dokumen susulan. '
            : incoming
              ? 'Stok fisik gudang bertambah. '
              : 'Stok fisik gudang berkurang dan status menjadi Dalam Pengiriman. '}
          {!incoming && 'Setelah barang sampai, konfirmasi diterima dengan nama penerima dan bukti terima.'}
        </>
      ),
      okText: incoming ? 'Validasi' : 'Kirim',
      cancelText: 'Batal',
      onOk: () =>
        act('validate', incoming ? 'Penerimaan divalidasi' : 'Barang dikirim, status Dalam Pengiriman', {
          moves: t.moves.map((m: any) => ({ id: m.id, quantity: m.quantity })),
        }),
    });
  const canRecv = can('gudang', 'write');
  const awaitingReceipt = t.kind === 'outgoing' && t.state === 'done' && t.mtppReceiptState === 'shipped';
  const pendingProof = t.kind === 'outgoing' && t.state === 'done' && t.mtppReceiptState === 'pending_proof';
  const statusValue =
    t.state === 'cancel'
      ? 'draft'
      : t.kind === 'outgoing' && t.state === 'done'
        ? t.mtppReceiptState === 'shipped'
          ? 'shipped'
          : t.mtppReceiptState === 'pending_proof'
            ? 'pending_proof'
            : 'done'
        : t.state;
  const title = incoming ? 'Penerimaan Barang' : 'Surat Jalan';
  return (
    <>
      <PageHead
        crumb={{ label: title, to: incoming ? '/stok/penerimaan' : '/stok/surat-jalan' }}
        title={t.name}
        sub={
          <>
            {t.dropship && <Tag color="purple">dropship dari principal</Tag>}
            {t.backorderId && <Tag>Susulan dari {t.backorderName}</Tag>}
            {t.late && <Tag color="red">terlambat</Tag>}
          </>
        }
      />
      <div className="toolbar">
        {dirty && (
          <Button type="primary" onClick={save}>
            Simpan
          </Button>
        )}
        {w && t.kind === 'outgoing' && t.state === 'draft' && !t.dropship && (
          <Button onClick={() => act('ready', 'Surat jalan siap kirim')} disabled={!!t.paymentBlock}>
            Siap Kirim
          </Button>
        )}
        {w && !t.dropship && (
          <Button
            type={dirty || needPrint ? 'default' : 'primary'}
            onClick={validate}
            disabled={!!t.paymentBlock || needPrint}
            title={needPrint ? 'Cetak surat jalan dulu' : undefined}
          >
            {incoming ? 'Validasi' : 'Kirim (barang keluar)'}
          </Button>
        )}
        {w && t.dropship && (
          <Button type="primary" onClick={() => setRecvOpen(true)} disabled={!!t.paymentBlock}>
            Konfirmasi Diterima Pelanggan
          </Button>
        )}
        {canRecv && awaitingReceipt && (
          <Button type="primary" onClick={() => setRecvOpen(true)}>
            Konfirmasi Diterima
          </Button>
        )}
        {canRecv && pendingProof && (
          <Button type="primary" onClick={() => setRecvOpen(true)}>
            Lengkapi Bukti Terima
          </Button>
        )}
        <Button
          type={needPrint && w && !t.paymentBlock ? 'primary' : 'default'}
          icon={<PrinterOutlined />}
          onClick={print}
          disabled={dirty}
          title={dirty ? 'Simpan perubahan dulu supaya surat jalan yang dicetak sesuai' : undefined}
        >
          {incoming ? 'Cetak bukti penerimaan' : 'Cetak surat jalan (3 lembar)'}
        </Button>
        {open && can('gudang', 'delete') && (
          <Button
            danger
            onClick={() =>
              Modal.confirm({
                title: 'Batalkan dokumen?',
                okText: 'Batalkan',
                cancelText: 'Tidak',
                onOk: () => act('cancel', 'Dokumen dibatalkan'),
              })
            }
          >
            Batalkan
          </Button>
        )}
        <span className="spacer" />
        <StatusBar
          value={statusValue}
          steps={
            incoming
              ? [
                  { key: 'waiting', label: 'Menunggu' },
                  { key: 'done', label: 'Selesai' },
                ]
              : t.dropship
                ? [
                    { key: 'waiting', label: 'Menunggu kiriman principal' },
                    ...(statusValue === 'pending_proof' ? [{ key: 'pending_proof', label: 'Bukti menyusul' }] : []),
                    { key: 'done', label: 'Diterima pelanggan' },
                  ]
                : [
                    { key: 'draft', label: 'Draf' },
                    { key: 'assigned', label: 'Siap Kirim' },
                    { key: 'shipped', label: 'Dalam Pengiriman' },
                    ...(statusValue === 'pending_proof' ? [{ key: 'pending_proof', label: 'Bukti menyusul' }] : []),
                    { key: 'done', label: 'Diterima' },
                  ]
          }
        />
      </div>
      <RelatedBar
        items={[
          {
            label: 'Sales Order',
            docs: t.sale && can('penjualan') ? [{ id: t.saleId, name: t.sale.name, to: `/penjualan/${t.saleId}` }] : [],
          },
          {
            label: 'PO Principal',
            docs:
              t.purchase && can('pengadaan')
                ? [{ id: t.purchaseId, name: t.purchase.name, to: `/pengadaan/${t.purchaseId}` }]
                : [],
          },
          {
            label: 'Dokumen susulan',
            docs: (t.backorders || []).map((b: any) => ({
              id: b.id,
              name: b.name,
              to: `/stok/dok/${b.id}`,
              note: LABEL.tr[b.state] || b.state,
            })),
          },
        ]}
      />
      {!t.paymentBlock && needPrint && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Cetak surat jalan dulu"
          description="Tombol Kirim (barang keluar) aktif setelah surat jalan dicetak, supaya lembar surat jalan ikut bersama barang."
        />
      )}
      {t.paymentBlock && <Alert type="warning" showIcon style={{ marginBottom: 16 }} message={t.paymentBlock} />}
      {awaitingReceipt && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Barang sudah keluar gudang dan sedang dalam pengiriman."
          description="Setelah sampai, klik Konfirmasi Diterima: isi nama penerima dan tanggal, lalu unggah lembar 1 yang ditandatangani (atau pilih bukti menyusul). Barang yang ditolak dicatat di sana dan kembali ke stok."
        />
      )}
      {t.dropship && open && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Barang dikirim langsung oleh principal ke pelanggan, dengan surat jalan principal."
          description="Surat jalan MTPP ini menjadi dokumen ke pelanggan dan dasar invoice. Setelah barang sampai, klik Konfirmasi Diterima Pelanggan dan catat No. SJ principal serta bukti terimanya."
        />
      )}
      {pendingProof && (
        <Alert
          type={t.proofOverdue ? 'error' : 'warning'}
          showIcon
          style={{ marginBottom: 16 }}
          message={
            t.proofOverdue
              ? `Bukti terima terlambat: batas ${tgl(t.proofDue)} sudah lewat`
              : `Diterima, bukti terima menyusul paling lambat ${tgl(t.proofDue)}`
          }
          description={`${t.proofModeLabel || ''}${t.mtppProofNote ? ': ' + t.mtppProofNote : ''}. Unggah buktinya lewat Lengkapi Bukti Terima.`}
        />
      )}
      <div className="card">
        <Descriptions column={{ xs: 1, md: 3 }} size="small">
          <Descriptions.Item label={incoming ? 'Principal' : 'Dikirim kepada'}>
            {t.partner?.name}
            {t.partner?.street ? `, ${t.partner.street}` : ''}
          </Descriptions.Item>
          <Descriptions.Item label="Dokumen asal">
            {t.sale ? (
              <Link to={`/penjualan/${t.saleId}`}>{t.sale.name}</Link>
            ) : t.purchase ? (
              <Link to={`/pengadaan/${t.purchaseId}`}>{t.purchase.name}</Link>
            ) : (
              t.origin
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Dari → ke">
            {t.location?.completeName} → {t.locationDest?.completeName}
          </Descriptions.Item>
          <Descriptions.Item label={incoming ? 'Perkiraan tiba' : 'Rencana kirim'}>
            <DatePicker
              disabled={!w}
              size="small"
              format="D MMMM YYYY"
              value={t.scheduledDate ? dayjs(t.scheduledDate) : null}
              onChange={(d) => {
                setT({ ...t, scheduledDate: d?.format('YYYY-MM-DD') });
                setDirty(true);
              }}
            />
          </Descriptions.Item>
          <Descriptions.Item label={t.kind === 'outgoing' && !t.dropship ? 'Barang keluar' : 'Selesai'}>
            {tglJam(t.dateDone)}
          </Descriptions.Item>
          {outGudang && (
            <>
              <Descriptions.Item label="Sopir">
                <Input
                  size="small"
                  disabled={!w}
                  maxLength={80}
                  placeholder="nama sopir"
                  value={t.mtppDriver || ''}
                  onChange={(e) => {
                    setT({ ...t, mtppDriver: e.target.value });
                    setDirty(true);
                  }}
                />
              </Descriptions.Item>
              <Descriptions.Item label="Kendaraan / No. polisi">
                <Input
                  size="small"
                  disabled={!w}
                  maxLength={40}
                  placeholder="mis. L 1234 AB"
                  value={t.mtppVehicle || ''}
                  onChange={(e) => {
                    setT({ ...t, mtppVehicle: e.target.value });
                    setDirty(true);
                  }}
                />
              </Descriptions.Item>
            </>
          )}
          {t.dropship && <Descriptions.Item label="No. SJ principal">{t.mtppSupplierRef || '-'}</Descriptions.Item>}
          {t.mtppReceivedBy && (
            <>
              <Descriptions.Item label="Diterima oleh">{t.mtppReceivedBy}</Descriptions.Item>
              <Descriptions.Item label="Tanggal diterima">{tgl(t.mtppReceivedDate)}</Descriptions.Item>
              <Descriptions.Item label="Bukti terima">
                {t.mtppReceiptState === 'received' ? 'Ada (lihat Lampiran)' : t.proofModeLabel}
              </Descriptions.Item>
            </>
          )}
          {!incoming && !t.dropship && (
            <Descriptions.Item label="Gudang asal">
              {(wh.data || []).find((x) => x.id === t.pickingType?.warehouseId)?.name || '-'}
            </Descriptions.Item>
          )}
        </Descriptions>
        <Table<any>
          style={{ marginTop: 16 }}
          size="middle"
          rowKey="id"
          pagination={false}
          dataSource={t.moves}
          columns={[
            {
              title: 'Produk',
              dataIndex: 'product',
              render: (v, m) => (
                <>
                  [{m.code}] {v}
                </>
              ),
            },
            {
              title: incoming ? 'Dipesan' : 'Dipesan / sisa',
              dataIndex: 'productUomQty',
              align: 'right',
              render: (v, m) => `${qf(v)} ${m.uom}`,
            },
            ...(!incoming && !t.dropship
              ? [
                  {
                    title: 'Stok fisik gudang',
                    dataIndex: 'available',
                    align: 'right' as const,
                    render: (v: any, m: any) => (
                      <span className={Number(v) < Number(m.quantity) ? 'loss' : ''}>{qf(v)}</span>
                    ),
                  },
                ]
              : []),
            {
              title: incoming ? 'Diterima' : 'Dikirim',
              dataIndex: 'quantity',
              align: 'right',
              render: (v, m, i) =>
                w ? (
                  <InputNumber
                    min={0}
                    max={Number(m.productUomQty)}
                    value={v}
                    onChange={(x) => {
                      const ms = [...t.moves];
                      ms[i] = { ...m, quantity: x };
                      setT({ ...t, moves: ms });
                      setDirty(true);
                    }}
                  />
                ) : (
                  qf(v)
                ),
            },
          ]}
        />
        {t.backorders?.length > 0 && (
          <div className="note">
            Dokumen susulan:{' '}
            {t.backorders.map((b: any) => (
              <Link key={b.id} to={`/stok/dok/${b.id}`} style={{ marginRight: 10 }}>
                {b.name} ({b.state})
              </Link>
            ))}
          </div>
        )}
        <div style={{ marginTop: 14 }}>
          <div className="muted">Catatan</div>
          <Input.TextArea
            disabled={!w}
            autoSize={{ minRows: 1 }}
            value={t.note}
            onChange={(e) => {
              setT({ ...t, note: e.target.value });
              setDirty(true);
            }}
          />
        </div>
      </div>
      {t.mtppProofNote && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="muted">Catatan penerimaan</div>
          {t.mtppProofNote}
        </div>
      )}
      <Chatter model="stock_transfers" id={+id!} name={t.name} reloadKey={rk} />
      {recvOpen && (
        <ReceiveModal
          t={t}
          onClose={(ok) => {
            setRecvOpen(false);
            if (ok) reload();
          }}
        />
      )}
    </>
  );
}

const MIN_STATUS: Record<string, { label: string; pill: string }> = {
  aman: { label: 'Aman', pill: 'aman' },
  dipesan: { label: 'Sudah dipesan', pill: 'diproses' },
  perlu: { label: 'Perlu dipesan', pill: 'kurang' },
  tidak_bisa: { label: 'Tidak bisa dipesan', pill: 'waiting' },
};

export function StockRules() {
  const can = useCan();
  const m = useMinStatus();
  const order = ['perlu', 'tidak_bisa', 'dipesan', 'aman'];
  const rows = [...m.rows].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return (
    <>
      <PageHead
        title="Stok Minimum"
        sub="Batas minimum per produk dan gudang. Stok bebas di bawah batas ditandai stok rendah di lonceng, Beranda, dan halaman Stok."
      />
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="Cara kerja stok minimum"
        description={
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            <li>Admin atau Operasional mengatur batas minimum per produk dan gudang di daftar aturan di bawah.</li>
            <li>
              Bila stok bebas (stok fisik dikurangi yang terikat SO) turun di bawah batas, produk ditandai stok rendah.
              Barang dari PO isi ulang yang belum datang ikut dihitung, jadi produk yang sudah dipesan berstatus "Sudah
              dipesan".
            </li>
            <li>
              Finance menekan <b>Isi Ulang Stok Minimum</b>. Sistem membuat PO draf per principal sampai 2× batas
              minimum. Setelah itu PO dikirim, uang muka 30% dibayar ke principal, lalu PO dikonfirmasi. Operasional
              menerima barangnya di Stok &gt; Penerimaan Barang.
            </li>
          </ol>
        }
      />
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="toolbar" style={{ marginTop: 0 }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            Status stok minimum{m.rows.length ? `: ${minStatusText(m) || 'semua aman'}` : ''}
          </h3>
          <span className="spacer" />
          {can('pengadaan', 'create') ? (
            <ReplenishButton type={m.perlu.length ? 'primary' : 'default'} onDone={m.reload} />
          ) : (
            <span className="muted">
              Pemesanan ke principal dilakukan Finance (Pengadaan &gt; Perlu PO Principal &gt; Isi Ulang Stok Minimum).
            </span>
          )}
        </div>
        <Table<any>
          size="small"
          rowKey={(r) => `${r.productId}-${r.warehouseId}`}
          loading={m.loading}
          dataSource={rows}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          locale={{ emptyText: 'Belum ada aturan stok minimum.' }}
          columns={[
            { title: 'Produk', dataIndex: 'product', render: (v, r) => `[${r.code}] ${v}` },
            { title: 'Gudang', dataIndex: 'warehouse' },
            { title: 'Minimum', dataIndex: 'minQty', align: 'right', render: qf },
            {
              title: 'Stok bebas',
              dataIndex: 'free',
              align: 'right',
              render: (v, r) => <span className={v < r.minQty ? 'loss' : ''}>{qf(v)}</span>,
            },
            { title: 'Dalam perjalanan', dataIndex: 'incoming', align: 'right', render: qf },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (v, r) => (
                <>
                  <Pill v={MIN_STATUS[v]?.pill || 'gray'}>{MIN_STATUS[v]?.label || v}</Pill>
                  {v === 'perlu' && r.orderQty > 0 && <span className="muted"> pesan {qf(r.orderQty)}</span>}
                  {v === 'tidak_bisa' && <span className="muted"> {r.issue}</span>}
                  {r.pos?.length > 0 && (
                    <span className="muted">
                      {' '}
                      {r.pos.map((p: any, i: number) => (
                        <span key={p.id}>
                          {i > 0 && ', '}
                          {can('pengadaan') ? <Link to={`/pengadaan/${p.id}`}>{p.name}</Link> : p.name}
                        </span>
                      ))}
                    </span>
                  )}
                </>
              ),
            },
          ]}
        />
      </div>
      <Crud
        path="/stock-rules"
        menu="stok"
        archive={false}
        onChange={m.reload}
        title="aturan stok minimum"
        fields={[
          {
            key: 'productId',
            label: 'Produk',
            type: 'select',
            required: true,
            // termasuk produk yang diarsipkan, supaya aturan lamanya tetap tampil dengan nama produk
            source: {
              path: '/products',
              params: { active: 'all' },
              label: (r) => `[${r.code}] ${r.name}${r.active === false ? ' (diarsipkan)' : ''}`,
            },
          },
          {
            key: 'warehouseId',
            label: 'Gudang',
            type: 'select',
            required: true,
            source: { path: '/warehouses', label: (r) => r.name },
          },
          { key: 'minQty', label: 'Batas minimum', type: 'number', required: true },
        ]}
      />
    </>
  );
}

export function StockMoves() {
  const list = useFetch<any[]>('/stock/moves');
  return (
    <>
      <PageHead title="Mutasi Stok" sub="Setiap validasi penerimaan barang atau surat jalan tercatat sebagai mutasi." />
      <div className="card" style={{ padding: 0 }}>
        <Table<any>
          rowKey="id"
          loading={list.loading}
          dataSource={list.data || []}
          pagination={{ pageSize: 30 }}
          columns={[
            { title: 'Waktu', dataIndex: 'date', render: tglJam },
            { title: 'Dokumen', dataIndex: 'doc', render: (v) => v || 'Stok awal' },
            { title: 'Produk', dataIndex: 'product', render: (v, r) => `[${r.code}] ${v}` },
            { title: 'Dari', dataIndex: 'from' },
            { title: 'Ke', dataIndex: 'to' },
            { title: 'Kuantitas', dataIndex: 'qty', align: 'right', render: qf },
          ]}
        />
      </div>
    </>
  );
}
