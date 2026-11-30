-- Pengiriman dan bukti terima surat jalan: sopir dan kendaraan, status terima (dalam pengiriman, diterima dengan
-- bukti menyusul, diterima), nama penerima, tanggal diterima, cara bukti, catatan, dan No. SJ principal (dropship).
ALTER TABLE "stock_transfers"
  ADD COLUMN "mtpp_driver" VARCHAR(80),
  ADD COLUMN "mtpp_vehicle" VARCHAR(40),
  ADD COLUMN "mtpp_receipt_state" VARCHAR(20),
  ADD COLUMN "mtpp_received_by" VARCHAR(80),
  ADD COLUMN "mtpp_received_date" DATE,
  ADD COLUMN "mtpp_proof_mode" VARCHAR(20),
  ADD COLUMN "mtpp_proof_note" TEXT,
  ADD COLUMN "mtpp_supplier_ref" VARCHAR(60);

-- Surat jalan yang sudah selesai sebelum fitur ini dianggap sudah diterima pelanggan.
UPDATE "stock_transfers" t
SET "mtpp_receipt_state" = 'received'
FROM "transfer_types" tt
WHERE tt."id" = t."picking_type_id" AND tt."code" = 'outgoing' AND t."state" = 'done';
