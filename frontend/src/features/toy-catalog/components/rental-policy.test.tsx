import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { systemSettingsApi } from '../../system-settings/api'
import type { PublicSettings } from '../../system-settings/types'
import { formatHours } from '../rental-policy-format'
import { RentalPolicy } from './rental-policy'

vi.mock('../../system-settings/api', () => ({
  systemSettingsApi: { publicSettings: vi.fn() },
}))

const publicSettings = vi.mocked(systemSettingsApi.publicSettings)

const SETTINGS: PublicSettings = {
  withdrawal: { minAmount: 50_000, maxAmount: 20_000_000 },
  rental: {
    ownerResponseHours: 24,
    paymentHours: 12,
    maxDays: 30,
    shipHours: 48,
    receiptAutoConfirmHours: 48,
    renterComplaintHours: 24,
    settlementHours: 48,
    lateFeeMultiplier: 1.5,
    cancelFeeRate: 0.2,
  },
}

beforeEach(() => {
  publicSettings.mockReset()
})

describe('Chính sách thuê & cọc ở trang chi tiết đồ chơi', () => {
  it('hiện thời hạn và mức phí đang áp dụng, tính theo giá thuê và tiền cọc của món đồ', async () => {
    publicSettings.mockResolvedValue(SETTINGS)
    renderWithProviders(<RentalPolicy dailyRate={30_000} deposit={200_000} />)

    expect(await screen.findByRole('heading', { name: 'Tiền cọc' })).toBeInTheDocument()
    // Hạn phản hồi, thanh toán, thời gian thuê tối đa
    expect(screen.getByText(/tối đa 30 ngày/)).toBeInTheDocument()
    expect(screen.getByText('12 giờ')).toBeInTheDocument()
    // Cọc của chính món đồ
    expect(screen.getByText(/200\.000/)).toBeInTheDocument()
    // Phí trễ mỗi ngày = 30.000 × 1,5
    expect(screen.getByText(/45\.000/)).toBeInTheDocument()
    expect(screen.getByText(/1,5 × giá thuê một ngày/)).toBeInTheDocument()
    // Phí huỷ 20% tiền thuê
    expect(screen.getByText('20% tiền thuê')).toBeInTheDocument()
  })

  it('chính sách huỷ nêu hạn gửi hàng theo shipHours', async () => {
    publicSettings.mockResolvedValue({ ...SETTINGS, rental: { ...SETTINGS.rental, shipHours: 36 } })
    renderWithProviders(<RentalPolicy dailyRate={30_000} deposit={200_000} />)

    const heading = await screen.findByRole('heading', { name: 'Huỷ đơn' })
    const card = heading.closest('li') as HTMLElement
    expect(card.textContent).toContain(`Hạn gửi hàng là ${formatHours(36)} kể từ lúc bạn thanh toán`)
    expect(card.textContent).not.toMatch(/ngày nhận/)
  })

  it('món không có tiền cọc vẫn nói rõ cách hoàn cọc, không hiện số tiền', async () => {
    publicSettings.mockResolvedValue({ ...SETTINGS, rental: { ...SETTINGS.rental, lateFeeMultiplier: 1 } })
    renderWithProviders(<RentalPolicy dailyRate={30_000} deposit={null} />)

    expect(await screen.findByText(/Tiền cọc hoàn lại đầy đủ/)).toBeInTheDocument()
    // Hệ số 1: không cần giải thích công thức
    expect(screen.queryByText(/× giá thuê một ngày/)).not.toBeInTheDocument()
  })

  it('không tải được cấu hình: báo lỗi và cho thử lại', async () => {
    publicSettings.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(SETTINGS)
    renderWithProviders(<RentalPolicy dailyRate={30_000} deposit={200_000} />)

    await userEvent.setup().click(await screen.findByRole('button', { name: /Thử lại/ }))
    expect(await screen.findByRole('heading', { name: 'Huỷ đơn' })).toBeInTheDocument()
  })
})

describe('formatHours', () => {
  it('đổi giờ lẻ dưới 1 giờ (thời hạn rút ngắn trên staging) sang phút', () => {
    expect(formatHours(24)).toBe('24 giờ')
    expect(formatHours(1.5)).toBe('1,5 giờ')
    expect(formatHours(0.1)).toBe('6 phút')
  })
})
