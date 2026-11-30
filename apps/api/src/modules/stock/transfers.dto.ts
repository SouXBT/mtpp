import { IsDateLike, IsId, IsRows, IsText } from '../../shared/validation';

export class UpdateTransferDto {
  @IsDateLike() scheduledDate?: string;
  @IsText() note?: string;
  @IsId() partnerId?: number;
  @IsId() warehouseId?: number;
  @IsRows() moves?: any[];
  @IsText() driver?: string;
  @IsText() vehicle?: string;
}

// bukti terima: dipakai Konfirmasi Diterima (surat jalan gudang) dan validasi dropship
export class ReceiveTransferDto {
  @IsRows() moves?: any[];
  @IsText() receivedBy?: string;
  @IsDateLike() receivedDate?: string;
  @IsText() proofMode?: string;
  @IsText() proofNote?: string;
  @IsText() supplierRef?: string;
}

export class ValidateTransferDto extends ReceiveTransferDto {}
