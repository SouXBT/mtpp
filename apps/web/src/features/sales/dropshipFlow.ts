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
  const poDoc = po ? { label: po.name, to: `/pengadaan/${po.id}` } : undefined;
  // pelanggan baru: uang muka 30% cukup untuk mengirim PO dan membayar uang muka ke principal, tetapi PO baru
  // dikonfirmasi (surat jalan dropship terbit, principal mengirim barang) setelah sales order lunas
  const steps: (Omit<FlowStep, 'status'> & { done: boolean })[] = [
    {
      key: 'dp',
      title: `Uang muka pelanggan minimal ${o.payment?.dpPercent ?? 30}%`,
      role: 'Finance',
      note: 'PO dropship baru dikirim ke principal setelah uang muka pelanggan masuk.',
      done: !!o.payment?.dpMet || confirmed,
    },
    {
      key: 'send',
      title: 'Kirim PO dropship ke principal',
      role: 'Finance',
      note: po ? undefined : 'Buat PO Principal dari sales order ini.',
      doc: poDoc,
      done: sent,
    },
    {
      key: 'podp',
      title: 'Bayar uang muka ke principal',
      role: 'Finance',
      doc: poDoc,
      done: confirmed || !!po?.dpPaid,
    },
    ...(newCust
      ? [
          {
            key: 'lunas',
            title: 'Pelanggan baru melunasi sales order',
            role: 'Finance',
            note: 'Surat jalan dropship terbit dan principal mengirim barang setelah lunas.',
            done: !!o.payment?.paidFull || confirmed,
          },
        ]
      : []),
    {
      key: 'confirm',
      title: 'Konfirmasi PO (surat jalan dropship terbit)',
      role: 'Finance',
      doc: poDoc,
      done: confirmed,
    },
    {
      key: 'receive',
      title: 'Principal kirim, konfirmasi diterima pelanggan',
      role: 'Operasional',
      note: pendingProof ? 'Diterima, bukti terima menyusul.' : 'Catat No. SJ principal dan bukti terima.',
      doc: tr
        ? {
            label: tr.mtppSupplierRef ? `${tr.name} (SJ principal ${tr.mtppSupplierRef})` : tr.name,
            to: `/stok/dok/${tr.id}`,
          }
        : undefined,
      done: received,
    },
    {
      key: 'invoice',
      title: 'Invoice ke pelanggan',
      role: 'Finance',
      doc: inv ? { label: inv.name || 'Invoice', to: `/penagihan/${inv.id}` } : undefined,
      done: invs.some((i) => i.state === 'posted') && o.invoiceStatus !== 'to_invoice',
    },
  ];
  const cur = steps.findIndex((x) => !x.done);
  return steps.map(({ done, ...x }, i) => ({ ...x, status: done ? 'finish' : i === cur ? 'process' : 'wait' }));
}
