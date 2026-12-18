import { round2 } from '../../shared/util';

export interface LedgerLine {
  moveId: number;
  debit: any;
  credit: any;
  label?: string | null;
  [k: string]: any;
}
export interface Termin {
  sequence: number;
  dateDue: string;
  amount: any;
}

const tglPendek = (d: string) => {
  const [y, m, dd] = d.split('-');
  const bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][Number(m) - 1];
  return `${Number(dd)} ${bln} ${y}`;
};

// Buku besar piutang: baris debit invoice yang punya jadwal cicilan disetujui dipecah per termin
// (seperti Odoo yang membuat satu baris piutang per jatuh tempo). Jumlah debit tetap sama; bagian
// tagihan yang sudah terbayar sebelum jadwal dibuat tampil sebagai baris tersendiri.
export function splitInstallments<T extends LedgerLine>(lines: T[], plans: Map<number, Termin[]>): T[] {
  return lines.flatMap((l) => {
    const plan = plans.get(l.moveId);
    const debit = Number(l.debit);
    if (!plan?.length || !(debit > 0) || Number(l.credit)) return [l];
    const sum = round2(plan.reduce((a, t) => a + Number(t.amount), 0));
    // jadwal lebih besar dari baris ini (mis. baris piutang bukan dari invoice): biarkan utuh
    if (sum > debit + 0.005) return [l];
    const out: T[] = [];
    const before = round2(debit - sum);
    if (before > 0.005)
      out.push({ ...l, debit: before, label: `${l.label || ''} · di luar jadwal cicilan`.replace(/^ · /, '') });
    const n = plan.length;
    for (const t of plan)
      out.push({
        ...l,
        debit: round2(Number(t.amount)),
        dateDue: t.dateDue,
        termin: t.sequence,
        label: `${l.label ? l.label + ' · ' : ''}Cicilan ${t.sequence}/${n}, jatuh tempo ${tglPendek(t.dateDue)}`,
      });
    return out;
  });
}
