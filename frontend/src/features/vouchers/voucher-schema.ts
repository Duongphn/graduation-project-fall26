import { z } from 'zod'

import { enumParam, searchParam } from '../../schemas/list-params'
import { inVietnam } from '../../utils/dayjs'

export const PERIOD_ENDED_MESSAGE =
  'Ngày kết thúc đã qua nên voucher sẽ không dùng được. Hãy chọn ngày kết thúc từ hôm nay trở đi.'

interface VoucherFormSchemaOptions {
  /**
   * Thời điểm kết thúc đang lưu của voucher đang sửa (ISO). Voucher đã hết hạn thì cho giữ ngày kết thúc
   * đã qua để sửa các ô khác (server cũng cho); voucher mới hoặc đang chạy thì không.
   */
  storedValidTo?: string
  now?: () => Date
}

/** Khớp createVoucherSchema và VoucherService ở server: ngày kết thúc không được ở quá khứ (VOUCHER_PERIOD_ENDED) */
export const createVoucherFormSchema = ({
  storedValidTo,
  now = () => new Date(),
}: VoucherFormSchemaOptions = {}) =>
  z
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
        return
      }
      const [from, to] = values.period
      if (from > to) {
        ctx.addIssue({ code: 'custom', path: ['period'], message: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.' })
      } else if (to < inVietnam(now()).format('YYYY-MM-DD')) {
        const alreadyEnded = storedValidTo !== undefined && new Date(storedValidTo).getTime() <= now().getTime()
        // Ngày kết thúc là hôm nay vẫn được: voucher hết hạn lúc 23:59:59 giờ Việt Nam
        if (!alreadyEnded) ctx.addIssue({ code: 'custom', path: ['period'], message: PERIOD_ENDED_MESSAGE })
      }
    })

export const voucherFormSchema = createVoucherFormSchema()

export type VoucherFormValues = z.input<typeof voucherFormSchema>

/** Bộ lọc danh sách voucher của Admin, giữ trên URL (?status=used_up&q=GIAM) */
export const voucherFiltersSchema = z.object({
  status: enumParam(['active', 'used_up', 'disabled'] as const),
  q: searchParam,
})
