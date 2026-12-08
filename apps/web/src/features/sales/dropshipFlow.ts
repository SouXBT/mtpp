// Langkah alur dropship di detail sales order: siapa melakukan apa, dan dokumennya. Fungsi murni (diuji unit).
export interface FlowStep {
  key: string;
  title: string;
  role: string;
  status: 'finish' | 'process' | 'wait';
  note?: string;
  doc?: { label: string; to: string };
}

interface Order {
  state: string;
  partner?: { mtppIsNewCustomer?: boolean };
  payment?: { dpMet?: boolean; dpPercent?: number; paidFull?: boolean };
  lines?: { mtppIsDropship?: boolean }[];
  purchaseOrders?: { id: number; name: string; state: string; isDropship?: boolean; dpPaid?: boolean }[];
  transfers?: {
    id: number;
    name: string;
    code?: string;
    state: string;
    dropship?: boolean;
    mtppReceiptState?: string | null;
    mtppSupplierRef?: string | null;
  }[];
  invoices?: { id: number; name?: string; moveType: string; state: string }[];
  invoiceStatus?: string;
}

export function dropshipFlow(o: Order): FlowStep[] {
  if (!['sale', 'done'].includes(o.state) || !(o.lines || []).some((l) => l.mtppIsDropship)) return [];
  const pos = (o.purchaseOrders || []).filter((p) => p.isDropship && p.state !== 'cancel');
  const po = pos[0];
  const trs = (o.transfers || []).filter((t) => t.dropship && t.state !== 'cancel');
  const tr = trs.find((t) => t.state !== 'done') || trs[trs.length - 1];
  const invs = (o.invoices || []).filter((i) => i.moveType === 'out_invoice' && i.state !== 'cancel');
  const inv = invs[invs.length - 1];
  const sent = !!po && ['sent', 'purchase', 'done'].includes(po.state);
  const confirmed = !!po && ['purchase', 'done'].includes(po.state);
  const received = trs.length > 0 && trs.every((t) => t.state === 'done' && t.mtppReceiptState === 'received');
  const pendingProof = trs.some((t) => t.state === 'done' && t.mtppReceiptState === 'pending_proof');
  const newCust = !!o.partner?.mtppIsNewCustomer;
  const done = [
    newCust ? !!o.payment?.paidFull : !!o.payment?.dpMet,
    sent,
    confirmed || !!po?.dpPaid,
    confirmed,
    received,
    invs.some((i) => i.state === 'posted') && o.invoiceStatus !== 'to_invoice',
  ];
  const cur = done.findIndex((x) => !x);
  const st = (i: number): FlowStep['status'] => (done[i] ? 'finish' : i === cur ? 'process' : 'wait');
  const poDoc = po ? { label: po.name, to: `/pengadaan/${po.id}` } : undefined;
  return [
    {
      key: 'dp',
      title: newCust
        ? 'Pelanggan baru melunasi sales order'
        : `Uang muka pelanggan minimal ${o.payment?.dpPercent ?? 30}%`,
      role: 'Finance',
      status: st(0),
      note: newCust
        ? 'Pelanggan baru: PO dropship dan surat jalannya baru diproses setelah lunas.'
        : 'PO dropship baru dikirim ke principal setelah uang muka pelanggan masuk.',
    },
    {
      key: 'send',
      title: 'Kirim PO dropship ke principal',
      role: 'Finance',
      status: st(1),
      note: po ? undefined : 'Buat PO Principal dari sales order ini.',
      doc: poDoc,
    },
    {
      key: 'podp',
      title: 'Bayar uang muka ke principal',
      role: 'Finance',
      status: st(2),
      doc: poDoc,
    },
    {
      key: 'confirm',
      title: 'Konfirmasi PO (surat jalan dropship dibuat)',
      role: 'Finance',
      status: st(3),
      doc: poDoc,
    },
    {
      key: 'receive',
      title: 'Principal kirim, konfirmasi diterima pelanggan',
      role: 'Operasional',
      status: st(4),
      note: pendingProof ? 'Diterima, bukti terima menyusul.' : 'Catat No. SJ principal dan bukti terima.',
      doc: tr
        ? {
            label: tr.mtppSupplierRef ? `${tr.name} (SJ principal ${tr.mtppSupplierRef})` : tr.name,
            to: `/stok/dok/${tr.id}`,
          }
        : undefined,
    },
    {
      key: 'invoice',
      title: 'Invoice ke pelanggan',
      role: 'Finance',
      status: st(5),
      doc: inv ? { label: inv.name || 'Invoice', to: `/penagihan/${inv.id}` } : undefined,
    },
  ];
}
