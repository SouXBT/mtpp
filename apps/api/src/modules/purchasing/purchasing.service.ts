import { nowDate } from '../../shared/clock';
import { Inject, Injectable } from '@nestjs/common';
import { DB, Db } from '../../db/db.module';
import { AuthUser, checkPerm, dataRule } from '../../shared/auth';
import { NumberingService } from '../../shared/numbering.service';
import { SettingsService } from '../../shared/settings.service';
import { ChatterService } from '../../shared/chatter.service';
import { PdfService } from '../../shared/pdf.service';
import { purchaseAdvances, refreshPurchase, salePayments } from '../../shared/status';
import { dropshipCustomerNeed } from '../../shared/collection';
import { lockKey, lockRow } from '../../shared/lock';
import {
  addDays,
  fail,
  must,
  idr,
  num,
  round2,
  rupiah,
  terbilang,
  terbilangEn,
  tglIndo,
  today,
} from '../../shared/util';
import { PricingService } from '../master/pricing.service';
import { TransfersService } from '../stock/transfers.service';
import { StockService } from '../stock/stock.service';
import { SalesService } from '../sales/sales.service';
import { EmailService } from '../email/email.service';

export const PO_STATE: Record<string, string> = {
  draft: 'Permintaan',
  sent: 'Terkirim',
  purchase: 'Pesanan',
  done: 'Selesai',
  cancel: 'Batal',
};

const MODEL = 'purchase_orders';

// Pesanan kepada principal (F.b), pemantauan pesanan (E.a), status bayar (F.c, Algoritma 3.3)
@Injectable()
export class PurchasingService {
  constructor(
    @Inject(DB) private db: Db,
    private numbering: NumberingService,
    private settings: SettingsService,
    private chatter: ChatterService,
    private pdf: PdfService,
    private pricing: PricingService,
    private transfers: TransfersService,
    private sales: SalesService,
    private email: EmailService,
    private stock: StockService,
  ) {}

  async list(q: any, u?: AuthUser) {
    const w: any[] = [];
    const rule = u && dataRule(u, 'purchase_orders');
    if (rule) w.push(rule);
    if (q.state) w.push({ state: { in: String(q.state).split(',') } });
    if (q.partnerId) w.push({ partnerId: +q.partnerId });
    if (q.saleId) w.push({ saleId: +q.saleId });
    if (q.paymentState) w.push({ mtppPaymentState: q.paymentState });
    if (q.q)
      w.push({
        OR: [
          { name: { contains: `${q.q}`, mode: 'insensitive' } },
          { partner: { name: { contains: `${q.q}`, mode: 'insensitive' } } },
          // nomor SO dan pelanggan yang membutuhkan barangnya
          { sale: { name: { contains: `${q.q}`, mode: 'insensitive' } } },
          { sale: { partner: { name: { contains: `${q.q}`, mode: 'insensitive' } } } },
        ],
      });
    const rows: any[] = (
      await this.db.purchaseOrders.findMany({
        where: w.length ? { AND: w } : undefined,
        include: {
          partner: { select: { name: true } },
          sale: { select: { name: true, partner: { select: { name: true } } } },
          lines: { select: { productQty: true, qtyReceived: true } },
        },
        orderBy: { id: 'desc' },
      })
    ).map(({ partner, sale, lines, ...o }) => ({
      // barang masih ditunggu: ada qty yang belum diterima (PO tetap berstatus Pesanan sampai ditagih)
      o: { ...o, waitingGoods: lines.some((l) => Number(l.qtyReceived) < Number(l.productQty) - 0.005) },
      partner: partner.name,
      sale: sale?.name ?? null,
      customer: sale?.partner?.name ?? null,
    }));
    return rows.map((r) => ({
      ...r.o,
      partner: r.partner,
      sale: r.sale,
      customer: r.customer,
      stateLabel: PO_STATE[r.o.state],
    }));
  }

  async get(id: number) {
    const o = must(
      await this.db.purchaseOrders.findFirst({
        where: { id: id },
        include: { partner: true, warehouse: true, sale: { include: { partner: { select: { name: true } } } } },
      }),
      'Pesanan',
    );
    const lines: any[] = (
      await this.db.purchaseOrderLines.findMany({
        where: { orderId: id },
        include: { product: { include: { template: { include: { uom: { select: { name: true } } } } } } },
        orderBy: { id: 'asc' },
      })
    ).map(({ product, ...l }) => ({ l, code: product.defaultCode, uom: product.template.uom.name }));
    const transfers = await this.db.stockTransfers.findMany({
      select: { id: true, name: true, state: true, scheduledDate: true, dateDone: true },
      where: { purchaseId: id },
      orderBy: { id: 'asc' },
    });
    const bills = await this.db.journalEntries.findMany({
      where: { AND: [{ purchaseId: id }, { moveType: { in: ['in_invoice', 'in_refund'] } }] },
      orderBy: { id: 'asc' },
    });
    const dest = o.destAddressId ? await this.db.partners.findFirst({ where: { id: o.destAddressId } }) : null;
    // stok bebas di gudang PO dan sisa kebutuhan baris SO yang dipesan: ditampilkan di samping qty pesan
    const stock = o.warehouseId && !o.isDropship ? await this.stock.overview({ warehouseId: o.warehouseId }) : [];
    const soLines = await this.db.salesOrderLines.findMany({
      where: { id: { in: lines.map((r) => r.l.mtppSaleLineId).filter(Boolean) } },
      select: { id: true, productUomQty: true, qtyDelivered: true },
    });
    const info = (l: any) => {
      const st = stock.find((x: any) => x.productId === l.productId);
      const so = soLines.find((x) => x.id === l.mtppSaleLineId);
      return {
        stockFree: o.isDropship ? null : round2(Number(st?.free ?? 0)),
        soNeed: so ? round2(Math.max(0, Number(so.productUomQty) - Number(so.qtyDelivered))) : null,
      };
    };
    return {
      ...o,
      dp: await this.dpInfo(o),
      customerPayBlock: ['draft', 'sent'].includes(o.state) ? await this.customerPayBlock(o) : null,
      customerConfirmBlock: ['draft', 'sent'].includes(o.state)
        ? await this.customerPayBlock(o, this.db, 'confirm')
        : null,
      stateLabel: PO_STATE[o.state],
      destAddress: dest,
      lines: lines.map((r) => ({ ...r.l, code: r.code, uom: r.uom, ...info(r.l) })),
      transfers,
      bills,
      emailStatus: await this.email.lastStatus(MODEL, id),
    };
  }

  private async totals(lines: any[]) {
    const untaxed = round2(lines.reduce((a, l) => a + Number(l.priceSubtotal), 0));
    const t = await this.settings.tax(untaxed);
    return { amountUntaxed: untaxed, amountTax: t.tax, amountTotal: round2(untaxed + t.tax) };
  }

  // Buat Pesanan Principal dari SO: satu PO per principal untuk kekurangan stok (rencana bagian 4)
  async fromSale(u: AuthUser, saleId: number) {
    const created: any[] = [];
    await this.db.$transaction(async (tx) => {
      // dikunci dulu: permintaan bersamaan menunggu, lalu menghitung kekurangan dari keadaan terbaru (tanpa PO ganda)
      await lockRow(tx, 'sales_orders', saleId);
      const so = must(await tx.salesOrders.findFirst({ where: { id: saleId } }), 'Sales order');
      if (so.state !== 'sale') fail('PO Principal dibuat setelah sales order dikonfirmasi');
      const short = (await this.sales.shortage(saleId)).filter((x) => x.shortage > 0);
      if (!short.length) fail('Stok mencukupi; tidak ada barang yang perlu dipesan');
      const groups = new Map<string, any[]>();
      for (const x of short) {
        const pr = await this.pricing.product(x.productId);
        if (!pr.t.mainSupplierId) fail(`Produk ${x.name} belum memiliki principal pemasok`);
        const key = `${pr.t.mainSupplierId}-${x.dropship ? 1 : 0}`;
        groups.set(key, [...(groups.get(key) || []), { ...x, supplierId: pr.t.mainSupplierId }]);
      }
      const poTerms = await this.settings.get('po_terms');
      for (const items of groups.values()) {
        const sup = items[0].supplierId,
          drop = !!items[0].dropship;
        const wh = await this.pricing.warehouseOf(sup);
        const lines = [];
        for (const x of items) {
          const c = await this.pricing.cost(x.productId, x.shortage, today(), sup);
          if (c.missing) fail(`Harga principal untuk ${x.name} belum ada atau sudah tidak berlaku`);
          lines.push({
            productId: x.productId,
            name: x.name,
            productQty: x.shortage,
            priceUnit: c.cost,
            priceSubtotal: round2(c.cost * x.shortage),
            mtppSaleLineId: x.lineId,
            datePlanned: so.commitmentDate || addDays(today(), 14),
          });
        }
        const tot = await this.totals(lines);
        const name = await this.numbering.next(tx, 'PO', today());
        const po = await tx.purchaseOrders.create({
          data: {
            name,
            partnerId: sup,
            warehouseId: wh?.id,
            saleId,
            isDropship: drop,
            destAddressId: drop ? so.partnerShippingId || so.partnerId : null,
            dateOrder: today(),
            datePlanned: so.commitmentDate || addDays(today(), 14),
            note: poTerms.note,
            ...tot,
            createUid: u.id,
            writeUid: u.id,
          },
        });
        await tx.purchaseOrderLines.createMany({ data: lines.map((l) => ({ ...l, orderId: po.id })) });
        await this.chatter.log(MODEL, po.id, u.id, `Permintaan dibuat dari ${so.name}`, [], tx);
        await this.chatter.log('sales_orders', saleId, u.id, `PO Principal ${name} dibuat`, [], tx);
        created.push(po);
      }
    });
    return created;
  }

  // Isi ulang stok minimum (seperti reordering rule Odoo): produk yang proyeksi stok bebasnya di bawah batas minimum
  // dipesan sampai 2x minimum, satu PO per principal. Proyeksi = stok bebas (minimal 0) + barang PO isi ulang yang
  // belum datang. Kekurangan karena SO (stok bebas minus) dipesan lewat Perlu PO Principal, dan PO untuk SO tidak
  // dihitung di sini, sehingga keduanya tidak memesan barang yang sama dua kali.
  // Produk yang tidak dapat dipesan diberi keterangan (issue) dan dilewati, tanpa menahan produk lain.
  async replenishPlan() {
    const rows = (await this.stock.overview({})).filter((r: any) => r.minQty != null && Number(r.minQty) > 0);
    const open = await this.db.purchaseOrderLines.findMany({
      where: { mtppSaleLineId: null, order: { state: { in: ['draft', 'sent', 'purchase'] }, isDropship: false } },
      select: { productId: true, productQty: true, qtyReceived: true, order: { select: { warehouseId: true } } },
    });
    const plan: any[] = [];
    for (const r of rows) {
      const incoming = round2(
        open
          .filter((l: any) => l.productId === r.productId && l.order.warehouseId === r.warehouseId)
          .reduce((a: number, l: any) => a + Math.max(Number(l.productQty) - Number(l.qtyReceived), 0), 0),
      );
      const projected = round2(Math.max(Number(r.free), 0) + incoming);
      const min = Number(r.minQty);
      if (projected >= min) continue;
      const pr = await this.pricing.product(r.productId);
      const sup = pr?.t?.mainSupplierId;
      const wh = sup ? await this.pricing.warehouseOf(sup) : null;
      const qty = Math.ceil(2 * min - projected);
      let issue: string | null = null;
      if (pr?.t?.mtppRoute === 'dropship') issue = 'produk dropship tidak disimpan di gudang';
      else if (!sup) issue = 'belum memiliki principal pemasok';
      else if (!wh || wh.id !== r.warehouseId) issue = 'stok minimum di gudang yang bukan gudang principalnya';
      else if ((await this.pricing.cost(r.productId, qty, today(), sup)).missing)
        issue = 'harga principal belum ada atau sudah tidak berlaku';
      plan.push({
        productId: r.productId,
        code: r.code,
        product: r.product,
        warehouseId: r.warehouseId,
        warehouse: r.warehouse,
        free: r.free,
        incoming,
        minQty: min,
        qty,
        supplierId: sup ?? null,
        issue,
      });
    }
    return plan;
  }

  // Status per aturan stok minimum (halaman Stok Minimum, pemberitahuan stok rendah). Satu definisi untuk semua layar:
  // aman (stok bebas >= minimum), dipesan (stok bebas < minimum, tetapi stok bebas + barang PO isi ulang yang belum
  // datang >= minimum), perlu (harus dipesan lewat Isi Ulang), tidak_bisa (ada yang harus diperbaiki dulu).
  async replenishStatus() {
    const rows = (await this.stock.overview({})).filter((r: any) => r.minQty != null && Number(r.minQty) > 0);
    const open = await this.db.purchaseOrderLines.findMany({
      where: { mtppSaleLineId: null, order: { state: { in: ['draft', 'sent', 'purchase'] }, isDropship: false } },
      select: {
        productId: true,
        productQty: true,
        qtyReceived: true,
        order: { select: { id: true, name: true, state: true, warehouseId: true } },
      },
    });
    const plan = await this.replenishPlan();
    return rows.map((r: any) => {
      const mine = open.filter(
        (l: any) =>
          l.productId === r.productId &&
          l.order.warehouseId === r.warehouseId &&
          Number(l.productQty) > Number(l.qtyReceived),
      );
      const incoming = round2(mine.reduce((a: number, l: any) => a + Number(l.productQty) - Number(l.qtyReceived), 0));
      const p = plan.find((x) => x.productId === r.productId && x.warehouseId === r.warehouseId);
      const free = Number(r.free);
      const min = Number(r.minQty);
      const status = free >= min ? 'aman' : !p ? 'dipesan' : p.issue ? 'tidak_bisa' : 'perlu';
      const pos = [...new Map(mine.map((l: any) => [l.order.id, l.order])).values()];
      return {
        productId: r.productId,
        code: r.code,
        product: r.product,
        warehouseId: r.warehouseId,
        warehouse: r.warehouse,
        minQty: min,
        free,
        incoming,
        status,
        issue: p?.issue ?? null,
        orderQty: p && !p.issue ? p.qty : 0,
        pos,
      };
    });
  }

  async replenish(u: AuthUser) {
    const created: any[] = [];
    await this.db.$transaction(async (tx) => {
      // satu proses isi ulang pada satu waktu, supaya klik ganda tidak memesan dua kali
      await lockKey(tx, 'replenish');
      const plan = await this.replenishPlan();
      const ok = plan.filter((x) => !x.issue);
      if (!ok.length)
        fail(
          plan.length
            ? `Tidak ada produk yang dapat dipesan: ${plan.map((x) => `${x.code} (${x.issue})`).join('; ')}`
            : 'Semua stok di atas batas minimum; tidak ada yang perlu dipesan',
        );
      const groups = new Map<number, any[]>();
      for (const x of ok)
        groups.set(x.supplierId, [...(groups.get(x.supplierId) || []), { ...x, name: `[${x.code}] ${x.product}` }]);
      const poTerms = await this.settings.get('po_terms');
      for (const [sup, items] of groups) {
        const wh = await this.pricing.warehouseOf(sup);
        const lines = [];
        for (const x of items) {
          const c = await this.pricing.cost(x.productId, x.qty, today(), sup);
          if (c.missing) fail(`Harga principal untuk ${x.product} belum ada atau sudah tidak berlaku`);
          lines.push({
            productId: x.productId,
            name: x.name,
            productQty: x.qty,
            priceUnit: c.cost,
            priceSubtotal: round2(c.cost * x.qty),
            datePlanned: addDays(today(), 14),
          });
        }
        const tot = await this.totals(lines);
        const name = await this.numbering.next(tx, 'PO', today());
        const po = await tx.purchaseOrders.create({
          data: {
            name,
            partnerId: sup,
            warehouseId: wh?.id,
            isDropship: false,
            dateOrder: today(),
            datePlanned: addDays(today(), 14),
            note: poTerms.note,
            ...tot,
            createUid: u.id,
            writeUid: u.id,
          },
        });
        await tx.purchaseOrderLines.createMany({ data: lines.map((l) => ({ ...l, orderId: po.id })) });
        await this.chatter.log(MODEL, po.id, u.id, 'Permintaan dibuat dari isi ulang stok minimum', [], tx);
        created.push(po);
      }
    });
    return created;
  }

  async update(u: AuthUser, id: number, b: any) {
    const o = must(await this.db.purchaseOrders.findFirst({ where: { id: id } }), 'Pesanan');
    const editable = ['draft', 'sent'].includes(o.state);
    if (!editable && Object.keys(b).some((k) => !['datePlanned', 'note'].includes(k)))
      fail('Pesanan sudah dikonfirmasi; hanya tanggal perkiraan tiba dan catatan yang dapat diubah');
    return this.db.$transaction(async (tx) => {
      const head: any = {};
      for (const k of ['datePlanned', 'note']) if (b[k] !== undefined) head[k] = b[k] || null;
      const changes = this.chatter.diff(o, head, [{ key: 'datePlanned', label: 'Perkiraan tiba' }]);
      if (b.lines && editable) {
        const old = await tx.purchaseOrderLines.findMany({ where: { orderId: id } });
        const lines = b.lines.map((l: any) => ({
          productId: l.productId,
          name: l.name,
          // dibulatkan ke 2 desimal seperti kolomnya, supaya subtotal dihitung dari angka yang tersimpan
          productQty: round2(Number(l.productQty)),
          priceUnit: round2(Number(l.priceUnit)),
          priceSubtotal: round2(round2(Number(l.productQty)) * round2(Number(l.priceUnit))),
          mtppSaleLineId: l.mtppSaleLineId || null,
          datePlanned: head.datePlanned || o.datePlanned,
        }));
        if (lines.some((l: any) => !(l.productQty > 0))) fail('Kuantitas harus paling sedikit 0,01');
        const noPrice = lines.find((l: any) => !(l.priceUnit > 0));
        if (noPrice) fail(`Harga principal untuk ${noPrice.name} belum ada atau sudah tidak berlaku`);
        for (const nl of lines) {
          const ol = old.find((x) => x.productId === nl.productId);
          if (ol && Number(ol.priceUnit) !== nl.priceUnit)
            changes.push({ field: `Harga ${nl.name}`, old: Number(ol.priceUnit), new: nl.priceUnit });
        }
        await tx.purchaseOrderLines.deleteMany({ where: { orderId: id } });
        await tx.purchaseOrderLines.createMany({ data: lines.map((l: any) => ({ ...l, orderId: id })) });
        Object.assign(head, await this.totals(lines));
      }
      const [r] = await tx.purchaseOrders.updateManyAndReturn({
        where: { id: id },
        data: { ...head, writeUid: u.id, writeDate: nowDate() },
      });
      if (changes.length) await this.chatter.log(MODEL, id, u.id, 'Data diubah', changes, tx);
      if (head.datePlanned)
        await tx.stockTransfers.updateMany({
          where: { AND: [{ purchaseId: id }, { state: { in: ['waiting', 'draft'] } }] },
          data: { scheduledDate: head.datePlanned },
        });
      return r;
    });
  }

  // Uang muka kepada principal: persen dari Pengaturan (Syarat PO), wajib terbayar sebelum PO dikonfirmasi
  async dpInfo(o: { id: number; amountTotal: any; mtppDpWaiveNote?: string | null }, tx: any = this.db) {
    const percent = Number((await this.settings.get('po_terms')).dpPercent ?? 30);
    const required = round2((Number(o.amountTotal) * percent) / 100);
    const adv = await purchaseAdvances(tx, o.id);
    return {
      percent,
      required,
      paid: adv.paid,
      available: adv.available,
      due: round2(Math.max(required - adv.paid, 0)),
      waived: !!o.mtppDpWaiveNote,
      waiveNote: o.mtppDpWaiveNote ?? null,
    };
  }

  // PO dropship: principal mengirim langsung ke pelanggan. stage 'dp': PO dikirim dan uang muka ke principal dibayar
  // setelah uang muka pelanggan minimal (Pengaturan > Penagihan, bawaan 30%). stage 'confirm': PO dikonfirmasi (surat
  // jalan dropship terbit, principal mengirim) setelah pelanggan baru lunas; pelanggan lama cukup uang muka minimal.
  async customerPayBlock(
    o: { isDropship?: boolean | null; saleId?: number | null },
    tx: any = this.db,
    stage: 'dp' | 'confirm' = 'dp',
  ) {
    if (!o.isDropship || !o.saleId) return null;
    const so = await tx.salesOrders.findFirst({ where: { id: o.saleId } });
    if (!so) return null;
    const req = await dropshipCustomerNeed(tx, so, stage);
    const paid = (await salePayments(tx, so.id)).amount;
    if (paid >= req.need - 0.5) return null;
    if (req.isNew)
      return `Pelanggan baru: PO dropship baru dapat dikonfirmasi (surat jalan terbit dan principal mengirim barang) setelah ${so.name} lunas. Dibayar ${rupiah(paid)} dari ${rupiah(req.need)}.`;
    const pct = req.pct;
    const need = req.need;
    return `Barang dropship dikirim principal langsung ke pelanggan. Tagih uang muka pelanggan minimal ${pct}% untuk ${so.name} dulu: dibayar ${rupiah(paid)} dari minimal ${rupiah(need)}.`;
  }

  // waive: pengecualian tanpa uang muka, hanya Pimpinan, alasan wajib
  async confirm(u: AuthUser, id: number, b: { waive?: boolean; note?: string } = {}) {
    const o = must(await this.db.purchaseOrders.findFirst({ where: { id: id } }), 'Pesanan');
    if (!['draft', 'sent'].includes(o.state)) fail('Pesanan sudah dikonfirmasi atau batal');
    const cust = await this.customerPayBlock(o, this.db, 'confirm');
    if (cust) fail(cust);
    const dp = await this.dpInfo(o);
    const short = dp.percent > 0 && dp.due > 0.5;
    const note = String(b.note || '').trim();
    if (short && !b.waive)
      fail(
        `Bayar uang muka ${dp.percent}% ke principal (${rupiah(dp.required)}) sebelum PO dikonfirmasi; sudah dibayar ${rupiah(dp.paid)}`,
      );
    if (short && b.waive) {
      if (u.group !== 'PIMPINAN') fail('Hanya Pimpinan yang dapat mengonfirmasi PO tanpa uang muka');
      if (!note) fail('Isi alasan konfirmasi tanpa uang muka');
    } else checkPerm(u, 'pengadaan', 'write');
    const lines = await this.db.purchaseOrderLines.findMany({ where: { orderId: id } });
    await this.db.$transaction(async (tx) => {
      // dikunci dan diperiksa ulang: konfirmasi bersamaan tidak membuat dua penerimaan barang.
      // PO dropship: SO dikunci lebih dulu (urutan SO lalu PO) supaya pembatalan uang muka pelanggan yang bersamaan
      // menunggu dan melihat PO yang sudah dikonfirmasi
      if (o.isDropship && o.saleId) await lockRow(tx, 'sales_orders', o.saleId);
      await lockRow(tx, 'purchase_orders', id);
      const cur = must(await tx.purchaseOrders.findFirst({ where: { id: id } }), 'Pesanan');
      if (!['draft', 'sent'].includes(cur.state)) fail('Pesanan sudah dikonfirmasi atau batal');
      const cust2 = await this.customerPayBlock(cur, tx, 'confirm');
      if (cust2) fail(cust2);
      await tx.purchaseOrders.updateMany({
        where: { id: id },
        data: { state: 'purchase', writeUid: u.id, ...(short ? { mtppDpWaiveNote: note } : {}) },
      });
      if (short)
        await this.chatter.log(
          MODEL,
          id,
          u.id,
          `Dikonfirmasi tanpa uang muka ${dp.percent}% (pengecualian): ${note}`,
          [],
          tx,
        );
      const items = lines.map((l) => ({
        productId: l.productId,
        qty: Number(l.productQty),
        purchaseLineId: l.id,
        saleLineId: l.mtppSaleLineId,
      }));
      const t = o.isDropship
        ? await this.transfers.createDropship(tx, o, items, u.id)
        : await this.transfers.createReceipt(tx, o, items, u.id);
      await this.chatter.log(
        MODEL,
        id,
        u.id,
        `Pesanan dikonfirmasi principal; ${o.isDropship ? 'surat jalan dropship' : 'penerimaan barang'} ${t.name} dibuat`,
        [{ field: 'Status', old: PO_STATE[o.state], new: 'Pesanan' }],
        tx,
      );
      await refreshPurchase(tx, id);
    });
    return this.get(id);
  }

  async cancel(u: AuthUser, id: number) {
    await this.db.$transaction(async (tx) => {
      await lockRow(tx, 'purchase_orders', id);
      const o = must(await tx.purchaseOrders.findFirst({ where: { id: id } }), 'Pesanan');
      if (o.state === 'cancel') fail('Pesanan sudah dibatalkan');
      if (o.state === 'done') fail('Pesanan sudah selesai dan tidak dapat dibatalkan');
      const lines = await tx.purchaseOrderLines.findMany({ where: { orderId: id } });
      if (lines.some((l: any) => Number(l.qtyReceived) > 0))
        fail('Barang sudah diterima sebagian sehingga pesanan tidak dapat dibatalkan');
      // uang muka yang sudah dibayar harus dibatalkan dulu, supaya tidak tertinggal di Uang Muka Pembelian
      const adv = await purchaseAdvances(tx, id);
      if (adv.available > 0.009)
        fail(`Masih ada uang muka ${rupiah(adv.available)} untuk PO ini; batalkan pembayaran uang muka itu dulu`);
      await tx.stockTransfers.updateMany({
        where: { AND: [{ purchaseId: id }, { state: { not: 'done' } }] },
        data: { state: 'cancel' },
      });
      await tx.purchaseOrders.updateMany({ where: { id: id }, data: { state: 'cancel' } });
      await this.chatter.log(
        MODEL,
        id,
        u.id,
        'Pesanan dibatalkan',
        [{ field: 'Status', old: PO_STATE[o.state], new: 'Batal' }],
        tx,
      );
      await refreshPurchase(tx, id);
    });
    return this.get(id);
  }

  // Tutup sisa PO: barang yang belum datang tidak akan dikirim principal, sehingga tidak lagi dihitung sebagai dipesan
  async closeRemaining(u: AuthUser, id: number) {
    const o = must(await this.db.purchaseOrders.findFirst({ where: { id: id } }), 'Pesanan');
    if (o.state !== 'purchase') fail('Hanya pesanan yang sudah dikonfirmasi yang dapat ditutup sisanya');
    const lines = await this.db.purchaseOrderLines.findMany({ where: { orderId: id } });
    if (!lines.some((l) => Number(l.qtyReceived) > 0)) fail('Belum ada barang diterima; gunakan Batalkan');
    if (!lines.some((l) => Number(l.qtyReceived) < Number(l.productQty)))
      fail('Tidak ada sisa barang yang perlu ditutup');
    await this.db.$transaction(async (tx) => {
      await lockRow(tx, 'purchase_orders', id);
      // dibaca ulang setelah dikunci: penerimaan yang baru divalidasi ikut dihitung
      const cur = must(await tx.purchaseOrders.findFirst({ where: { id: id } }), 'Pesanan');
      if (cur.state !== 'purchase') fail('Hanya pesanan yang sudah dikonfirmasi yang dapat ditutup sisanya');
      const lines = await tx.purchaseOrderLines.findMany({ where: { orderId: id } });
      if (!lines.some((l: any) => Number(l.qtyReceived) < Number(l.productQty)))
        fail('Tidak ada sisa barang yang perlu ditutup');
      const next = lines.map((l) => ({
        ...l,
        productQty: Number(l.qtyReceived),
        priceSubtotal: round2(Number(l.qtyReceived) * Number(l.priceUnit)),
      }));
      // uang muka yang sudah dibayar tidak boleh melebihi nilai PO baru: tidak ada jalur pengembalian dari principal
      const newTotal = (await this.totals(next)).amountTotal;
      const adv = await purchaseAdvances(tx, id);
      if (adv.paid > newTotal + 0.009)
        fail(
          `Uang muka ${rupiah(adv.paid)} melebihi nilai PO setelah sisa ditutup (${rupiah(newTotal)}); batalkan pembayaran uang muka dan catat ulang sebesar nilai baru, lalu tutup sisa`,
        );
      await tx.stockTransfers.updateMany({
        where: { AND: [{ purchaseId: id }, { state: { notIn: ['done', 'cancel'] } }] },
        data: { state: 'cancel' },
      });
      for (const l of next)
        await tx.purchaseOrderLines.updateMany({
          where: { id: l.id },
          data: { productQty: l.productQty, priceSubtotal: l.priceSubtotal },
        });
      await tx.purchaseOrders.updateMany({
        where: { id: id },
        data: { ...(await this.totals(next)), writeUid: u.id, writeDate: nowDate() },
      });
      const changes = lines
        .filter((l) => Number(l.qtyReceived) < Number(l.productQty))
        .map((l) => ({ field: `Kuantitas ${l.name}`, old: Number(l.productQty), new: Number(l.qtyReceived) }));
      await this.chatter.log(
        MODEL,
        id,
        u.id,
        'Sisa pesanan ditutup; barang yang belum diterima tidak lagi dipesan',
        changes,
        tx,
      );
      await refreshPurchase(tx, id);
    });
    return this.get(id);
  }

  async pdfBuffer(u: AuthUser, id: number) {
    const o: any = await this.get(id);
    const signer = (
      await this.db.users.findMany({
        where: { id: o.createUid || u.id },
        include: { partner: { select: { name: true } } },
      })
    ).map((x) => ({ name: x.partner.name, sig: x.signatureId }));
    const tax = await this.settings.tax(Number(o.amountUntaxed));
    const dest = o.isDropship ? o.destAddress : null;
    const spec: any = {
      title: 'PESANAN PRINCIPAL',
      titleEn: 'Purchase Order',
      number: o.name,
      notesKey: 'po',
      infoLeft: [
        ['Kepada', 'To', o.partner.name],
        ['Alamat', 'Address', [o.partner.street, o.partner.city].filter(Boolean).join(', ')],
        ['Kirim ke', 'Deliver to', dest ? `${dest.name}, ${dest.street || ''} ${dest.city || ''}` : o.warehouse?.name],
      ],
      infoRight: [
        ['Tanggal', 'Date', tglIndo(o.dateOrder)],
        ['Perkiraan tiba', 'Expected', tglIndo(o.datePlanned)],
        ['Referensi', 'Reference', o.sale?.name || '-'],
      ],
      columns: [
        { h: 'No', en: 'No', w: 18 },
        { h: 'Produk', en: 'Product', w: '*' },
        { h: 'Qty', en: 'Qty', w: 50, align: 'right' },
        { h: 'Harga (Rp)', en: 'Unit price', w: 80, align: 'right' },
        { h: 'Subtotal (Rp)', en: 'Amount', w: 85, align: 'right' },
      ],
      rows: o.lines.map((l: any, i: number) => [
        i + 1,
        l.name,
        `${num(l.productQty)} ${l.uom}`,
        idr(l.priceUnit),
        idr(l.priceSubtotal),
      ]),
      totals: [
        ['Subtotal', rupiah(o.amountUntaxed)],
        [`${tax.label} ${tax.rate}% x DPP ${rupiah(tax.dppNilaiLain)}`, rupiah(o.amountTax)],
        ['Total', rupiah(o.amountTotal)],
      ],
      words: terbilang(Number(o.amountTotal)),
      wordsEn: terbilangEn(Number(o.amountTotal)),
      terms: [['Syarat pesanan / Terms', o.note || '-']],
      signer: {
        name: signer[0]?.name || u.name,
        role: 'Finance – PT Mentari Timur Prima Perkasa',
        signatureId: signer[0]?.sig,
      },
    };
    return {
      buffer: await this.pdf.document(spec),
      name: `${o.name.replace(/\//g, '-')}.pdf`,
      number: o.name,
      partner: o.partner,
    };
  }

  async send(u: AuthUser, id: number, b: { to?: string }) {
    const o = must(
      await this.db.purchaseOrders.findFirst({ where: { id: id }, include: { partner: true } }),
      'Pesanan',
    );
    const to = b.to || o.partner.email;
    if (!to) fail('Email principal belum diisi');
    if (o.state === 'draft') {
      const cust = await this.customerPayBlock(o);
      if (cust) fail(cust);
    }
    const f = await this.pdfBuffer(u, id);
    const r = await this.email.send(
      {
        model: MODEL,
        resId: id,
        documentName: o.name,
        to,
        subject: `Pesanan Principal ${o.name} – PT Mentari Timur Prima Perkasa`,
        html: this.email.html('Pesanan Principal', o.name, o.partner.name),
        pdf: { name: f.name, buffer: f.buffer },
      },
      u.id,
    );
    if (o.state === 'draft' && r.state !== 'gagal') {
      await this.db.purchaseOrders.updateMany({ where: { id: id }, data: { state: 'sent' } });
      await this.chatter.log(MODEL, id, u.id, `Pesanan dikirim ke ${to}`, [
        { field: 'Status', old: 'Permintaan', new: 'Terkirim' },
      ]);
    } else await this.chatter.log(MODEL, id, u.id, `Pesanan dikirim ulang ke ${to}`);
    return r;
  }
}
