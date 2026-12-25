import { z } from 'zod';
import { resaleOrderStatuses } from '../constants/resale-order-status.js';
import { normalizeVietnamPhone } from '../utils/phone.js';
import { paginationQuerySchema } from './common.validation.js';

/** "+84 933 000 003" -> "0933000003", the form the address book stores; other text unchanged. */
const toDomesticPhone = (value: string): string => {
  const normalized = normalizeVietnamPhone(value);
  return normalized ? `0${normalized.slice(3)}` : value;
};

/**
 * Ảnh gửi hàng / nhận hàng là ảnh công khai tải lên với mục đích TOY_PHOTO: server ký public_id
 * "toyflow/toys/<người tải>/<ngẫu nhiên>". Service còn kiểm tra người tải là người gọi và url đúng là ảnh đó.
 */
export const PURCHASE_PHOTO_PATTERN = /^toyflow\/toys\/([a-f0-9]{24})\/[A-Za-z0-9_-]{1,64}$/;

/** https://res.cloudinary.com/<cloud>/image/upload/v123/<public_id>.jpg → [cloud, public_id] */
export const PURCHASE_PHOTO_URL_PATTERN =
  /^https:\/\/res\.cloudinary\.com\/([\w-]+)\/image\/upload\/(?:v\d+\/)?([\w/-]+)\.(?:jpe?g|png|webp)$/i;

const purchasePhotoSchema = z
  .object({
    url: z.string().trim().max(500).url('URL ảnh không hợp lệ.'),
    publicId: z.string({ error: 'Ảnh phải được tải lên qua ToyFlow.' }).trim(),
  })
  .refine(
    (photo) =>
      PURCHASE_PHOTO_PATTERN.test(photo.publicId) &&
      PURCHASE_PHOTO_URL_PATTERN.exec(photo.url)?.[2] === photo.publicId,
    { message: 'Ảnh phải được tải lên qua ToyFlow.' },
  );

/** GET /mine, /sold: phân trang và lọc theo một trạng thái */
export const listPurchaseOrdersQuerySchema = paginationQuerySchema
  .pick({ page: true, limit: true })
  .extend({
    status: z
      .string()
      .trim()
      .toUpperCase()
      .pipe(z.enum(resaleOrderStatuses, { error: 'Trạng thái đơn không hợp lệ.' }))
      .optional(),
  });

export type ListPurchaseOrdersQuery = z.infer<typeof listPurchaseOrdersQuerySchema>;

export const quotePurchasePricingSchema = z.object({
  toyId: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, 'Mã đồ chơi (toyId) không hợp lệ.'),
  deliveryMethod: z.enum(['DELIVERY', 'LOCAL_PICKUP']).default('DELIVERY'),
  province: z.string().trim().optional(),
});

export const createBuyNowSchema = z
  .object({
    toyId: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã đồ chơi (toyId) không hợp lệ.'),
    deliveryMethod: z.enum(['DELIVERY', 'LOCAL_PICKUP']),
    recipientName: z.string().trim().max(50, 'Họ tên người nhận tối đa 50 ký tự.').optional(),
    recipientPhone: z.string().trim().optional(),
    province: z.string().trim().optional(),
    district: z.string().trim().optional(),
    ward: z.string().trim().optional(),
    street: z.string().trim().max(200, 'Địa chỉ tối đa 200 ký tự.').optional(),
    notes: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự.').optional(),
    // Voucher chỉ áp dụng cho đơn thuê (UC09): báo lỗi rõ thay vì lặng lẽ bỏ qua
    voucherCode: z
      .never({ error: 'Voucher chỉ áp dụng cho đơn thuê, không dùng cho đơn mua.' })
      .optional(),
  })
  .superRefine((data, ctx) => {
    // Tự đến lấy: SĐT không bắt buộc, nhưng đã gửi thì phải đúng như đơn giao tận nơi (DEF-ST-54)
    const phoneNeeded = data.deliveryMethod === 'DELIVERY' || Boolean(data.recipientPhone);
    if (phoneNeeded && !normalizeVietnamPhone(data.recipientPhone ?? '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Số điện thoại người nhận không hợp lệ.',
        path: ['recipientPhone'],
      });
    }
    if (data.deliveryMethod === 'DELIVERY') {
      if (!data.recipientName || data.recipientName.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Vui lòng nhập họ tên người nhận hàng.',
          path: ['recipientName'],
        });
      }
      if (!data.province || data.province.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Vui lòng chọn Tỉnh/Thành phố nhận hàng.',
          path: ['province'],
        });
      }
      if (!data.ward || data.ward.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Vui lòng chọn Phường/Xã nhận hàng.',
          path: ['ward'],
        });
      }
      if (!data.street || data.street.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Vui lòng nhập địa chỉ cụ thể (số nhà, tên đường).',
          path: ['street'],
        });
      }
    }
  })
  .transform((data) =>
    data.recipientPhone === undefined
      ? data
      : { ...data, recipientPhone: toDomesticPhone(data.recipientPhone) },
  );

export type QuotePurchasePricingInput = z.infer<typeof quotePurchasePricingSchema>;
export type CreateBuyNowInput = z.infer<typeof createBuyNowSchema>;

export const confirmShippingSchema = z.object({
  carrierName: z.string().trim().min(1, 'Vui lòng cung cấp đơn vị vận chuyển hoặc cách giao hàng.'),
  trackingCode: z.string().trim().optional().default(''),
  photos: z
    .array(purchasePhotoSchema)
    .max(5, 'Tối đa 5 ảnh đóng gói.')
    .optional()
    .default([]),
  note: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự.').optional(),
});

export const confirmDeliveredSchema = z.object({
  photos: z
    .array(purchasePhotoSchema)
    .max(5, 'Tối đa 5 ảnh nhận hàng.')
    .optional()
    .default([]),
  note: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự.').optional(),
});

export const confirmReceivedSchema = z.object({
  note: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự.').optional(),
});

export type ConfirmShippingInput = z.infer<typeof confirmShippingSchema>;
export type ConfirmDeliveredInput = z.infer<typeof confirmDeliveredSchema>;
export type ConfirmReceivedInput = z.infer<typeof confirmReceivedSchema>;

/** Người mua hoặc người bán hủy đơn chưa gửi hàng: lý do bắt buộc, bên còn lại sẽ thấy */
export const cancelPurchaseSchema = z.object({
  reason: z.string().trim().min(5, 'Lý do cần ít nhất 5 ký tự.').max(500, 'Lý do tối đa 500 ký tự.'),
});

export type CancelPurchaseInput = z.infer<typeof cancelPurchaseSchema>;
