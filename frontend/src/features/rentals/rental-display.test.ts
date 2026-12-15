import { describe, expect, it } from 'vitest'

import { previewCancel } from './rental-display'
import type { RentalOrder } from './rental-orders-api'

const paid = (extra: Partial<RentalOrder>) =>
  ({
    status: 'PAID',
    pricing: { totalPayable: 350_000, rentalFee: 150_000 },
    ...extra,
  }) as unknown as RentalOrder

describe('previewCancel: người thuê huỷ đơn đã thanh toán', () => {
  const shipDueAt = '2026-11-03T05:00:00.000Z'
  const due = Date.parse(shipDueAt)

  it('đơn mới: quá hạn gửi hàng thì miễn phí huỷ, hoàn đủ', () => {
    expect(previewCancel(paid({ shipDueAt }), 'renter', due)).toMatchObject({
      allowed: true,
      fee: 0,
      refund: 350_000,
      feeWaived: true,
    })
  })

  it('đơn mới: trước hạn gửi hàng thì mất phí theo tỉ lệ trên tiền thuê', () => {
    expect(previewCancel(paid({ shipDueAt }), 'renter', due - 1)).toMatchObject({
      fee: 30_000,
      refund: 320_000,
      feeWaived: false,
    })
  })

  it('đơn cũ có period: tính theo ngày bắt đầu, bỏ qua shipDueAt', () => {
    const order = paid({ period: { startDate: '2026-11-02', endDate: '2026-11-04' } as never })
    const startMs = Date.parse('2026-11-02T00:00:00+07:00')
    expect(previewCancel(order, 'renter', startMs - 1)).toMatchObject({ fee: 30_000, feeWaived: false })
    expect(previewCancel(order, 'renter', startMs)).toMatchObject({ fee: 0, feeWaived: true })
  })
})
