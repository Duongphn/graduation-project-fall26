import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import type { RentalOrderDetail } from '../rental-orders-api'
import { RentalSettlePanel } from './rental-settle-panel'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])
const photo = (n: number) => ({ url: `https://cdn.test/${n}.jpg`, publicId: `p${n}` })

// Đơn Đang trả: chủ đồ kiểm tra đồ chơi nhận lại (UC12)
const returning = {
  id: '64b000000000000000000071',
  status: 'RETURNING',
  pricing: { days: 3, dailyRate: 50_000, rentalFee: 150_000, depositAmount: 200_000, platformFeeRate: 0.1, platformFee: 15_000, totalPayable: 350_000 },
  timer: { kind: 'SETTLEMENT', dueAt: '2026-11-05T10:00:00Z' },
  handover: {
    ownerPhotos: [photo(1)],
    shippedAt: '2026-11-01T10:00:00Z',
    ownerCheck: { complete: true },
    renterPhotos: [photo(2)],
    receivedAt: '2026-11-02T10:00:00Z',
    renterCheck: { complete: false, missingNote: 'Thiếu 1 bánh xe trước' },
  },
  returnInfo: { photos: [photo(3)], requestedAt: '2026-11-03T10:00:00Z', lateDays: 0, lateFee: 0, check: { complete: true } },
} as unknown as RentalOrderDetail

const renderPanel = (order = returning) => {
  const { container } = renderWithProviders(<RentalSettlePanel order={order} remaining="1 ngày 2 giờ" />)
  return { container, user: userEvent.setup() }
}

beforeAll(() => {
  URL.createObjectURL = () => 'blob:photo'
  URL.revokeObjectURL = () => undefined
})

beforeEach(() => {
  vi.mocked(httpClient.post).mockReset()
  vi.mocked(httpClient.get).mockResolvedValue({ data: { success: true, data: null } } as never)
})

// GB-41, GB-42 (STC_CSF_07, STC_CSF_08)
describe('RentalSettlePanel: câu trả lời đủ/thiếu của chủ đồ khi nhận lại đồ', () => {
  it('hiện các câu trả lời trước đó cạnh ảnh của từng lần bàn giao', () => {
    renderPanel()
    const earlier = screen.getByRole('region', { name: 'Các lần bàn giao trước' })
    expect(within(earlier).getByText('Lúc giao · chủ đồ')).toBeInTheDocument()
    expect(within(earlier).getByText('Thiếu chi tiết: Thiếu 1 bánh xe trước')).toBeInTheDocument()
    expect(within(earlier).getAllByText('Đủ như mô tả')).toHaveLength(2)
    expect(within(earlier).getAllByRole('img')).toHaveLength(3)
  })

  it('tự xác nhận vì quá hạn được hiện là đủ như mô tả', () => {
    renderPanel({
      ...returning,
      handover: { ...returning.handover!, receivedAt: undefined, renterPhotos: [], renterCheck: undefined, autoConfirmed: true },
    } as RentalOrderDetail)
    expect(screen.getByText('Đủ như mô tả (hệ thống tự xác nhận vì quá hạn)')).toBeInTheDocument()
  })

  it('bắt chủ đồ trả lời trước khi quyết toán, rồi gửi kèm câu trả lời "Đủ như mô tả"', async () => {
    vi.mocked(httpClient.post).mockResolvedValue({ data: { success: true, data: returning } } as never)
    const { user } = renderPanel()
    await user.click(screen.getByRole('button', { name: /Xác nhận còn tốt, quyết toán/ }))
    expect(screen.getByText('Vui lòng chọn đồ chơi đủ như mô tả hay có thiếu chi tiết.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: /Đủ như mô tả/ }))
    await user.click(screen.getByRole('button', { name: /Xác nhận còn tốt, quyết toán/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Bạn xác nhận đồ chơi đủ như mô tả\./)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Quyết toán' }))

    await waitFor(() => expect(httpClient.post).toHaveBeenCalled())
    expect(vi.mocked(httpClient.post).mock.calls[0][1]).toEqual({ result: 'GOOD', complete: true })
  })

  it('báo thiếu thì bắt kể tên bộ phận, chuyển sang mở khiếu nại và gửi kèm danh sách bộ phận', async () => {
    vi.mocked(httpClient.post).mockResolvedValue({ data: { success: true, data: returning } } as never)
    const { container, user } = renderPanel()
    await user.click(screen.getByRole('radio', { name: /Có thiếu chi tiết/ }))

    // Còn tốt không chọn được khi có thiếu
    expect(screen.getByRole('radio', { name: /Còn tốt/ })).toBeDisabled()
    await user.type(screen.getByLabelText('Thiếu chi tiết gì'), 'Không thấy điều khiển')
    await user.click(screen.getByRole('button', { name: /Báo thiếu và mở khiếu nại/ }))
    expect(screen.getByText('Liệt kê ít nhất một bộ phận bị thiếu.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Bộ phận bị thiếu'), 'Điều khiển từ xa')
    await user.type(screen.getByLabelText('Mô tả hư hỏng hoặc phần thiếu'), 'Hộp trả về không có điều khiển từ xa.')
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File([PNG], 'a.png', { type: 'image/png' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bỏ ảnh 1' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Báo thiếu và mở khiếu nại/ }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Bộ phận thiếu: Điều khiển từ xa\./)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Mở khiếu nại' }))

    await waitFor(() => expect(httpClient.post).toHaveBeenCalled())
    const form = vi.mocked(httpClient.post).mock.calls[0][1] as FormData
    expect(form.get('result')).toBe('DAMAGED')
    expect(form.get('complete')).toBe('false')
    expect(form.get('missingNote')).toBe('Không thấy điều khiển')
    expect(form.getAll('missingParts')).toEqual(['Điều khiển từ xa'])
  }, 30_000)
})
