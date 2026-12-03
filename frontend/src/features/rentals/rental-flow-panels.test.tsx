import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../services/http-client'
import { renderWithProviders } from '../../test/render'
import { RentalCancelAction } from './components/rental-cancel-action'
import { RentalHandoverPanel } from './components/rental-handover-panel'
import { RentalReturnPanel } from './components/rental-return-panel'
import { DEFAULT_CANCEL_FEE_RATE, describeReturnDue, estimateLateFee, previewCancel } from './rental-display'
import type { RentalOrderDetail, RentalStatus } from './rental-orders-api'

// UC09 hand over (owner ships with photos → SHIPPING, renter receives with photos → IN_USE),
// UC10 request return (photos + note → RETURNING, late fee taken from the deposit) and
// UC14 cancel by status (refund rules, locked once the toy is shipped).

vi.mock('../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const post = vi.mocked(httpClient.post)

// A real PNG signature: the photo picker refuses files that are not images
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])
const photo = (name: string) => new File([PNG], name, { type: 'image/png' })

const order = (overrides: Partial<RentalOrderDetail> = {}): RentalOrderDetail =>
  ({
    id: '64e000000000000000000001',
    code: 'RT-0001',
    toyId: '64c000000000000000000001',
    status: 'PAID',
    period: { startDate: '2026-11-25', endDate: '2026-11-27' },
    pricing: { days: 3, dailyRate: 40_000, rentalFee: 120_000, depositAmount: 150_000, platformFeeRate: 0.1, platformFee: 12_000, totalPayable: 270_000 },
    ...overrides,
  }) as RentalOrderDetail

const envelope = (data: unknown) => ({ data: { success: true, data } })
const at = (iso: string) => Date.parse(iso)

/** The file input of the photo picker */
const fileInput = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement

beforeAll(() => {
  // jsdom has no object URLs; the picker previews the chosen files with them
  URL.createObjectURL = () => 'blob:photo'
  URL.revokeObjectURL = () => undefined
})

beforeEach(() => {
  post.mockReset()
})

describe('UC09 – hand over', () => {
  it('owner: asks for at least one condition photo before shipping', async () => {
    const user = userEvent.setup()
    renderWithProviders(<RentalHandoverPanel order={order()} step="ship" />)

    expect(screen.getByRole('heading', { name: 'Giao đồ chơi cho người thuê' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Xác nhận đã giao' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('owner: ships with the photos after confirming → POST /rentals/:id/ship', async () => {
    post.mockResolvedValue(envelope(order({ status: 'SHIPPING' })))
    const user = userEvent.setup()
    const { container } = renderWithProviders(<RentalHandoverPanel order={order()} step="ship" />)

    await user.upload(fileInput(container), [photo('front.png'), photo('side.png')])
    await user.click(screen.getByRole('button', { name: 'Xác nhận đã giao' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Đơn chuyển sang “Đang giao” kèm 2 ảnh tình trạng.')
    await user.click(within(dialog).getByRole('button', { name: 'Đã giao' }))

    await waitFor(() => expect(post).toHaveBeenCalledOnce())
    const [url, form] = post.mock.calls[0]!
    expect(url).toBe('/rentals/64e000000000000000000001/ship')
    expect((form as FormData).getAll('photos')).toHaveLength(2)
    expect(await screen.findByText(/Đã xác nhận giao/)).toBeInTheDocument()
  })

  it('owner: "Xem lại" closes the confirmation and sends nothing', async () => {
    const user = userEvent.setup()
    const { container } = renderWithProviders(<RentalHandoverPanel order={order()} step="ship" />)

    await user.upload(fileInput(container), photo('front.png'))
    await user.click(screen.getByRole('button', { name: 'Xác nhận đã giao' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Xem lại' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(post).not.toHaveBeenCalled()
  })

  it("renter: compares with the owner's photos, sees the auto-confirm deadline, and receives → rental starts", async () => {
    post.mockResolvedValue(envelope(order({ status: 'IN_USE' })))
    const user = userEvent.setup()
    const shipped = order({
      status: 'SHIPPING',
      handover: {
        ownerPhotos: [{ url: 'https://img.test/owner-1.jpg', publicId: 'h/1' }],
        renterPhotos: [],
        shippedAt: '2026-11-24T03:00:00.000Z',
      },
      timer: { kind: 'RECEIPT_CONFIRM', dueAt: '2026-11-26T03:00:00.000Z' },
    })
    const { container } = renderWithProviders(<RentalHandoverPanel order={shipped} step="receive" remaining="còn 5 giờ 12 phút" />)

    expect(screen.getByRole('heading', { name: 'Bạn đã nhận được đồ chơi?' })).toBeInTheDocument()
    expect(screen.getByText('Chủ đồ chụp lúc giao', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('còn 5 giờ 12 phút')).toBeInTheDocument()

    await user.upload(fileInput(container), photo('received.png'))
    await user.click(screen.getByRole('button', { name: 'Xác nhận đã nhận' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Thời gian thuê bắt đầu tính ngay khi bạn xác nhận')
    await user.click(within(dialog).getByRole('button', { name: 'Đã nhận' }))

    await waitFor(() => expect(post.mock.calls[0]?.[0]).toBe('/rentals/64e000000000000000000001/receive'))
  })

  it('marks the current step: owner ships first, then the renter receives', () => {
    const { unmount } = renderWithProviders(<RentalHandoverPanel order={order()} step="ship" />)
    const steps = screen.getByRole('list', { name: 'Các bước bàn giao' })
    expect(within(steps).getByText(/Chủ đồ giao/).closest('li')).toHaveAttribute('aria-current', 'step')
    unmount()

    renderWithProviders(<RentalHandoverPanel order={order({ status: 'SHIPPING' })} step="receive" />)
    expect(within(screen.getByRole('list', { name: 'Các bước bàn giao' })).getByText(/Người thuê nhận/).closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    )
  })
})

describe('UC10 – late fee rules', () => {
  const rental = order({ status: 'IN_USE' })

  it('charges nothing up to the end of the return day (Vietnam time)', () => {
    expect(estimateLateFee(rental, at('2026-11-27T16:59:00Z'))).toEqual({ lateDays: 0, lateFee: 0 })
  })

  it('charges one daily rate per started late day', () => {
    // Due at 00:00 on 28/11 (VN) = 17:00 UTC on 27/11
    expect(estimateLateFee(rental, at('2026-11-27T17:01:00Z'))).toEqual({ lateDays: 1, lateFee: 40_000 })
    expect(estimateLateFee(rental, at('2026-11-29T05:00:00Z'))).toEqual({ lateDays: 2, lateFee: 80_000 })
  })

  it('never takes more than the deposit', () => {
    expect(estimateLateFee(rental, at('2026-12-31T05:00:00Z')).lateFee).toBe(150_000)
  })

  it.each([
    ['2026-11-25T05:00:00Z', 'còn 2 ngày', false],
    ['2026-11-27T05:00:00Z', 'trả trong hôm nay', false],
    ['2026-11-29T05:00:00Z', 'trễ 2 ngày', true],
  ])('at %s the return is "%s" (late: %s)', (now, text, late) => {
    expect(describeReturnDue('2026-11-27', at(now))).toMatchObject({ text, late })
  })
})

describe('UC10 – request return', () => {
  it('on time: shows the deadline, no late fee, and asks for a photo first', async () => {
    const user = userEvent.setup()
    renderWithProviders(<RentalReturnPanel order={order({ status: 'IN_USE' })} now={at('2026-11-26T05:00:00Z')} />)

    expect(screen.getByText('còn 1 ngày')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Gửi yêu cầu trả đồ' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('late: warns, shows the late fee taken from the deposit, and sends photos + note → POST /rentals/:id/return', async () => {
    post.mockResolvedValue(envelope(order({ status: 'RETURNING' })))
    const user = userEvent.setup()
    const { container } = renderWithProviders(
      <RentalReturnPanel order={order({ status: 'IN_USE' })} now={at('2026-11-29T05:00:00Z')} />,
    )

    expect(screen.getByRole('status')).toHaveTextContent('Đã quá hạn trả 2 ngày.')
    expect(screen.getByText('Phí trả trễ 2 ngày')).toBeInTheDocument()
    expect(screen.getByText('Cọc hoàn lại (tạm tính)')).toBeInTheDocument()

    await user.upload(fileInput(container), photo('return.png'))
    await user.type(screen.getByLabelText(/Ghi chú cho chủ đồ/), 'Gửi qua GHN, pin đã tháo.')
    await user.click(screen.getByRole('button', { name: 'Gửi yêu cầu trả đồ' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Bạn trả trễ 2 ngày: phí khoảng 80.000 ₫ được trừ vào tiền cọc')
    await user.click(within(dialog).getByRole('button', { name: 'Gửi trả' }))

    await waitFor(() => expect(post).toHaveBeenCalledOnce())
    const [url, form] = post.mock.calls[0]!
    expect(url).toBe('/rentals/64e000000000000000000001/return')
    expect((form as FormData).getAll('photos')).toHaveLength(1)
    expect((form as FormData).get('note')).toBe('Gửi qua GHN, pin đã tháo.')
  })

  it('caps the note at 500 characters like the server', () => {
    renderWithProviders(<RentalReturnPanel order={order({ status: 'IN_USE' })} now={at('2026-11-26T05:00:00Z')} />)
    expect(screen.getByLabelText(/Ghi chú cho chủ đồ/)).toHaveAttribute('maxlength', '500')
  })
})

describe('UC14 – cancel policy by status', () => {
  const beforeStart = at('2026-11-20T05:00:00Z')
  const afterStart = at('2026-11-25T05:00:00Z')

  it('renter can cancel a PENDING request for free; the owner must reject it instead', () => {
    expect(previewCancel(order({ status: 'PENDING' }), 'renter', beforeStart)).toMatchObject({ allowed: true, paid: false, fee: 0 })
    expect(previewCancel(order({ status: 'PENDING' }), 'owner', beforeStart)).toEqual({ allowed: false, reason: 'use-reject' })
  })

  it('both sides cancel an ACCEPTED (unpaid) order without any money moving', () => {
    for (const role of ['renter', 'owner'] as const) {
      expect(previewCancel(order({ status: 'ACCEPTED' }), role, beforeStart)).toMatchObject({ allowed: true, paid: false, refund: 0 })
    }
  })

  it('renter cancelling a PAID order before the start pays part of the rent as a fee', () => {
    const fee = Math.round(DEFAULT_CANCEL_FEE_RATE * 120_000)
    expect(previewCancel(order(), 'renter', beforeStart)).toEqual({ allowed: true, paid: true, fee, refund: 270_000 - fee, feeWaived: false })
  })

  it('renter gets everything back once the start day came and the owner did not ship', () => {
    expect(previewCancel(order(), 'renter', afterStart)).toEqual({ allowed: true, paid: true, fee: 0, refund: 270_000, feeWaived: true })
  })

  it('owner cancelling a PAID order refunds the renter 100%', () => {
    expect(previewCancel(order(), 'owner', beforeStart)).toEqual({ allowed: true, paid: true, fee: 0, refund: 270_000, feeWaived: false })
  })

  it.each(['SHIPPING', 'IN_USE', 'RETURNING', 'DISPUTING'] as RentalStatus[])('%s cannot be cancelled (shipped)', (status) => {
    expect(previewCancel(order({ status }), 'renter', beforeStart)).toEqual({ allowed: false, reason: 'shipped' })
  })

  it.each(['COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED'] as RentalStatus[])('%s is closed', (status) => {
    expect(previewCancel(order({ status }), 'owner', beforeStart)).toEqual({ allowed: false, reason: 'closed' })
  })
})

describe('UC14 – cancel action', () => {
  it('tells the renter the fee before cancelling, then cancels with the reason', async () => {
    post.mockResolvedValue(
      envelope({ ...order({ status: 'CANCELLED' }), cancellation: { by: 'RENTER', userId: 'u', reason: 'x', fee: 24_000, cancelledAt: '' } }),
    )
    const user = userEvent.setup()
    renderWithProviders(<RentalCancelAction order={order()} role="renter" now={at('2026-11-20T05:00:00Z')} />)

    expect(screen.getByText('Huỷ bây giờ mất phí khoảng 24.000 ₫, hoàn 246.000 ₫ về ví.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Huỷ đơn thuê/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Người thuê đã thanh toán270.000 ₫')
    expect(dialog).toHaveTextContent('−24.000 ₫')
    expect(dialog).toHaveTextContent('Hoàn về ví người thuê246.000 ₫')
    expect(dialog).toHaveTextContent('được mở lại cho người khác đặt')

    await user.type(within(dialog).getByRole('textbox'), 'Gia đình đổi kế hoạch')
    await user.click(within(dialog).getByRole('button', { name: 'Huỷ đơn' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/rentals/64e000000000000000000001/cancel', { reason: 'Gia đình đổi kế hoạch' }),
    )
    expect(await screen.findByText(/Đã huỷ đơn. Hoàn 246.000 ₫ về ví người thuê, phí huỷ 24.000 ₫./)).toBeInTheDocument()
  }, 15_000)

  it('needs a reason of at least 5 characters', async () => {
    const user = userEvent.setup()
    renderWithProviders(<RentalCancelAction order={order()} role="owner" now={at('2026-11-20T05:00:00Z')} />)

    expect(screen.getByText('Người thuê được hoàn đủ 270.000 ₫.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Huỷ đơn thuê/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox'), 'abc')
    await user.click(within(dialog).getByRole('button', { name: 'Huỷ đơn' }))

    expect(await within(dialog).findByText(/ít nhất 5|tối thiểu 5|5–500|5 đến 500/)).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  }, 15_000)

  it('says an unpaid order is cancelled for free', () => {
    renderWithProviders(<RentalCancelAction order={order({ status: 'ACCEPTED' })} role="renter" now={at('2026-11-20T05:00:00Z')} />)
    expect(screen.getByText('Chưa thanh toán nên huỷ không mất phí.')).toBeInTheDocument()
  })

  it('replaces the button with an explanation once the toy is shipped', () => {
    renderWithProviders(<RentalCancelAction order={order({ status: 'SHIPPING' })} role="renter" now={at('2026-11-20T05:00:00Z')} />)
    expect(screen.queryByRole('button', { name: /Huỷ đơn thuê/ })).not.toBeInTheDocument()
    expect(screen.getByText(/Đồ chơi đã được giao nên đơn không huỷ được nữa./)).toBeInTheDocument()
  })

  it('shows nothing for a closed order or to an owner of a pending request', () => {
    // The antd <App> wrapper always renders a div, so look for the cancel block itself
    const { container, unmount } = renderWithProviders(
      <RentalCancelAction order={order({ status: 'COMPLETED' })} role="renter" now={at('2026-11-20T05:00:00Z')} />,
    )
    expect(container.querySelector('.rental-cancel')).toBeNull()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    unmount()
    const owner = renderWithProviders(<RentalCancelAction order={order({ status: 'PENDING' })} role="owner" now={at('2026-11-20T05:00:00Z')} />)
    expect(owner.container.querySelector('.rental-cancel')).toBeNull()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
