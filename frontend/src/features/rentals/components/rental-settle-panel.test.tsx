import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import type { RentalOrderDetail } from '../rental-orders-api'
import { RentalSettlementRecord } from './rental-settle-panel'

// A disputed order after the Admin's ruling (UC19, R03 example 1b).
const resolvedOrder = {
  id: '64b000000000000000000031',
  status: 'COMPLETED',
  pricing: { days: 3, dailyRate: 50_000, rentalFee: 150_000, depositAmount: 200_000, platformFeeRate: 0.1, platformFee: 15_000, totalPayable: 350_000 },
  settlement: {
    result: 'DAMAGED',
    evidencePhotos: [],
    description: 'Gãy càng trước.',
    settledAt: '2026-11-07T10:00:00Z',
    resolution: {
      ruling: 'RENTER_AT_FAULT',
      compensationAmount: 50_000,
      rentRefundAmount: 0,
      ownerAmount: 185_000,
      renterAmount: 150_000,
      platformFee: 15_000,
      adminDecision: 'Ảnh lúc trả cho thấy càng xe bị gãy, ảnh lúc nhận thì còn nguyên vẹn.',
      resolvedAt: '2026-11-10T10:00:00Z',
    },
  },
} as unknown as RentalOrderDetail

describe('RentalSettlementRecord after a dispute ruling', () => {
  it('shows the ruling and what the renter got back instead of "đang khiếu nại"', () => {
    renderWithProviders(<RentalSettlementRecord order={resolvedOrder} isOwner={false} />)
    expect(screen.getByText('Quản trị viên đã giải quyết khiếu nại hư hỏng')).toBeInTheDocument()
    expect(screen.getByText('Người thuê có lỗi')).toBeInTheDocument()
    expect(screen.getByText('Hoàn lại cho bạn')).toBeInTheDocument()
    expect(screen.getByText('150.000 ₫')).toBeInTheDocument()
    expect(screen.getByText('50.000 ₫')).toBeInTheDocument()
    expect(screen.queryByText(/đang khiếu nại/)).not.toBeInTheDocument()
  })
})

// DEF-ST-97: with a voucher the escrow holds what the renter paid, not rent + deposit
it('shows the amount really held when a voucher lowered the payment', () => {
  const order = {
    ...resolvedOrder,
    status: 'DISPUTING',
    pricing: { ...resolvedOrder.pricing, discountAmount: 30_000, totalPayable: 320_000 },
    settlement: { result: 'DAMAGED', evidencePhotos: [], settledAt: '2026-11-07T10:00:00Z' },
  } as unknown as RentalOrderDetail
  renderWithProviders(<RentalSettlementRecord order={order} isOwner />)
  expect(screen.getByText(/được ToyFlow giữ cho đến khi/)).toHaveTextContent('320.000 ₫')
})

// A GOOD settlement as each side receives it: the server leaves platformFee/platformFeeRate out for the renter.
const settledGood = (pricing: Partial<RentalOrderDetail['pricing']>) =>
  ({
    id: '64b000000000000000000032',
    status: 'COMPLETED',
    pricing: { days: 3, dailyRate: 50_000, rentalFee: 150_000, depositAmount: 200_000, totalPayable: 350_000, ...pricing },
    returnInfo: { lateFee: 20_000 },
    settlement: { result: 'GOOD', settledAt: '2026-11-07T10:00:00Z' },
  }) as unknown as RentalOrderDetail

describe('RentalSettlementRecord for a GOOD settlement', () => {
  it('shows the renter only the deposit part, never NaN, when the fee is not sent', () => {
    const { container } = renderWithProviders(<RentalSettlementRecord order={settledGood({})} isOwner={false} />)
    expect(screen.getByText('Đồ chơi còn tốt')).toBeInTheDocument()
    expect(screen.getByText('Tiền cọc')).toBeInTheDocument()
    expect(screen.getByText('Cọc hoàn lại cho bạn')).toBeInTheDocument()
    expect(screen.getByText('180.000 ₫')).toBeInTheDocument()
    expect(screen.queryByText(/Phí nền tảng/)).not.toBeInTheDocument()
    expect(screen.queryByText('Chủ đồ nhận')).not.toBeInTheDocument()
    expect(container.textContent).not.toContain('NaN')
  })

  it('shows the owner the full split with the platform fee', () => {
    renderWithProviders(
      <RentalSettlementRecord order={settledGood({ platformFeeRate: 0.1, platformFee: 15_000 })} isOwner />,
    )
    expect(screen.getByText('Phí nền tảng 10%')).toBeInTheDocument()
    expect(screen.getByText('Bạn nhận')).toBeInTheDocument()
    // 150.000 − 15.000 + 20.000 phí trễ
    expect(screen.getByText('155.000 ₫')).toBeInTheDocument()
    expect(screen.getByText('Hoàn cọc cho người thuê')).toBeInTheDocument()
  })

  it('prints a decimal rate with a comma (DEF-ST-112)', () => {
    renderWithProviders(
      <RentalSettlementRecord order={settledGood({ platformFeeRate: 0.125, platformFee: 18_750 })} isOwner />,
    )
    expect(screen.getByText('Phí nền tảng 12,5%')).toBeInTheDocument()
  })
})
