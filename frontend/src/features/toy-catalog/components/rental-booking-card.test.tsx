import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../../../test/render'
import { profileQuery } from '../../profile/profile-queries'
import { systemSettingsApi } from '../../system-settings/api'
import type { PublicSettings } from '../../system-settings/types'
import type { ToyDetail } from '../toy-catalog-api'
import { RentalBookingCard } from './rental-booking-card'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
vi.mock('../../../hooks/use-is-signed-in', () => ({ useIsSignedIn: () => true }))
vi.mock('../../system-settings/api', () => ({
  systemSettingsApi: { publicSettings: vi.fn() },
}))

const get = vi.mocked(httpClient.get)
const post = vi.mocked(httpClient.post)
const publicSettings = vi.mocked(systemSettingsApi.publicSettings)

const toy = {
  id: '64c000000000000000000001',
  title: 'Xe cẩu',
  listingType: 'rent',
  priceOrRate: 45_000,
  depositPrice: 200_000,
  owner: { id: '64a000000000000000000001', displayName: 'Chủ đồ' },
} as unknown as ToyDetail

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

const pricingFor = (days: number) => ({
  days,
  dailyRate: 45_000,
  rentalFee: 45_000 * days,
  depositAmount: 200_000,
  platformFeeRate: 0.1,
  platformFee: 4_500 * days,
  totalPayable: 45_000 * days + 200_000,
})

const rentedError = new AxiosError('conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
  status: 409,
  statusText: '',
  headers: {},
  config: { headers: new AxiosHeaders() },
  data: {
    success: false,
    error: { code: 'TOY_CURRENTLY_RENTED', message: 'Đồ chơi đang được thuê, vui lòng quay lại sau.' },
  },
})

let available = true

const renderCard = () => {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(profileQuery.queryKey, { id: '64a000000000000000000009' } as never)
  renderWithProviders(
    <MemoryRouter>
      <RentalBookingCard toy={toy} />
    </MemoryRouter>,
    queryClient,
  )
  return userEvent.setup()
}

const createCalls = () => post.mock.calls.filter(([url]) => url === '/rentals')

beforeEach(() => {
  available = true
  get.mockReset()
  post.mockReset()
  publicSettings.mockReset()
  publicSettings.mockResolvedValue(SETTINGS)
  get.mockImplementation(async () => ({ data: { available } }))
  post.mockImplementation(async (url, body) => {
    const days = (body as { days: number }).days
    if (url === '/rentals/quote') {
      return { data: { success: true, data: { available, pricing: pricingFor(days) } } }
    }
    return {
      data: {
        success: true,
        data: { id: 'order-1', code: 'RT-1', status: 'PENDING', pricing: pricingFor(days) },
      },
    }
  })
})

describe('RentalBookingCard chọn số ngày thuê', () => {
  it('chọn 3 ngày thì hiện giá 3 ngày và gửi { toyId, days: 3 }', async () => {
    const user = renderCard()
    const input = await screen.findByLabelText('Số ngày thuê')
    expect(input).toHaveValue('2')
    expect(screen.getByText(/Thời gian thuê tính từ ngày bạn nhận đồ/)).toBeInTheDocument()

    await user.clear(input)
    await user.type(input, '3')
    expect(screen.getByText(/Hạn trả là hết ngày thứ 3/)).toBeInTheDocument()
    expect(await screen.findByText(/× 3 ngày/)).toBeInTheDocument()
    expect(await screen.findByText('335.000 ₫')).toBeInTheDocument()

    const submit = screen.getByRole('button', { name: 'Gửi yêu cầu thuê' })
    await vi.waitFor(() => expect(submit).toBeEnabled())
    await user.click(submit)
    expect(createCalls()).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Xác nhận' }))

    await vi.waitFor(() => expect(createCalls()).toHaveLength(1))
    expect(createCalls()[0][1]).toEqual({ toyId: toy.id, days: 3 })
    expect(await screen.findByText('Đã gửi yêu cầu thuê')).toBeInTheDocument()
  })

  it('sau khi gửi thành công thì khoá ô số ngày và giữ nguyên bảng thành công', async () => {
    const user = renderCard()
    await screen.findByLabelText('Số ngày thuê')
    const submit = await screen.findByRole('button', { name: 'Gửi yêu cầu thuê' })
    await vi.waitFor(() => expect(submit).toBeEnabled())
    await user.click(submit)
    await user.click(screen.getByRole('button', { name: 'Xác nhận' }))

    expect(await screen.findByText('Đã gửi yêu cầu thuê')).toBeInTheDocument()
    expect(screen.getByLabelText('Số ngày thuê')).toBeDisabled()
    expect(screen.queryByText('Đồ chơi đang được thuê')).not.toBeInTheDocument()
  })

  it('món đang được thuê thì khoá nút gửi và hiện "Đồ chơi đang được thuê"', async () => {
    available = false
    renderCard()
    expect(await screen.findByText(/Đồ chơi đang được thuê/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gửi yêu cầu thuê' })).toBeDisabled()
  })

  it('không cho chọn quá maxDays', async () => {
    const user = renderCard()
    const input = await screen.findByLabelText('Số ngày thuê')
    await vi.waitFor(() => expect(publicSettings).toHaveBeenCalled())
    await user.clear(input)
    await user.type(input, '99')
    await user.tab()
    await vi.waitFor(() => expect(input).toHaveValue('30'))
    expect(screen.getByText(/Hạn trả là hết ngày thứ 30/)).toBeInTheDocument()
  })

  it('lỗi TOY_CURRENTLY_RENTED khi gửi thì hiện một thông báo lỗi', async () => {
    post.mockImplementation(async (url, body) => {
      if (url === '/rentals/quote') {
        return { data: { success: true, data: { available: true, pricing: pricingFor((body as { days: number }).days) } } }
      }
      throw rentedError
    })
    const user = renderCard()
    const submit = await screen.findByRole('button', { name: 'Gửi yêu cầu thuê' })
    await vi.waitFor(() => expect(submit).toBeEnabled())
    await user.click(submit)
    await user.click(screen.getByRole('button', { name: 'Xác nhận' }))

    expect(await screen.findByText('Đồ chơi đang được thuê, vui lòng quay lại sau.')).toBeInTheDocument()
    expect(await screen.findAllByRole('alert')).toHaveLength(1)
  })
})
