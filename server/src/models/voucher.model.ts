import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import {
  voucherDiscountTypes,
  voucherStatuses,
  type VoucherDiscountType,
  type VoucherStatus,
} from '../constants/voucher.js';

export interface IVoucher {
  _id: Types.ObjectId;
  /** Luôn lưu chữ in hoa để tra cứu không phân biệt hoa thường */
  code: string;
  /** Admin phát hành voucher (UC36); phần giảm do nền tảng chịu */
  createdBy: Types.ObjectId;
  discountType: VoucherDiscountType;
  discountValue: number;
  /** So với tiền thuê trước giảm (không tính cọc) */
  minOrderValue: number;
  /** Trần số tiền giảm cho voucher phần trăm */
  maxDiscount?: number;
  quantity: number;
  usedCount: number;
  validFrom: Date;
  validTo: Date;
  status: VoucherStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type VoucherDoc = HydratedDocument<IVoucher>;

const voucherSchema = new Schema<IVoucher>(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    discountType: { type: String, required: true, enum: voucherDiscountTypes },
    discountValue: { type: Number, required: true, min: 0 },
    minOrderValue: { type: Number, default: 0, min: 0 },
    maxDiscount: { type: Number, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    usedCount: { type: Number, default: 0, min: 0 },
    validFrom: { type: Date, required: true },
    validTo: { type: Date, required: true },
    status: { type: String, required: true, enum: voucherStatuses, default: 'active' },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } },
);

// Tạo các Index đồng bộ tuyệt đối với Atlas
voucherSchema.index({ code: 1 }, { unique: true, name: 'code_unique' });
voucherSchema.index({ status: 1, createdAt: -1 }, { name: 'admin_vouchers' });
voucherSchema.index(
  { validTo: 1 },
  { partialFilterExpression: { validTo: { $exists: true } }, name: 'expiry' },
);

export const Voucher: Model<IVoucher> =
  (mongoose.models.Voucher as Model<IVoucher>) || mongoose.model<IVoucher>('Voucher', voucherSchema);

export default Voucher;
