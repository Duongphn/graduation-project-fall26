import { z } from 'zod'

import { enumParam, searchParam } from '../../schemas/list-params'

/** Khớp createVoucherSchema ở server (validations/voucher.validation.ts) */
export const voucherFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(4, 'Mã voucher phải có ít nhất 4 ký tự.')
      .max(20, 'Mã voucher không được vượt quá 20 ký tự.')
      .regex(/^[A-Za-z0-9_-]+$/, 'Chỉ gồm chữ cái, chữ số, gạch ngang (-) hoặc gạch dưới (_).'),
    discountType: z.enum(['percentage', 'fixed']),
    discountValue: z.number({ error: 'Nhập mức giảm.' }).positive('Mức giảm phải lớn hơn 0.'),
    maxDiscount: z.number().int().positive('Mức giảm tối đa phải lớn hơn 0.').nullable(),
    minOrderValue: z.number().int().nonnegative('Không được âm.').nullable(),
    quantity: z.number({ error: 'Nhập số lượt phát hành.' }).int('Số lượt phải là số nguyên.').positive('Số lượt phải lớn hơn 0.'),
    /** [bắt đầu, kết thúc] dạng YYYY-MM-DD theo giờ Việt Nam */
    period: z.tuple([z.string(), z.string()], { error: 'Chọn thời gian hiệu lực.' }).nullable(),
  })
  .superRefine((values, ctx) => {
    if (values.discountType === 'percentage' && (values.discountValue < 1 || values.discountValue > 100)) {
      ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Mức giảm theo phần trăm phải từ 1% đến 100%.' })
    }
    if (values.discountType === 'fixed' && !Number.isInteger(values.discountValue)) {
      ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Số tiền giảm phải là số nguyên.' })
    }
    if (!values.period) {
      ctx.addIssue({ code: 'custom', path: ['period'], message: 'Chọn thời gian hiệu lực.' })
    }
  })

export type VoucherFormValues = z.input<typeof voucherFormSchema>

/** Bộ lọc danh sách voucher của Admin, giữ trên URL (?status=used_up&q=GIAM) */
export const voucherFiltersSchema = z.object({
  status: enumParam(['active', 'used_up', 'disabled'] as const),
  q: searchParam,
})
