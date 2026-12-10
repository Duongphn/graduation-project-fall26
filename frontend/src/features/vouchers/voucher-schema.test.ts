import { describe, expect, it } from 'vitest'
import { createVoucherFormSchema, PERIOD_ENDED_MESSAGE, type VoucherFormValues } from './voucher-schema'

// 06/12/2026 10:00 giờ Việt Nam
const NOW = () => new Date('2026-12-06T03:00:00.000Z')

const values = (period: [string, string] | null): VoucherFormValues => ({
  code: 'HETHAN10',
  discountType: 'percentage',
  discountValue: 10,
  maxDiscount: null,
  minOrderValue: null,
  quantity: 5,
  period,
})

const periodErrors = (schema: ReturnType<typeof createVoucherFormSchema>, period: [string, string] | null) => {
  const result = schema.safeParse(values(period))
  return result.success ? [] : result.error.issues.filter((i) => i.path[0] === 'period').map((i) => i.message)
}

describe('Thời gian hiệu lực của voucher trong form Admin', () => {
  const create = createVoucherFormSchema({ now: NOW })

  it('tạo voucher đã hết hạn (như HETHAN10: 26/11 – 05/12/2026) bị chặn', () => {
    expect(periodErrors(create, ['2026-11-26', '2026-12-05'])).toEqual([PERIOD_ENDED_MESSAGE])
  })

  it.each([
    ['kết thúc hôm nay', ['2026-12-01', '2026-12-06']],
    ['bắt đầu trong quá khứ, kết thúc sau', ['2026-11-01', '2026-12-31']],
    ['cả hai trong tương lai', ['2026-12-07', '2027-01-07']],
    ['một ngày, hôm nay', ['2026-12-06', '2026-12-06']],
  ] as const)('cho phép: %s', (_label, period) => {
    expect(periodErrors(create, [...period])).toEqual([])
  })

  it('ngày bắt đầu sau ngày kết thúc bị chặn', () => {
    expect(periodErrors(create, ['2027-01-10', '2027-01-05'])).toEqual([
      'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
    ])
  })

  it('chưa chọn thời gian hiệu lực', () => {
    expect(periodErrors(create, null)).toEqual(['Chọn thời gian hiệu lực.'])
  })

  it('kết thúc hôm qua theo giờ Việt Nam (đã sang ngày mới dù giờ UTC vẫn là hôm qua) bị chặn', () => {
    // 06/12/2026 00:30 giờ Việt Nam = 05/12/2026 17:30 UTC
    const early = createVoucherFormSchema({ now: () => new Date('2026-12-05T17:30:00.000Z') })
    expect(periodErrors(early, ['2026-12-01', '2026-12-05'])).toEqual([PERIOD_ENDED_MESSAGE])
  })

  it('sửa voucher đang chạy: không lùi ngày kết thúc về quá khứ', () => {
    const edit = createVoucherFormSchema({ now: NOW, storedValidTo: '2026-12-31T16:59:59.999Z' })
    expect(periodErrors(edit, ['2026-11-01', '2026-12-01'])).toEqual([PERIOD_ENDED_MESSAGE])
  })

  it('sửa voucher đã hết hạn: giữ ngày kết thúc cũ để sửa ô khác được', () => {
    const edit = createVoucherFormSchema({ now: NOW, storedValidTo: '2026-12-05T16:59:59.999Z' })
    expect(periodErrors(edit, ['2026-11-26', '2026-12-05'])).toEqual([])
  })
})
