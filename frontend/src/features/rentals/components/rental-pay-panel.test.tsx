import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import type { RentalOrderDetail } from '../rental-orders-api'
import { RentalPayPanel } from './rental-pay-panel'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const get = vi.mocked(httpClient.get)
const post = vi.mocked(httpClient.post)

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } })
const fail = (status: number, code: string, message: string) =>
  Promise.reject(
    new AxiosError(message, 'ERR_BAD_REQUEST', undefined, undefined, {
      status,
      data: { error: { code, message } },
    } as AxiosResponse),
  )

// Đơn 3 ngày: 150k tiền thuê + 200k cọc
const order = {
  id: 'r1',
  code: 'TF-R1',
  status: 'ACCEPTED',
  period: { startDate: '2026-11-05', endDate: '2026-11-07' },
  pricing: { days: 3, dailyRate: 50_000, rentalFee: 150_000, depositAmount: 200_000, totalPayable: 350_000 },
  timer: { kind: 'PAYMENT', dueAt: '2026-11-01T15:00:00.000Z' },
} as unknown as RentalOrderDetail

const preview = {
  code: 'GIAM20',
  rentalFee: 150_000,
  discountAmount: 30_000,
  rentalFeeAfterDiscount: 120_000,
  depositAmount: 200_000,
  totalPayable: 320_000,
}

const option = (overrides: Record<string, unknown> = {}) => ({
  code: 'GIAM20',
  discountType: 'percentage',
  discountValue: 20,
  maxDiscount: 50_000,
  minOrderValue: 0,
  remaining: 7,
  validTo: '2027-01-03T00:00:00.000Z',
  usable: true,
  discountAmount: 30_000,
  ...overrides,
})
let options: ReturnType<typeof option>[] = []

beforeEach(() => {
  vi.clearAllMocks()
  options = []
  get.mockImplementation((url: string) =>
    url === '/rentals/r1/vouchers'
      ? ok(options)
      : ok({ balance: 330_000, availableBalance: 330_000, holdingBalance: 0, currency: 'VND' }),
  )
})

const renderPanel = () => {
  const router = createMemoryRouter([{ path: '/', element: <RentalPayPanel order={order} remaining="còn 5 giờ" /> }])
  renderWithProviders(<RouterProvider router={router} />)
  return userEvent.setup()
}

const findPayButton = () => screen.findByRole('button', { name: /^Thanh toán [\d.]+/ })

describe('Khung thanh toán đơn thuê: nhập voucher (UC09)', () => {
  it('áp mã: chỉ tiền thuê giảm, cọc giữ nguyên, thanh toán gửi kèm mã', async () => {
    post.mockImplementation((url: string) =>
      url === '/rentals/r1/voucher-preview' ? ok(preview) : ok({ ...order, status: 'PAID' }),
    )
    const user = renderPanel()

    // 330k chưa đủ 350k khi chưa có voucher
    expect(await findPayButton()).toBeDisabled()

    await user.type(screen.getByLabelText(/Mã giảm giá/), 'giam20')
    await user.click(screen.getByRole('button', { name: 'Áp dụng' }))

    expect(post).toHaveBeenCalledWith('/rentals/r1/voucher-preview', { voucherCode: 'GIAM20' })
    expect(await screen.findByText('Voucher GIAM20')).toBeInTheDocument()
    expect(screen.getByText('−30.000 ₫')).toBeInTheDocument()
    expect(screen.getByText('Tiền cọc (không giảm)')).toBeInTheDocument()

    const payButton = await findPayButton()
    expect(payButton).toHaveTextContent('320.000')
    expect(payButton).toBeEnabled()

    await user.click(payButton)
    await user.click(await screen.findByRole('button', { name: 'Thanh toán' }))

    await waitFor(() => expect(post).toHaveBeenCalledWith('/rentals/r1/pay', { voucherCode: 'GIAM20' }))
  })

  it('mã hết lượt: báo "Used Up" ngay dưới ô nhập, giá giữ nguyên', async () => {
    post.mockImplementation(() => fail(409, 'VOUCHER_USED_UP', 'Used Up - Voucher đã hết lượt sử dụng.'))
    const user = renderPanel()

    await user.type(await screen.findByLabelText(/Mã giảm giá/), 'HETLUOT')
    await user.click(screen.getByRole('button', { name: 'Áp dụng' }))

    const error = await screen.findByText('Used Up - Voucher đã hết lượt sử dụng.')
    expect(error).toHaveAttribute('role', 'alert')
    expect(screen.getByLabelText(/Mã giảm giá/)).toHaveAttribute('aria-invalid', 'true')
    expect(await findPayButton()).toHaveTextContent('350.000')
  })

  it('bỏ mã đã áp thì quay về giá gốc', async () => {
    post.mockImplementation(() => ok(preview))
    const user = renderPanel()

    await user.type(await screen.findByLabelText(/Mã giảm giá/), 'GIAM20')
    await user.click(screen.getByRole('button', { name: 'Áp dụng' }))
    await user.click(await screen.findByRole('button', { name: 'Bỏ voucher GIAM20' }))

    expect(await findPayButton()).toHaveTextContent('350.000')
    expect(screen.getByLabelText(/Mã giảm giá/)).toHaveValue('')
  })

  it('chọn voucher có sẵn: áp ngay không cần gõ mã; voucher chưa đạt điều kiện bị khoá kèm lý do', async () => {
    options = [
      option(),
      option({ code: 'TOITHIEU', usable: false, discountAmount: 0, reason: 'Tiền thuê cần đạt tối thiểu 200.000đ để dùng voucher này.' }),
    ]
    post.mockImplementation(() => ok(preview))
    const user = renderPanel()

    expect(await screen.findByRole('button', { name: /Voucher TOITHIEU chưa dùng được/ })).toBeDisabled()
    expect(screen.getByText('Tiền thuê cần đạt tối thiểu 200.000đ để dùng voucher này.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Chọn voucher GIAM20, giảm 30.000 ₫' }))

    expect(post).toHaveBeenCalledWith('/rentals/r1/voucher-preview', { voucherCode: 'GIAM20' })
    expect(await screen.findByText('Voucher GIAM20')).toBeInTheDocument()
    expect(await findPayButton()).toHaveTextContent('320.000')
  })
})
