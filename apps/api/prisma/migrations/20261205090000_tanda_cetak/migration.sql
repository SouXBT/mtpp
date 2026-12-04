-- Tanda cetak: surat jalan gudang baru boleh dikirim (Kirim) dan invoice pelanggan baru boleh diposting setelah dicetak.
ALTER TABLE "stock_transfers" ADD COLUMN "mtpp_printed_date" TIMESTAMP(6);
ALTER TABLE "journal_entries" ADD COLUMN "mtpp_printed_date" TIMESTAMP(6);

-- Dokumen yang sudah dikirim atau diposting sebelum aturan ini dianggap sudah dicetak.
UPDATE "stock_transfers" t
SET "mtpp_printed_date" = COALESCE(t."date_done", t."write_date")
FROM "transfer_types" tt
WHERE tt."id" = t."picking_type_id" AND tt."code" = 'outgoing' AND t."state" = 'done';
UPDATE "journal_entries"
SET "mtpp_printed_date" = "write_date"
WHERE "move_type" = 'out_invoice' AND "state" <> 'draft';
