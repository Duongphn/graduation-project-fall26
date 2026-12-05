import { describe, expect, it } from 'vitest'

import { shipDonationSchema, toHandoverInput, type ShipDonationValues } from './schemas'

const photo = { publicId: 'toyflow/handovers/u1/p1', url: 'https://example.test/p1.png', format: 'png' }
const values = (overrides: Partial<ShipDonationValues>): ShipDonationValues => ({
  method: 'CARRIER',
  carrier: '',
  trackingCode: '',
  photos: [photo],
  note: '',
  ...overrides,
})

// GB-58: the handover body the backend validates (handoverMethod is required there).
describe('toHandoverInput', () => {
  it('sends a carrier handover with the carrier name and the tracking code', () => {
    expect(
      toHandoverInput(values({ carrier: 'Giao Hàng Nhanh (GHN)', trackingCode: 'ghn12345678', note: 'Hàng dễ vỡ' })),
    ).toEqual({
      handoverMethod: 'carrier',
      carrierName: 'Giao Hàng Nhanh (GHN)',
      trackingCode: 'GHN12345678',
      photos: [{ publicId: photo.publicId, format: 'png' }],
      note: 'Hàng dễ vỡ',
    })
  })

  it('sends a drop-off without carrier fields', () => {
    expect(toHandoverInput(values({ method: 'SELF', carrier: 'Viettel Post', trackingCode: 'VT123456' }))).toEqual({
      handoverMethod: 'drop_off',
      photos: [{ publicId: photo.publicId, format: 'png' }],
    })
  })
})

describe('shipDonationSchema', () => {
  it('accepts a carrier handover without the optional carrier name and tracking code', () => {
    expect(shipDonationSchema.safeParse(values({})).success).toBe(true)
  })

  // BUG-03: same rule as the server (R03 GB-58: optional free text; server 1–50 after trim)
  it('takes a typed tracking code of 1 to 50 characters in any form, like the server', () => {
    for (const trackingCode of ['A', 'ab', 'VTP 123.456/HN', 'Mã-GHN_12', 'X'.repeat(50), `  ${'Y'.repeat(50)}  `]) {
      expect(shipDonationSchema.safeParse(values({ trackingCode })).success, trackingCode).toBe(true)
    }
    expect(shipDonationSchema.safeParse(values({ trackingCode: 'X'.repeat(51) })).success).toBe(false)
  })
})
