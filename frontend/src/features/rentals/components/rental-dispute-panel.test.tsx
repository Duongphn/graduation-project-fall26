import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import type { RentalDispute, RentalOrderDetail } from '../rental-orders-api'
import { RentalComplaintPanel } from './rental-complaint-panel'
import { RentalDisputePanel } from './rental-dispute-panel'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const NOW = new Date('2026-11-05T20:00:00Z').getTime()

const inUse = {
  id: '64b000000000000000000051',
  status: 'IN_USE',
  rentalStartedAt: '2026-11-05T10:00:00Z',
} as unknown as RentalOrderDetail

const dispute: RentalDispute = {
  id: '64d000000000000000000001',
  code: 'DP261105AB12CD',
  status: 'open',
  reason: 'DAMAGED_ON_RECEIPT',
  description: 'Hộp bị móp, bánh xe trước bị gãy ngay khi mở ra.',
  claimant: 'renter',
  viewerRole: 'respondent',
  evidencePhotos: [],
  openedAt: '2026-11-05T20:00:00Z',
  replyDueAt: '2026-11-08T20:00:00Z',
  canRespond: true,
}

const answer = (data: RentalDispute) =>
  vi.mocked(httpClient.get).mockResolvedValue({ data: { success: true, data } } as never)

beforeEach(() => {
  vi.mocked(httpClient.get).mockReset()
  vi.mocked(httpClient.post).mockReset()
})

describe('RentalComplaintPanel (UC17)', () => {
  it('offers the renter a complaint within 24 hours of receipt', () => {
    renderWithProviders(<RentalComplaintPanel order={inUse} now={NOW} />)
    expect(screen.getByRole('heading', { name: 'Đồ chơi có vấn đề khi nhận?' })).toBeInTheDocument()
    expect(screen.getByText(/còn 14 giờ/)).toBeInTheDocument()
  })

  it('hides once the 24 hours have passed', () => {
    const later = new Date('2026-11-06T10:00:01Z').getTime()
    renderWithProviders(<RentalComplaintPanel order={inUse} now={later} />)
    expect(screen.queryByRole('heading', { name: 'Đồ chơi có vấn đề khi nhận?' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gửi khiếu nại/ })).not.toBeInTheDocument()
  })
})

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])

const openForm = async () => {
  const { container } = renderWithProviders(<RentalComplaintPanel order={inUse} now={NOW} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /Gửi khiếu nại/ }))
  return { container, user }
}

describe('RentalComplaintPanel: missing parts', () => {
  it('asks for the missing parts only when the reason is "Thiếu bộ phận"', async () => {
    const { user } = await openForm()
    expect(screen.queryByLabelText('Bộ phận bị thiếu')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Không đúng mô tả/ }))
    expect(screen.queryByLabelText('Bộ phận bị thiếu')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Thiếu bộ phận/ }))
    expect(screen.getByLabelText('Bộ phận bị thiếu')).toBeInTheDocument()
  })

  it('refuses an empty list or too many parts', async () => {
    const { user } = await openForm()
    await user.click(screen.getByRole('radio', { name: /Thiếu bộ phận/ }))
    await user.click(screen.getAllByRole('button', { name: /Gửi khiếu nại/ }).at(-1)!)
    expect(screen.getByText('Liệt kê ít nhất một bộ phận bị thiếu.')).toBeInTheDocument()

    const field = screen.getByLabelText('Bộ phận bị thiếu')
    await user.type(field, Array.from({ length: 11 }, (_, i) => `Bộ phận ${i + 1}`).join('{Enter}'))
    expect(screen.getByText('Chỉ liệt kê tối đa 10 bộ phận.')).toBeInTheDocument()
    expect(httpClient.post).not.toHaveBeenCalled()
  })

  it('sends each listed part once, after the confirmation', async () => {
    vi.mocked(httpClient.post).mockResolvedValue({ data: { success: true, data: inUse } } as never)
    const { container, user } = await openForm()
    await user.click(screen.getByRole('radio', { name: /Thiếu bộ phận/ }))
    await user.type(screen.getByLabelText('Bộ phận bị thiếu'), 'Điều khiển từ xa{Enter}{Enter}Pin sạc{Enter}pin sạc')
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File([PNG], 'e.png', { type: 'image/png' }))
    await user.type(screen.getByLabelText('Mô tả vấn đề'), 'Mở hộp không thấy điều khiển và pin sạc.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bỏ ảnh 1' })).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: /Gửi khiếu nại/ }).at(-1)!)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Bộ phận bị thiếu: Điều khiển từ xa, Pin sạc\./)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Gửi khiếu nại' }))

    await waitFor(() => expect(httpClient.post).toHaveBeenCalled())
    const form = vi.mocked(httpClient.post).mock.calls[0][1] as FormData
    expect(form.get('reason')).toBe('MISSING_PARTS')
    expect(form.getAll('missingParts')).toEqual(['Điều khiển từ xa', 'Pin sạc'])
  })
})

describe('RentalDisputePanel (UC18)', () => {
  it('shows the parts the renter declared missing', async () => {
    answer({ ...dispute, reason: 'MISSING_PARTS', missingParts: ['Điều khiển từ xa', 'Pin sạc'] })
    renderWithProviders(<RentalDisputePanel orderId={inUse.id} now={NOW} />)
    expect(await screen.findByText(/Thiếu bộ phận/)).toBeInTheDocument()
    expect(screen.getByText('Điều khiển từ xa, Pin sạc', { exact: false })).toBeInTheDocument()
  })

  it('shows the claim and a reply form to the respondent within the deadline', async () => {
    answer(dispute)
    renderWithProviders(<RentalDisputePanel orderId={inUse.id} now={NOW} />)

    expect(await screen.findByText('Người thuê khiếu nại · Hư hỏng khi nhận', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(dispute.description)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Gửi phản hồi/ })).toBeInTheDocument()
    expect(screen.getByText('Chờ phản hồi')).toBeInTheDocument()
  })

  it('tells the claimant who is answering, without a form', async () => {
    answer({ ...dispute, viewerRole: 'claimant', canRespond: false })
    renderWithProviders(<RentalDisputePanel orderId={inUse.id} now={NOW} />)

    expect(await screen.findByText(/Đang chờ chủ đồ phản hồi trước/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gửi phản hồi/ })).not.toBeInTheDocument()
  })

  it('shows the reply once sent and that the Admin is reviewing', async () => {
    answer({
      ...dispute,
      status: 'under_review',
      viewerRole: 'claimant',
      canRespond: false,
      response: { message: 'Lúc giao đồ còn nguyên, có ảnh đóng gói.', photos: [], respondedAt: '2026-11-06T02:00:00Z' },
    })
    renderWithProviders(<RentalDisputePanel orderId={inUse.id} now={NOW} />)

    expect(await screen.findByText('Lúc giao đồ còn nguyên, có ảnh đóng gói.')).toBeInTheDocument()
    expect(screen.getByText(/Phản hồi của chủ đồ/)).toBeInTheDocument()
    expect(screen.getByText(/đang xem xét ảnh và giải thích của cả hai bên/)).toBeInTheDocument()
  })
})
