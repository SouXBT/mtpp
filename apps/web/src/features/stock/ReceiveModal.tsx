import { useState } from 'react';
import { Alert, Button, DatePicker, Input, InputNumber, Modal, Radio, Select, Table, Upload } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, qf, run, today } from '../../shared/lib';

// Konfirmasi Diterima surat jalan. Surat jalan gudang: setelah barang keluar (Dalam Pengiriman). Dropship: principal
// sudah mengirim langsung ke pelanggan, wajib No. SJ principal. Bukti terima diunggah sebagai lampiran dokumen; bila
// bukti belum ada, status menjadi "Diterima – bukti menyusul" dengan catatan konfirmasinya, dan dilengkapi kemudian.
// t: detail dari GET /transfers/:id. complete: hanya melengkapi bukti untuk status bukti menyusul.
export function ReceiveModal({ t, onClose }: { t: any; onClose: (ok?: boolean) => void }) {
  const complete = t.mtppReceiptState === 'pending_proof';
  const dropship = !!t.dropship;
  const [v, setV] = useState<any>({
    receivedBy: '',
    receivedDate: today(),
    supplierRef: t.mtppSupplierRef || '',
    proof: 'upload',
    proofMode: 'wa',
    proofNote: '',
  });
  // qty diterima per baris: gudang = qty dikirim; dropship = qty yang dikirim principal (sisa jadi susulan)
  const [qty, setQty] = useState<Record<number, number>>(
    Object.fromEntries(
      (t.moves || []).map((m: any) => [m.id, Number(dropship ? m.quantity || m.productUomQty : m.quantity)]),
    ),
  );
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const upload = v.proof === 'upload';
  const rejected = !dropship && (t.moves || []).some((m: any) => Number(qty[m.id]) < Number(m.quantity));
  const invalid = complete
    ? !file
    : !v.receivedBy.trim() ||
      !v.receivedDate ||
      (dropship && !v.supplierRef.trim()) ||
      (upload ? !file : !v.proofNote.trim()) ||
      !(t.moves || []).some((m: any) => Number(qty[m.id]) > 0 || !dropship);
  const submit = async () => {
    setBusy(true);
    try {
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        if ((await run(api.post(`/records/stock_transfers/${t.id}/attachments`, fd))) === undefined) return;
      }
      const body = complete
        ? {}
        : {
            receivedBy: v.receivedBy.trim(),
            receivedDate: v.receivedDate,
            supplierRef: dropship ? v.supplierRef.trim() : undefined,
            proofMode: upload ? 'upload' : v.proofMode,
            proofNote: upload ? undefined : v.proofNote.trim(),
            moves: (t.moves || []).map((m: any) => ({ id: m.id, quantity: Number(qty[m.id] || 0) })),
          };
      const ok = await run(
        api.post(`/transfers/${t.id}/receive`, body),
        complete ? 'Bukti terima dilengkapi' : 'Barang dikonfirmasi diterima',
      );
      if (ok !== undefined) onClose(true);
    } finally {
      setBusy(false);
    }
  };
  const proofInput = (
    <div style={{ marginTop: 8 }}>
      <Upload
        accept="image/*,application/pdf"
        maxCount={1}
        fileList={file ? [{ uid: '1', name: file.name, status: 'done' } as any] : []}
        beforeUpload={(f) => {
          setFile(f);
          return false;
        }}
        onRemove={() => setFile(null)}
      >
        <Button icon={<UploadOutlined />}>{file ? 'Ganti berkas bukti' : 'Pilih berkas bukti'}</Button>
      </Upload>
      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
        Lembar 1 surat jalan yang ditandatangani penerima, BAST, atau foto serah terima (gambar atau PDF).
      </div>
    </div>
  );
  return (
    <Modal
      open
      width={640}
      title={
        complete
          ? `Lengkapi bukti terima ${t.name}`
          : dropship
            ? `Konfirmasi dropship diterima pelanggan – ${t.name}`
            : `Konfirmasi diterima pelanggan – ${t.name}`
      }
      okText={complete ? 'Simpan bukti' : 'Konfirmasi diterima'}
      cancelText="Batal"
      okButtonProps={{ disabled: invalid, loading: busy }}
      onCancel={() => onClose()}
      onOk={submit}
    >
      {complete ? (
        <>
          <p className="muted">
            Diterima {t.mtppReceivedBy} pada {dayjs(t.mtppReceivedDate).format('D MMMM YYYY')} dengan bukti menyusul (
            {t.proofModeLabel}). Unggah buktinya untuk menyelesaikan surat jalan.
          </p>
          {proofInput}
        </>
      ) : (
        <>
          {dropship && (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              message="Barang dikirim principal dengan surat jalan principal. Catat nomornya dan bukti terima dari pelanggan."
            />
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div className="muted">Nama penerima di lokasi pelanggan</div>
              <Input
                value={v.receivedBy}
                maxLength={80}
                placeholder="mis. Budi (gudang RS Husada)"
                onChange={(e) => setV({ ...v, receivedBy: e.target.value })}
              />
            </div>
            <div>
              <div className="muted">Tanggal diterima</div>
              <DatePicker
                style={{ width: '100%' }}
                format="D MMMM YYYY"
                allowClear={false}
                value={v.receivedDate ? dayjs(v.receivedDate) : null}
                disabledDate={(d) => d.isAfter(dayjs(today()), 'day')}
                onChange={(d) => setV({ ...v, receivedDate: d?.format('YYYY-MM-DD') })}
              />
            </div>
            {dropship && (
              <div style={{ gridColumn: '1 / span 2' }}>
                <div className="muted">No. surat jalan principal</div>
                <Input
                  value={v.supplierRef}
                  maxLength={60}
                  placeholder="nomor pada surat jalan dari principal"
                  onChange={(e) => setV({ ...v, supplierRef: e.target.value })}
                />
              </div>
            )}
          </div>
          <Table<any>
            style={{ marginTop: 12 }}
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={t.moves || []}
            columns={[
              { title: 'Produk', dataIndex: 'product', render: (x, m) => `[${m.code}] ${x}` },
              {
                title: dropship ? 'Dipesan' : 'Dikirim',
                align: 'right',
                render: (_, m) => `${qf(dropship ? m.productUomQty : m.quantity)} ${m.uom}`,
              },
              {
                title: 'Diterima',
                align: 'right',
                render: (_, m) => (
                  <InputNumber
                    size="small"
                    min={0}
                    max={Number(dropship ? m.productUomQty : m.quantity)}
                    value={qty[m.id]}
                    onChange={(x) => setQty({ ...qty, [m.id]: Number(x ?? 0) })}
                  />
                ),
              },
            ]}
          />
          {rejected && (
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 8 }}
              message="Qty yang tidak diterima (ditolak/rusak) dikembalikan ke stok gudang, dan sisa sales order dapat dikirim ulang."
            />
          )}
          {dropship && (t.moves || []).some((m: any) => Number(qty[m.id]) < Number(m.productUomQty)) && (
            <Alert
              type="info"
              showIcon
              style={{ marginTop: 8 }}
              message="Qty yang belum dikirim principal menjadi surat jalan dropship susulan."
            />
          )}
          <div style={{ marginTop: 14 }}>
            <div className="muted">Bukti terima</div>
            <Radio.Group
              value={v.proof}
              onChange={(e) => setV({ ...v, proof: e.target.value })}
              options={[
                { value: 'upload', label: 'Unggah bukti sekarang' },
                { value: 'later', label: 'Bukti belum ada (menyusul)' },
              ]}
            />
            {upload ? (
              proofInput
            ) : (
              <div style={{ marginTop: 8 }}>
                <Select
                  style={{ width: 240 }}
                  value={v.proofMode}
                  onChange={(x) => setV({ ...v, proofMode: x })}
                  options={[
                    { value: 'wa', label: 'Konfirmasi WhatsApp' },
                    { value: 'telepon', label: 'Konfirmasi telepon' },
                    { value: 'foto', label: 'Foto barang di lokasi' },
                  ]}
                />
                <Input.TextArea
                  style={{ marginTop: 8 }}
                  autoSize={{ minRows: 2 }}
                  maxLength={500}
                  placeholder="Siapa yang mengonfirmasi, kapan, dan mengapa bukti belum ada"
                  value={v.proofNote}
                  onChange={(e) => setV({ ...v, proofNote: e.target.value })}
                />
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Status menjadi "Diterima – bukti menyusul". Unggah buktinya paling lambat {t.proofDays || 7} hari
                  setelah tanggal diterima; lewat dari itu Pimpinan mendapat pemberitahuan.
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
