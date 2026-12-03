import { z } from 'zod';
import { voucherDiscountTypes, voucherStatuses } from '../constants/voucher.js';
import { MAX_PAGE_LIMIT, searchQuerySchema } from './common.validation.js';

/** Mã do người dùng nhập: bỏ khoảng trắng và so sánh không phân biệt hoa thường */
export const voucherCodeInputSchema = z
  .string({ error: 'Mã voucher phải là chuỗi ký tự.' })
  .trim()
  .min(1, 'Mã voucher không được để trống.')
  .max(20, 'Mã voucher không được vượt quá 20 ký tự.')
  .transform((v) => v.toUpperCase());

/** Mã khi Admin tạo voucher: chặt hơn mã nhập lúc thanh toán */
const newVoucherCodeSchema = z
  .string()
  .trim()
  .min(4, 'Mã voucher phải có ít nhất 4 ký tự.')
  .max(20, 'Mã voucher không được vượt quá 20 ký tự.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Mã voucher chỉ gồm chữ cái, chữ số, gạch ngang (-) hoặc gạch dưới (_).')
  .transform((v) => v.toUpperCase());

const voucherFields = {
  discountType: z.enum(voucherDiscountTypes),
  discountValue: z.number().positive('Giá trị giảm phải lớn hơn 0.'),
  minOrderValue: z.number().int().nonnegative('Giá trị đơn tối thiểu không được âm.'),
  maxDiscount: z.number().int().positive('Mức giảm tối đa phải lớn hơn 0.'),
  quantity: z.number().int().positive('Số lượt phát hành phải là số nguyên lớn hơn 0.'),
  validFrom: z.coerce.date(),
  validTo: z.coerce.date(),
};

const percentInRange = (data: { discountType?: string | undefined; discountValue?: number | undefined }) =>
  data.discountType !== 'percentage' ||
  data.discountValue === undefined ||
  (data.discountValue >= 1 && data.discountValue <= 100);

const periodInOrder = (data: { validFrom?: Date | undefined; validTo?: Date | undefined }) =>
  !data.validFrom || !data.validTo || data.validTo > data.validFrom;

const percentIssue = {
  message: 'Mức giảm theo phần trăm phải từ 1% đến 100%.',
  path: ['discountValue'],
};
const periodIssue = {
  message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu.',
  path: ['validTo'],
};

export const createVoucherSchema = z
  .object({
    code: newVoucherCodeSchema,
    discountType: voucherFields.discountType,
    discountValue: voucherFields.discountValue,
    minOrderValue: voucherFields.minOrderValue.optional(),
    maxDiscount: voucherFields.maxDiscount.optional(),
    quantity: voucherFields.quantity,
    validFrom: voucherFields.validFrom,
    validTo: voucherFields.validTo,
  })
  .refine(percentInRange, percentIssue)
  .refine(periodInOrder, periodIssue);

/** Không cho đổi mã sau khi tạo: người thuê có thể đã nhận mã cũ */
export const updateVoucherSchema = z
  .object({
    discountType: voucherFields.discountType.optional(),
    discountValue: voucherFields.discountValue.optional(),
    minOrderValue: voucherFields.minOrderValue.optional(),
    maxDiscount: voucherFields.maxDiscount.nullable().optional(),
    quantity: voucherFields.quantity.optional(),
    validFrom: voucherFields.validFrom.optional(),
    validTo: voucherFields.validTo.optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .refine(percentInRange, percentIssue)
  .refine(periodInOrder, periodIssue);

export const voucherCodeBodySchema = z.object({ voucherCode: voucherCodeInputSchema });

/** Body của POST /rentals/:id/pay: voucher là tuỳ chọn */
export const payRentalBodySchema = z.object({ voucherCode: voucherCodeInputSchema.optional() });

/** GET /admin/vouchers: lọc theo trạng thái lưu trữ và tìm theo mã */
export const adminVoucherListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
  status: z.enum(voucherStatuses).optional(),
  q: searchQuerySchema,
});

export type AdminVoucherListQuery = z.infer<typeof adminVoucherListQuerySchema>;
export type CreateVoucherInput = z.infer<typeof createVoucherSchema>;
export type UpdateVoucherInput = z.infer<typeof updateVoucherSchema>;
