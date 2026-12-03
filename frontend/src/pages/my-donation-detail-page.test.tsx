import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DonationRequestDetail } from '../features/donations/types'
import { profileQuery } from '../features/profile/profile-queries'
import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../test/render'
import { MyDonationDetailPage } from './my-donation-detail-page'

// UC27 – Donor's donation ticket: mark Shipped (tracking code) while Accepted, cancel only before
// shipping (Pending / Accepted), and nothing to do once the toy is on its way.

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
// The real uploader signs and uploads to Cloudinary; this stand-in "uploads" one photo per click.
vi.mock('../components/common', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../components/common')>()),
  ImageUploader: ({ value, onChange }: { value: unknown[]; onChange: (photos: unknown[]) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange([...value, { publicId: 'toyflow/handovers/64a000000000000000000001/p1', url: 'blob:x', format: 'jpg' }])
      }
    >
      Tải 1 ảnh
    </button>
  ),
}))

const get = vi.mocked(httpClient.get)
const post = vi.mocked(httpClient.post)

const REQUEST_ID = '64d000000000000000000001'
const DONOR = { id: '64a000000000000000000001', fullName: 'Người Tặng', avatarUrl: null }
const REQUESTER = { id: '64a000000000000000000002', fullName: 'Chị Lan', avatarUrl: null }

const ticket = (overrides: Partial<DonationRequestDetail> = {}): DonationRequestDetail => ({
  id: REQUEST_ID,
  code: 'DN2611AB',
  status: 'accepted',
  receiverType: 'USER',
  message: 'Bé nhà mình 4 tuổi rất thích.',
  deliveryMethod: 'shipping',
  decider: 'DONOR',
  handoverMethod: null,
  carrierName: null,
  trackingCode: null,
  receipt: null,
  dueAt: '2026-12-10T03:00:00.000Z',
  confirmDueAt: null,
  overdue: false,
  toy: {
    id: '64c000000000000000000001',
    title: 'Bộ xếp hình gỗ',
    imageUrl: null,
    condition: 'Tốt (70–89%)',
    ageRange: { minAge: 3, maxAge: 6 },
    status: 'hidden',
  },
  donor: DONOR,
  requester: REQUESTER,
  organization: null,
  counterpartContact: null,
  decidedAt: null,
  rejectReason: null,
  completedAt: null,
  expiredAt: null,
  expiryReason: null,
  createdAt: '2026-11-26T03:00:00.000Z',
  updatedAt: '2026-11-26T03:00:00.000Z',
  decidedBy: null,
  handovers: [],
  cancellation: null,
  history: [],
  ...overrides,
})

const envelope = (data: unknown) => ({ data: { success: true, data } })

const answer = (detail: DonationRequestDetail) =>
  get.mockImplementation(async (url) => {
    if (url === `/donation-requests/${REQUEST_ID}`) return envelope(detail)
    throw new Error(`not mocked: ${String(url)}`)
  })

const renderPage = (viewerId = DONOR.id) => {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(profileQuery.queryKey, { id: viewerId, verificationStatus: 'verified' } as never)
  const router = createMemoryRouter([{ path: PATHS.myDonation, element: <MyDonationDetailPage /> }], {
    initialEntries: [`/donations/${REQUEST_ID}`],
  })
  renderWithProviders(<RouterProvider router={router} />, queryClient)
  return { user: userEvent.setup() }
}

const shipForm = () => screen.queryByRole('region', { name: 'Cập nhật trạng thái gửi hàng' })
const cancelButton = () => screen.queryByRole('button', { name: /Huỷ phiếu quyên góp/ })

beforeEach(() => {
  get.mockReset()
  post.mockReset()
})

describe('UC27 – what the donor can do at each status', () => {
  it('Accepted: shows the ship form and the cancel button', async () => {
    answer(ticket({ status: 'accepted' }))
    renderPage()

    expect(await screen.findByRole('heading', { level: 1, name: /DN2611AB/ })).toBeInTheDocument()
    expect(document.title).toBe('Phiếu DN2611AB | ToyFlow')
    expect(shipForm()).toHaveTextContent('Chị Lan')
    expect(cancelButton()).toBeInTheDocument()
  })

  it('Pending (donor decides): shows accept / reject and the cancel button, no ship form', async () => {
    answer(ticket({ status: 'pending' }))
    renderPage()

    expect(await screen.findByRole('heading', { level: 1, name: /DN2611AB/ })).toBeInTheDocument()
    expect(shipForm()).not.toBeInTheDocument()
    expect(cancelButton()).toBeInTheDocument()
  })

  it('Pending (sent to an organization): ToyFlow decides, the donor can still cancel', async () => {
    answer(
      ticket({
        status: 'pending',
        decider: 'ADMIN',
        receiverType: 'ORGANIZATION',
        requester: null,
        organization: { id: '66a000000000000000000001', name: 'Mái ấm Hoa Hồng', status: 'active', isAccepting: true, receivingPoint: null },
      }),
    )
    renderPage()

    expect(await screen.findByText(/Yêu cầu quyên góp đã gửi tới Mái ấm Hoa Hồng/)).toBeInTheDocument()
    expect(cancelButton()).toBeInTheDocument()
  })

  it('Shipping: the toy is on its way, no ship form and no cancel', async () => {
    answer(ticket({ status: 'shipping', handoverMethod: 'carrier', trackingCode: 'GHN12345678' }))
    renderPage()

    expect(await screen.findByText(/Đồ chơi đang trên đường tới Chị Lan/)).toBeInTheDocument()
    expect(shipForm()).not.toBeInTheDocument()
    expect(cancelButton()).not.toBeInTheDocument()
  })

  it.each(['completed', 'rejected', 'cancelled', 'expired'] as const)('%s: nothing left to do', async (status) => {
    answer(ticket({ status }))
    renderPage()

    expect(await screen.findByRole('heading', { level: 1, name: /DN2611AB/ })).toBeInTheDocument()
    expect(shipForm()).not.toBeInTheDocument()
    expect(cancelButton()).not.toBeInTheDocument()
  })

  it('the receiver opening the same ticket only reads it', async () => {
    answer(ticket({ status: 'accepted' }))
    renderPage(REQUESTER.id)

    expect(await screen.findByRole('heading', { level: 1, name: /DN2611AB/ })).toBeInTheDocument()
    expect(shipForm()).not.toBeInTheDocument()
    expect(cancelButton()).not.toBeInTheDocument()
  })
})

describe('UC27 – mark Shipped and cancel', () => {
  it('marks the ticket as shipped with the tracking code and the photo', async () => {
    answer(ticket({ status: 'accepted' }))
    post.mockResolvedValueOnce(envelope(ticket({ status: 'shipping' })))
    const { user } = renderPage()

    const form = await screen.findByRole('region', { name: 'Cập nhật trạng thái gửi hàng' })
    await user.type(within(form).getByLabelText('Mã vận đơn'), 'ghn12345678')
    await user.click(within(form).getByRole('button', { name: 'Tải 1 ảnh' }))
    await user.click(within(form).getByRole('button', { name: 'Xác nhận đã gửi hàng' }))

    await waitFor(() => expect(post).toHaveBeenCalledOnce())
    expect(post).toHaveBeenCalledWith(`/donation-requests/${REQUEST_ID}/handover`, {
      handoverMethod: 'carrier',
      trackingCode: 'GHN12345678',
      photos: [{ publicId: 'toyflow/handovers/64a000000000000000000001/p1', format: 'jpg' }],
    })
    expect(await screen.findByText('Đã xác nhận gửi hàng. Bên nhận sẽ được thông báo.')).toBeInTheDocument()
  }, 15_000)

  it('cancels before shipping with an optional reason', async () => {
    answer(ticket({ status: 'accepted' }))
    post.mockResolvedValueOnce(envelope(ticket({ status: 'cancelled' })))
    const { user } = renderPage()

    await user.click(await screen.findByRole('button', { name: /Huỷ phiếu quyên góp/ }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox'), 'Đồ chơi bị hỏng')
    await user.click(within(dialog).getByRole('button', { name: 'Huỷ phiếu' }))

    await waitFor(() => expect(post).toHaveBeenCalledWith(`/donation-requests/${REQUEST_ID}/cancel`, { note: 'Đồ chơi bị hỏng' }))
    expect(await screen.findByText('Đã huỷ phiếu quyên góp.')).toBeInTheDocument()
  }, 15_000)

  it('cancels without a reason', async () => {
    answer(ticket({ status: 'pending' }))
    post.mockResolvedValueOnce(envelope(ticket({ status: 'cancelled' })))
    const { user } = renderPage()

    await user.click(await screen.findByRole('button', { name: /Huỷ phiếu quyên góp/ }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Huỷ phiếu' }))

    await waitFor(() => expect(post).toHaveBeenCalledWith(`/donation-requests/${REQUEST_ID}/cancel`, {}))
  }, 15_000)
})
