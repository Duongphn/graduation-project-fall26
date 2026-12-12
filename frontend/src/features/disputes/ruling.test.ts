import { describe, expect, it } from 'vitest'

import { previewRuling } from './ruling'

const pricing = { rentalFee: 150_000, depositAmount: 200_000, platformFeeRate: 0.1 }

describe('previewRuling (R03 I.2.6.6)', () => {
  it('R03 example 1b: 25% of the deposit goes to the Owner', () => {
    expect(previewRuling(pricing, 0, 'owner', 'RENTER_AT_FAULT', 25)).toEqual({
      frozen: 350_000,
      compensation: 50_000,
      rentRefund: 0,
      owner: 185_000,
      platform: 15_000,
      renter: 150_000,
    })
  })

  it('caps the compensation at the deposit left after the late fee', () => {
    const split = previewRuling(pricing, 100_000, 'owner', 'RENTER_AT_FAULT', 100)
    expect(split).toMatchObject({ compensation: 100_000, owner: 335_000, renter: 0 })
    expect(split.owner + split.platform + split.renter).toBe(split.frozen)
  })

  it('gives no compensation when the Renter is not at fault', () => {
    expect(previewRuling(pricing, 0, 'owner', 'FAIR_WEAR_AND_TEAR', 50)).toMatchObject({
      compensation: 0,
      owner: 135_000,
      renter: 200_000,
    })
  })

  it('trừ voucher giống server: escrow R − V + D, nền tảng chịu phần giảm (BUG-01)', () => {
    // Dữ liệu thật trên prod: DP261207L6J83M, voucher giảm 15.000 ₫, người thuê có lỗi 50%
    const withVoucher = { ...pricing, voucher: { voucherId: 'v1', code: 'ST_T2_10', discountAmount: 15_000 } }
    const split = previewRuling(withVoucher, 0, 'owner', 'RENTER_AT_FAULT', 50)
    expect(split).toEqual({
      frozen: 335_000,
      compensation: 100_000,
      rentRefund: 0,
      owner: 235_000,
      platform: 0,
      renter: 100_000,
    })
    expect(split.owner + split.platform + split.renter).toBe(split.frozen)
  })

  it('chỉ hoàn phần tiền thuê người thuê đã thực trả khi có voucher', () => {
    const withVoucher = { ...pricing, voucher: { voucherId: 'v1', code: 'GIAM', discountAmount: 50_000 } }
    const split = previewRuling(withVoucher, 0, 'renter', 'OWNER_AT_FAULT', 100)
    expect(split).toMatchObject({ frozen: 300_000, rentRefund: 100_000, renter: 300_000, owner: 45_000, platform: -45_000 })
    expect(split.owner + split.platform + split.renter).toBe(split.frozen)
  })
})
