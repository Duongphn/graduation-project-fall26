import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { rentalDetailQuery, type RentalOrderDetail } from '../features/rentals/rental-orders-api'
import { profileQuery } from '../features/profile/profile-queries'
import { formatDateTime } from '../features/rentals/rental-display'
import { httpClient } from '../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../test/render'
import { RentalRequestDetailPage } from './rental-request-detail-page'

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}))

const RENTER = 'renter-1'
const OWNER = 'owner-1'
const delivery = { recipientName: 'Lan', phone: '0912345678', province: 'Hà Nội', ward: 'Láng Hạ', street: '12 Thái Hà' }
const address = { id: 'a2', recipientName: 'Minh', phone: '0987654321', province: 'Huế', ward: 'Vĩnh Ninh', street: '3 Lê Lợi', isDefault: false }

const orderOf = (extra: Partial<RentalOrderDetail>) =>
  ({
    id: 'o1',
    code: 'RT-1',
    toyId: 't1',
    renterId: RENTER,
    ownerId: OWNER,
    status: 'PAID',
    pricing: { days: 3, dailyRate: 50_000, rentalFee: 150_000, depositAmount: 200_000, platformFeeRate: 0.125, platformFee: 18_750, totalPayable: 350_000 },
    timeline: [],
    ...extra,
  }) as unknown as RentalOrderDetail

const renderPage = (order: RentalOrderDetail, viewer: string, addresses: unknown[] = [address]) => {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(rentalDetailQuery('o1').queryKey, order as never)
  queryClient.setQueryData(profileQuery.queryKey, { id: viewer } as never)
  vi.mocked(httpClient.get).mockImplementation(async (url) => {
    const path = String(url)
    if (path.includes('addresses')) return { data: { success: true, data: addresses } }
    if (path === '/rentals/o1') return { data: { success: true, data: order } }
    if (path === '/users/profile') return { data: { success: true, data: { id: viewer } } }
    return { data: { success: true, data: null } }
  })
  renderWithProviders(
    <MemoryRouter initialEntries={['/o/o1']}>
      <Routes>
        <Route path="/o/:orderId" element={<RentalRequestDetailPage />} />
      </Routes>
    </MemoryRouter>,
    queryClient,
  )
  return userEvent.setup()
}

beforeEach(() => vi.clearAllMocks())

describe('Địa chỉ nhận đồ (DEF-ST-15)', () => {
  it('chủ đồ đọc được, không có nút đổi', () => {
    renderPage(orderOf({ delivery }), OWNER)
    expect(screen.getByText('12 Thái Hà, Láng Hạ, Hà Nội')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '0912345678' })).toHaveAttribute('href', 'tel:0912345678')
    expect(screen.queryByRole('button', { name: 'Đổi địa chỉ' })).not.toBeInTheDocument()
  })

  it('server không gửi địa chỉ thì chủ đồ không thấy mục này', () => {
    renderPage(orderOf({ status: 'PENDING' }), OWNER)
    expect(screen.queryByText('Địa chỉ nhận đồ')).not.toBeInTheDocument()
  })

  it('người thuê đổi sang địa chỉ khác trong sổ', async () => {
    const user = renderPage(orderOf({ delivery }), RENTER)
    vi.mocked(httpClient.patch).mockResolvedValue({ data: { success: true, data: orderOf({ delivery }) } } as never)
    await user.click(screen.getByRole('button', { name: 'Đổi địa chỉ' }))
    expect(screen.getByRole('button', { name: 'Lưu địa chỉ' })).toBeDisabled()
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByText(/Minh · 0987654321/, { selector: '.ant-select-item-option-content' }))
    await user.click(screen.getByRole('button', { name: 'Lưu địa chỉ' }))
    await waitFor(() => expect(httpClient.patch).toHaveBeenCalled())
    expect(vi.mocked(httpClient.patch).mock.calls[0].slice(0, 2)).toEqual(['/rentals/o1/delivery', { addressId: 'a2' }])
    expect(await screen.findByRole('button', { name: 'Đổi địa chỉ' })).toBeInTheDocument()
  })

  it('sổ trống thì dẫn tới hồ sơ', async () => {
    const user = renderPage(orderOf({}), RENTER, [])
    await user.click(screen.getByRole('button', { name: 'Chọn địa chỉ' }))
    expect(await screen.findByRole('link', { name: 'Thêm địa chỉ trong hồ sơ' })).toBeInTheDocument()
  })

  it('đã giao thì người thuê chỉ xem', () => {
    renderPage(orderOf({ status: 'RETURNING', delivery }), RENTER)
    expect(screen.getByText('Lan')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Đổi địa chỉ' })).not.toBeInTheDocument()
  })
})

describe('Đơn hết hạn (DEF-ST-52)', () => {
  it.each([
    ['PENDING', /chủ đồ không phản hồi trong thời hạn/],
    ['ACCEPTED', /người thuê không thanh toán trong thời hạn/],
    [undefined, /quá hạn phản hồi hoặc thanh toán/],
  ] as const)('từ %s: nói đúng nguyên nhân, không nói "tự huỷ" hay "lịch"', (oldStatus, cause) => {
    const timeline = oldStatus
      ? [{ oldStatus, newStatus: 'EXPIRED', changedBy: { id: null, name: 'Hệ thống', role: 'system', isSystem: true }, notes: 'system:PAYMENT', occurredAt: '2026-11-05T10:00:00Z' }]
      : []
    renderPage(orderOf({ status: 'EXPIRED', timeline: timeline as never }), RENTER)
    expect(screen.getByText(cause)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/tự huỷ|Lịch của món đồ|system:/)
  })
})

describe('Đơn đã thanh toán (DEF-ST-107)', () => {
  it('người thuê thấy hạn giao và quyền huỷ miễn phí', () => {
    const shipDueAt = new Date(Date.now() + 3_600_000).toISOString()
    renderPage(orderOf({ shipDueAt }), RENTER)
    expect(screen.getByText(/Chủ đồ phải giao trước/)).toHaveTextContent(formatDateTime(shipDueAt))
    expect(screen.getByText(/bạn được huỷ đơn miễn phí/)).toBeInTheDocument()
  })

  it('quá hạn thì nói huỷ ngay được hoàn đủ', () => {
    renderPage(orderOf({ shipDueAt: new Date(Date.now() - 1000).toISOString() }), RENTER)
    expect(screen.getByText(/Bạn có thể huỷ đơn ngay và được hoàn đủ tiền/)).toBeInTheDocument()
  })

  it('đơn cũ không có hạn giao: giữ lời giải thích chung', () => {
    renderPage(orderOf({}), RENTER)
    expect(screen.getByText(/Chủ đồ sẽ giao đồ chơi kèm ảnh tình trạng/)).toBeInTheDocument()
  })
})

it('số lẻ dùng dấu phẩy ở phí nền tảng và điểm tin cậy (DEF-ST-112)', () => {
  renderPage(orderOf({ renter: { fullName: 'Lan', verified: true, trustScore: 4.5 } as never }), OWNER)
  expect(screen.getByText('Phí nền tảng 12,5%')).toBeInTheDocument()
  expect(screen.getByText('4,5')).toBeInTheDocument()
})

describe('Người thuê không trả đồ', () => {
  const late = { status: 'IN_USE', period: { startDate: '2026-01-01', endDate: '2026-01-03' } } as const

  it('chủ đồ báo được khi đã tới mốc server gửi', async () => {
    const user = renderPage(orderOf({ ...late, notReturnedFrom: '2026-01-06T17:00:00.000Z' }), OWNER)
    vi.mocked(httpClient.post).mockResolvedValue({ data: { success: true, data: orderOf({ status: 'DISPUTING' }) } } as never)
    await user.click(screen.getByRole('button', { name: 'Báo không trả đồ' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/tối đa 200\.000/)
    await user.type(screen.getByRole('textbox'), 'Gọi 3 lần không trả lời')
    await user.click(screen.getByRole('button', { name: 'Gửi khiếu nại' }))
    await waitFor(() => expect(httpClient.post).toHaveBeenCalled())
    expect(vi.mocked(httpClient.post).mock.calls[0].slice(0, 2)).toEqual([
      '/rentals/o1/not-returned',
      { description: 'Gọi 3 lần không trả lời' },
    ])
  })

  it('chưa tới mốc thì chỉ cho biết khi nào báo được', () => {
    renderPage(orderOf({ ...late, notReturnedFrom: '2099-01-06T17:00:00.000Z' }), OWNER)
    expect(screen.queryByRole('button', { name: 'Báo không trả đồ' })).not.toBeInTheDocument()
    expect(screen.getByText(/07\/01\/2099.*bạn có thể báo không trả đồ/)).toBeInTheDocument()
  })

  it('người thuê quá hạn không thấy nút nhưng được cảnh báo mất cọc', () => {
    renderPage(orderOf({ ...late, notReturnedFrom: '2026-01-06T17:00:00.000Z' }), RENTER)
    expect(screen.queryByRole('button', { name: 'Báo không trả đồ' })).not.toBeInTheDocument()
    expect(screen.getByText(/mất toàn bộ tiền cọc/)).toBeInTheDocument()
  })
})
