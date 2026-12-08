interface Order {
  state: string;
  shortage?: { shortage: number }[];
  partner?: { mtppIsNewCustomer?: boolean };
  payment?: { paidFull?: boolean; amount?: number; dpMet?: boolean; dpPercent?: number; dpNeeded?: number };
  mtppSettleDate?: string | null;
  readyItems?: number;
  canDeliver?: boolean;
  invoiceStatus?: string;
  invoices?: { id?: number; moveType: string; state: string; paymentState?: string }[];
  transfers?: { id?: number; code?: string; state: string; dropship?: boolean; mtppReceiptState?: string | null }[];
  purchaseOrders?: {
    id?: number;
    name?: string;
    state: string;
    isDropship?: boolean;
    qtyOrdered?: number;
    qtyReceived?: number;
  }[];
  lines?: { mtppIsDropship?: boolean }[];
  creditHold?: { blocking?: boolean };
}

const tglPendek = (d: string) =>
  new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

export type StepAction =
  'po' | 'pay' | 'hold' | 'deliver' | 'validate' | 'receive' | 'post' | 'invoice' | 'payinv' | 'waitpo';
export interface Step {
  text: string;
  action: StepAction;
}

// Langkah berikutnya di detail sales order, menurut keadaan yang sama dengan tombol aksinya.
// action menunjuk tombol yang ditampilkan di samping teksnya (bila peran pengguna boleh melakukannya).
export function nextStepItems(o: Order): Step[] {
  const out: Step[] = [];
  const add = (text: string, action: StepAction) => out.push({ text, action });
  const outs = (o.transfers || []).filter((t) => t.code === 'outgoing');
  const hasDrop = (o.lines || []).some((l) => l.mtppIsDropship);
  if (o.state === 'sale') {
    if ((o.shortage || []).some((x) => x.shortage > 0)) add('Berikutnya: Finance membuat PO Principal.', 'po');
    const waiting = (o.purchaseOrders || []).filter((p) => ['draft', 'sent', 'purchase'].includes(p.state));
    // menunggu barang = masih ada qty PO yang belum diterima; PO tetap berstatus Pesanan sampai ditagih,
    // jadi status PO saja tidak cukup (barang yang sudah diterima semua tidak lagi ditunggu)
    const notReceived = (p: { qtyOrdered?: number; qtyReceived?: number }) =>
      p.qtyOrdered === undefined || Number(p.qtyReceived || 0) < Number(p.qtyOrdered) - 0.005;
    const waitStock = waiting.filter((p) => !p.isDropship && notReceived(p));
    if (waitStock.length)
      add(
        `Menunggu barang dari principal (${waitStock.map((p) => p.name).join(', ')}); surat jalan untuk sisanya dibuat setelah barang diterima.`,
        'waitpo',
      );
    // dropship: principal mengirim langsung ke pelanggan, PO dikirim setelah uang muka pelanggan minimal masuk;
    // pelanggan baru: PO dikonfirmasi (surat jalan dropship terbit) setelah lunas (aturan yang sama di server)
    const dropOpen = waiting.filter((p) => p.isDropship && ['draft', 'sent'].includes(p.state));
    if (dropOpen.length && o.payment?.dpMet !== false)
      add(
        `Berikutnya: Finance mengirim PO dropship (${dropOpen.map((p) => p.name).join(', ')}) ke principal, membayar uang muka ke principal, lalu mengonfirmasinya${o.partner?.mtppIsNewCustomer && !o.payment?.paidFull ? ' setelah pelanggan baru lunas' : ''}.`,
        'waitpo',
      );
    if (o.partner?.mtppIsNewCustomer && !o.payment?.paidFull)
      add(
        (Number(o.payment?.amount || 0) > 0 && o.mtppSettleDate
          ? `Berikutnya: Finance menagih pelunasan sisa paling lambat ${tglPendek(o.mtppSettleDate)}, lalu mencatatnya dengan bukti transfer.`
          : 'Berikutnya: Finance mencatat pembayaran pelanggan (uang muka atau langsung lunas) beserta bukti transfer.') +
          (hasDrop ? ' Pelanggan baru: surat jalan dropship terbit setelah lunas.' : ''),
        'pay',
      );
    else if (!o.partner?.mtppIsNewCustomer && o.payment?.dpMet === false)
      add(
        `Berikutnya: Finance menagih uang muka minimal ${o.payment.dpPercent ?? 30}% lalu mencatatnya dengan bukti transfer; ${hasDrop ? 'PO dropship ke principal dan ' : ''}surat jalan setelah uang muka masuk.`,
        'pay',
      );
    else if (o.creditHold?.blocking)
      add('Berikutnya: Finance menagih tagihan yang lewat masa tenggang, atau Pimpinan memberi izin kirim.', 'hold');
    else if (o.canDeliver && (o.readyItems || 0) > 0) add('Berikutnya: Operasional membuat surat jalan.', 'deliver');
    if (outs.some((t) => !t.dropship && ['draft', 'waiting', 'assigned'].includes(t.state)))
      add('Berikutnya: Operasional mengirim barang dengan surat jalan (Kirim).', 'validate');
    if (outs.some((t) => t.dropship && ['draft', 'waiting', 'assigned'].includes(t.state))) {
      // pelanggan baru: Konfirmasi Diterima dropship ditolak sampai lunas (aturan yang sama di server)
      if (o.partner?.mtppIsNewCustomer && !o.payment?.paidFull)
        add(
          'Principal mengirim barang langsung ke pelanggan. Konfirmasi Diterima baru dapat dilakukan setelah pelanggan baru melunasi sales order.',
          'pay',
        );
      else
        add(
          'Principal mengirim barang langsung ke pelanggan. Berikutnya: setelah sampai, Operasional mengonfirmasi diterima dengan No. SJ principal dan bukti terima.',
          'receive',
        );
    }
  }
  if (['sale', 'done'].includes(o.state)) {
    if (outs.some((t) => t.state === 'done' && t.mtppReceiptState === 'shipped'))
      add(
        'Berikutnya: Operasional mengonfirmasi barang diterima pelanggan (nama penerima dan bukti terima).',
        'receive',
      );
    if (outs.some((t) => t.state === 'done' && t.mtppReceiptState === 'pending_proof'))
      add('Berikutnya: Operasional melengkapi bukti terima surat jalan yang masih menyusul.', 'receive');
  }
  if (['sale', 'done'].includes(o.state)) {
    const inv = (o.invoices || []).filter((i) => i.moveType === 'out_invoice');
    if (inv.some((i) => i.state === 'draft')) add('Berikutnya: Finance memposting invoice.', 'post');
    else if (o.invoiceStatus === 'to_invoice') add('Berikutnya: Finance membuat invoice.', 'invoice');
    if (inv.some((i) => i.state === 'posted' && ['not_paid', 'partial'].includes(i.paymentState || '')))
      add('Berikutnya: Finance mencatat pembayaran invoice.', 'payinv');
  }
  return out;
}

export function nextSteps(o: Order): string[] {
  return nextStepItems(o).map((x) => x.text);
}
