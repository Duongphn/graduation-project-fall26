import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import type { RentalOrderDetail } from '../rental-orders-api'
import { RentalComplaintPanel } from './rental-complaint-panel'
import { RentalHandoverPanel, RentalHandoverRecord } from './rental-handover-panel'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])

const paid = {
  id: '64b000000000000000000061',
  status: 'PAID',
  period: { startDate: '2026-11-05', endDate: '2026-11-07' },
} as unknown as RentalOrderDetail

const newPaid = {
  id: '64b000000000000000000062',
  status: 'PAID',
  pricing: { days: 3 },
  shipDueAt: '2026-11-07T03:00:00.000Z',
} as unknown as RentalOrderDetail

const newShipping = {
  id: '64b000000000000000000063',
  status: 'SHIPPING',
  pricing: { days: 3 },
} as unknown as RentalOrderDetail

const renderShip = () => {
  const { container } = renderWithProviders(<RentalHandoverPanel order={paid} step="ship" />)
  return { container, user: userEvent.setup() }
}

const addPhoto = async (container: HTMLElement, user: ReturnType<typeof userEvent.setup>) => {
  await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File([PNG], 'a.png', { type: 'image/png' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Bỏ ảnh 1' })).toBeInTheDocument())
}

beforeEach(() => vi.mocked(httpClient.post).mockReset())

// GB-41, GB-42: every handover says "Đủ như mô tả" or "Có thiếu chi tiết", with what is missing.
describe('RentalHandoverPanel: completeness check', () => {
  it('asks for the check and, when something is missing, what it is', async () => {
    const { container, user } = renderShip()
    await addPhoto(container, user)
    await user.click(screen.getByRole('button', { name: /Xác nhận đã giao/ }))
    expect(screen.getByText('Vui lòng chọn đồ chơi đủ như mô tả hay có thiếu chi tiết.')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: /Có thiếu chi tiết/ }))
    await user.click(screen.getByRole('button', { name: /Xác nhận đã giao/ }))
    expect(screen.getByText('Ghi rõ thiếu chi tiết gì, ít nhất 3 ký tự.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sends what is missing with the photos after the confirmation', async () => {
    vi.mocked(httpClient.post).mockResolvedValue({ data: { success: true, data: paid } } as never)
    const { container, user } = renderShip()
    await addPhoto(container, user)
    await user.click(screen.getByRole('radio', { name: /Có thiếu chi tiết/ }))
    await user.type(screen.getByLabelText('Thiếu chi tiết gì'), 'Thiếu điều khiển từ xa')
    await user.click(screen.getByRole('button', { name: /Xác nhận đã giao/ }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Bạn báo thiếu chi tiết: Thiếu điều khiển từ xa\./)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Đã giao' }))

    await waitFor(() => expect(httpClient.post).toHaveBeenCalled())
    const form = vi.mocked(httpClient.post).mock.calls[0][1] as FormData
    expect(form.get('complete')).toBe('false')
    expect(form.get('missingNote')).toBe('Thiếu điều khiển từ xa')
  })

  it('sends delivery with the carrier and tracking code, trimmed (DEF-UT-13)', async () => {
    vi.mocked(httpClient.post).mockResolvedValue({ data: { success: true, data: paid } } as never)
    const { container, user } = renderShip()
    await addPhoto(container, user)
    expect(screen.getByRole('radio', { name: /Giao tận nơi/ })).toBeChecked()
    await user.type(screen.getByLabelText(/Đơn vị vận chuyển/), '  Giao Hàng Nhanh ')
    await user.type(screen.getByLabelText(/Mã vận đơn/), ' GHN-123 ')
    await user.click(screen.getByRole('radio', { name: /Đủ như mô tả/ }))
    await user.click(screen.getByRole('button', { name: /Xác nhận đã giao/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Giao tận nơi, Giao Hàng Nhanh, mã vận đơn GHN-123/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Đã giao' }))
    await waitFor(() => expect(httpClient.post).toHaveBeenCalled())
    const form = vi.mocked(httpClient.post).mock.calls[0][1] as FormData
    expect([form.get('method'), form.get('carrierName'), form.get('trackingCode')]).toEqual([
      'DELIVERY',
      'Giao Hàng Nhanh',
      'GHN-123',
    ])
  })

  it('sends a pickup without the carrier typed before', async () => {
    vi.mocked(httpClient.post).mockResolvedValue({ data: { success: true, data: paid } } as never)
    const { container, user } = renderShip()
    await addPhoto(container, user)
    await user.type(screen.getByLabelText(/Đơn vị vận chuyển/), 'GHN')
    await user.click(screen.getByRole('radio', { name: /Người thuê đến lấy/ }))
    expect(screen.queryByLabelText(/Mã vận đơn/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Đủ như mô tả/ }))
    await user.click(screen.getByRole('button', { name: /Xác nhận đã giao/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Đã giao' }))
    await waitFor(() => expect(httpClient.post).toHaveBeenCalled())
    const form = vi.mocked(httpClient.post).mock.calls[0][1] as FormData
    expect(form.get('method')).toBe('LOCAL_PICKUP')
    expect(form.has('carrierName')).toBe(false)
  })

  it('shows each side of the check in the handover record', () => {
    renderWithProviders(
      <RentalHandoverRecord
        order={
          {
            ...paid,
            handover: {
              ownerPhotos: [],
              shippedAt: '2026-11-04T10:00:00Z',
              ownerCheck: { complete: true },
              renterPhotos: [],
              receivedAt: '2026-11-05T10:00:00Z',
              renterCheck: { complete: false, missingNote: 'Thiếu pin sạc' },
            },
          } as unknown as RentalOrderDetail
        }
      />,
    )
    expect(screen.getByText('Đủ như mô tả')).toBeInTheDocument()
    expect(screen.getByText('Thiếu chi tiết: Thiếu pin sạc')).toBeInTheDocument()
  })
})

describe('RentalHandoverPanel: đơn chưa có kỳ thuê', () => {
  it('chủ đồ thấy hạn gửi hàng theo giờ Việt Nam', () => {
    renderWithProviders(<RentalHandoverPanel order={newPaid} step="ship" />)
    expect(screen.getByText(/Gửi hàng trước/)).toHaveTextContent(/10:00.*07\/11\/2026/)
    expect(screen.queryByText(/Người thuê đặt nhận ngày/)).not.toBeInTheDocument()
  })

  it('đơn cũ vẫn hiện ngày người thuê đặt nhận', () => {
    renderShip()
    expect(screen.getByText(/Người thuê đặt nhận ngày/)).toBeInTheDocument()
  })

  it('người thuê thấy hạn trả tính từ hôm nay theo giờ Việt Nam', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 17:30Z ngày 06/11 = 00:30 ngày 07/11 giờ VN: ngày VN khác ngày UTC
    vi.setSystemTime(new Date('2026-11-06T17:30:00Z'))
    try {
      const { container } = renderWithProviders(<RentalHandoverPanel order={newShipping} step="receive" />)
      const user = userEvent.setup()
      await addPhoto(container, user)
      await user.click(screen.getByRole('radio', { name: /Đủ như mô tả/ }))
      await user.click(screen.getByRole('button', { name: /Xác nhận đã nhận/ }))
      const dialog = await screen.findByRole('dialog')
      expect(
        within(dialog).getByText(/Thời gian thuê bắt đầu tính từ hôm nay, hạn trả hết ngày 09\/11\/2026/),
      ).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('RentalComplaintPanel after the limit (DEF-ST-110)', () => {
  const inUse = { id: 'o1', status: 'IN_USE', rentalStartedAt: '2026-11-05T10:00:00Z' } as unknown as RentalOrderDetail

  it.each([
    ['24 hours after receipt by default', inUse, /06\/11\/2026/],
    ['the date the server sends', { ...inUse, complaintDueAt: '2026-11-08T10:00:00Z' }, /08\/11\/2026/],
  ])('says when it ended, without a button: %s', (_name, order, date) => {
    renderWithProviders(<RentalComplaintPanel order={order} now={Date.parse('2026-11-08T10:00:01Z')} />)
    expect(screen.getByText(/Hạn khiếu nại .* đã kết thúc lúc/)).toHaveTextContent(date)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('RentalComplaintPanel after "Có thiếu chi tiết" at receipt', () => {
  it('opens the form with "Thiếu bộ phận" chosen and the declared parts filled in', () => {
    const inUse = {
      id: '64b000000000000000000062',
      status: 'IN_USE',
      rentalStartedAt: '2026-11-05T10:00:00Z',
      handover: { ownerPhotos: [], renterPhotos: [], renterCheck: { complete: false, missingNote: 'Thiếu pin sạc' } },
    } as unknown as RentalOrderDetail
    renderWithProviders(<RentalComplaintPanel order={inUse} now={new Date('2026-11-05T12:00:00Z').getTime()} />)
    expect(screen.getByRole('radio', { name: /Thiếu bộ phận/ })).toBeChecked()
    expect(screen.getByLabelText('Bộ phận bị thiếu')).toHaveValue('Thiếu pin sạc')
  })
})
