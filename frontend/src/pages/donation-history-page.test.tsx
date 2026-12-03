import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CompletedDonationCard } from '../features/donations/components/completed-donation-card'
import { DonationSummaryCard } from '../features/donations/components/donation-summary-card'
import type { DonationRequest } from '../features/donations/types'
import { profileQuery } from '../features/profile/profile-queries'
import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../test/render'
import { DonationHistoryPage } from './donation-history-page'

// UC27 – Record confirmed donations on the Donor profile: the count of donations the receiver
// confirmed (COMPLETED) on "Hồ sơ của tôi", and the history page listing them.

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const get = vi.mocked(httpClient.get)

const DONOR_ID = '64a000000000000000000001'

const completedRequest = (index: number, overrides: Partial<DonationRequest> = {}): DonationRequest =>
  ({
    id: `64d00000000000000000000${index}`,
    code: `DN00${index}`,
    status: 'completed',
    receiverType: 'USER',
    message: null,
    deliveryMethod: 'shipping',
    decider: 'DONOR',
    handoverMethod: 'carrier',
    carrierName: null,
    trackingCode: null,
    receipt: null,
    dueAt: null,
    confirmDueAt: null,
    overdue: false,
    toy: {
      id: `64c00000000000000000000${index}`,
      title: `Đồ chơi đã tặng ${index}`,
      imageUrl: null,
      condition: 'Tốt (70–89%)',
      ageRange: { minAge: 3, maxAge: 6 },
      status: 'donated',
    },
    donor: { id: DONOR_ID, fullName: 'Người Tặng', avatarUrl: null },
    requester: { id: '64a000000000000000000002', fullName: 'Chị Lan', avatarUrl: null },
    organization: null,
    counterpartContact: null,
    decidedAt: null,
    rejectReason: null,
    completedAt: '2026-11-20T03:00:00.000Z',
    expiredAt: null,
    expiryReason: null,
    createdAt: '2026-11-10T03:00:00.000Z',
    updatedAt: '2026-11-20T03:00:00.000Z',
    ...overrides,
  }) as DonationRequest

const pageOf = (items: DonationRequest[], totalItems = items.length, page = 1) => ({
  data: {
    success: true,
    data: items,
    pagination: { page, limit: 10, totalItems, totalPages: Math.ceil(totalItems / 10) || 1, hasNextPage: page * 10 < totalItems, hasPrevPage: page > 1 },
  },
})

interface Answers {
  summary?: number | Error
  completed?: DonationRequest[] | Error
  completedTotal?: number
  counts?: Partial<Record<'pending' | 'accepted' | 'shipping', number>>
}

const answer = ({ summary = 0, completed = [], completedTotal, counts = {} }: Answers) =>
  get.mockImplementation(async (url, config) => {
    if (url === `/donors/${DONOR_ID}/donation-summary`) {
      if (summary instanceof Error) throw summary
      return { data: { success: true, data: { userId: DONOR_ID, completedDonations: summary } } }
    }
    if (url === '/donation-requests/incoming') {
      const { status, page } = config?.params as { status: string; page: number }
      if (status === 'completed') {
        if (completed instanceof Error) throw completed
        const total = completedTotal ?? completed.length
        return pageOf(page === 1 ? completed.slice(0, 10) : completed.slice(10), total, page)
      }
      return pageOf([], counts[status as keyof typeof counts] ?? 0)
    }
    throw new Error(`not mocked: ${String(url)}`)
  })

const incomingCalls = () =>
  get.mock.calls.filter(([url]) => url === '/donation-requests/incoming').map(([, config]) => config?.params as Record<string, unknown>)

const renderHistory = () => {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(profileQuery.queryKey, { id: DONOR_ID, fullName: 'Nguyễn Thị Tặng', verificationStatus: 'verified' } as never)
  const router = createMemoryRouter([{ path: PATHS.donationHistory, element: <DonationHistoryPage /> }], {
    initialEntries: [PATHS.donationHistory],
  })
  renderWithProviders(<RouterProvider router={router} />, queryClient)
  return { user: userEvent.setup() }
}

const statValue = (label: string) => screen.getByText(label).previousElementSibling

beforeEach(() => {
  get.mockReset()
})

describe('UC27 – donation count on "Hồ sơ của tôi"', () => {
  const renderCard = () =>
    renderWithProviders(
      <MemoryRouter>
        <DonationSummaryCard userId={DONOR_ID} />
      </MemoryRouter>,
    )

  it('shows the number of donations the receivers confirmed, with a link to the history', async () => {
    answer({ summary: 1234 })
    renderCard()

    const card = screen.getByRole('region', { name: 'Quyên góp từ thiện' })
    expect(card).toHaveTextContent('Đang tải…')
    expect(await within(card).findByText('1.234')).toBeInTheDocument()
    expect(card).toHaveTextContent('Đã trao tặng 1.234 món đồ chơi được bên nhận xác nhận.')
    expect(within(card).getByRole('link', { name: /Xem lịch sử quyên góp/ })).toHaveAttribute('href', PATHS.donationHistory)
  })

  it('shows 0 for a donor without confirmed donations', async () => {
    answer({ summary: 0 })
    renderCard()
    expect(await screen.findByText('0')).toBeInTheDocument()
  })

  it('says the count could not be loaded on error', async () => {
    answer({ summary: new Error('Network Error') })
    renderCard()
    expect(await screen.findByText('Chưa tải được số lượt quyên góp.')).toBeInTheDocument()
  })
})

describe('UC27 – donation history page', () => {
  it('shows the confirmed count, the toys on their way and the tickets waiting for the donor', async () => {
    answer({ summary: 3, completed: [completedRequest(1)], counts: { shipping: 2, pending: 1, accepted: 4 } })
    renderHistory()

    expect(await screen.findByRole('heading', { level: 1, name: 'Nguyễn Thị Tặng' })).toBeInTheDocument()
    expect(document.title).toBe('Lịch sử quyên góp | ToyFlow')
    await waitFor(() => expect(statValue('Món đồ chơi đã trao tặng')).toHaveTextContent('3'))
    expect(statValue('Đang trên đường tới bên nhận')).toHaveTextContent('2')
    // Waiting = pending + accepted
    expect(statValue('Đang chờ bạn xử lý')).toHaveTextContent('5')
  })

  it('lists only completed donations, the latest first', async () => {
    answer({ summary: 1, completed: [completedRequest(1)] })
    renderHistory()

    await screen.findByText('Đồ chơi đã tặng 1')
    expect(incomingCalls()).toContainEqual(
      expect.objectContaining({ status: 'completed', page: 1, sortBy: 'updatedAt', sortOrder: 'desc' }),
    )
  })

  it('shows each confirmed donation with its code, receiver, toy and a link to its journey', async () => {
    answer({ summary: 1, completed: [completedRequest(1)] })
    renderHistory()

    const card = (await screen.findByRole('heading', { level: 3, name: 'DN001' })).closest('article') as HTMLElement
    expect(card).toHaveTextContent('Chị Lan')
    expect(card).toHaveTextContent('Đồ chơi đã tặng 1')
    expect(card).toHaveTextContent('Tốt (70–89%)')
    expect(card).toHaveTextContent(/3.6 tuổi/)
    expect(card).toHaveTextContent('Hoàn tất')
    expect(within(card).getByRole('link', { name: /Chi tiết hành trình/ })).toHaveAttribute(
      'href',
      '/donations/64d000000000000000000001',
    )
  })

  it('invites a first donation when none is confirmed yet', async () => {
    answer({ summary: 0, completed: [] })
    renderHistory()

    expect(await screen.findByText('Chưa có lượt quyên góp nào được xác nhận.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Tạo phiếu quyên góp đầu tiên' })).toHaveAttribute('href', PATHS.newDonation)
  })

  it('shows the error with a retry', async () => {
    answer({ summary: 0, completed: new Error('Network Error') })
    const { user } = renderHistory()

    const retry = await screen.findByRole('button', { name: /Thử lại/ }, { timeout: 5_000 })
    answer({ summary: 1, completed: [completedRequest(1)] })
    await user.click(retry)
    expect(await screen.findByText('Đồ chơi đã tặng 1')).toBeInTheDocument()
  })

  it('loads more confirmed donations 10 at a time', async () => {
    const all = Array.from({ length: 12 }, (_, index) => completedRequest(index + 1, { id: `64d0000000000000000000${String(index + 10)}`, code: `DN${index + 1}` }))
    answer({ summary: 12, completed: all })
    const { user } = renderHistory()

    await screen.findByText('Đồ chơi đã tặng 1')
    expect(screen.getAllByRole('article')).toHaveLength(10)
    await user.click(screen.getByRole('button', { name: /Xem thêm 2 lượt quyên góp/ }))

    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(12))
    expect(incomingCalls()).toContainEqual(expect.objectContaining({ status: 'completed', page: 2 }))
    expect(screen.queryByRole('button', { name: /Xem thêm/ })).not.toBeInTheDocument()
  })
})

describe('UC27 – one confirmed donation card', () => {
  const renderCard = (request: DonationRequest) =>
    render(
      <MemoryRouter>
        <CompletedDonationCard request={request} />
      </MemoryRouter>,
    )

  it('names the organization when the donation went to one', () => {
    renderCard(
      completedRequest(1, {
        receiverType: 'ORGANIZATION',
        requester: null,
        organization: { id: '66a000000000000000000001', name: 'Mái ấm Hoa Hồng', status: 'active', isAccepting: true, receivingPoint: null },
      }),
    )
    expect(screen.getByRole('article')).toHaveTextContent('Mái ấm Hoa Hồng')
  })

  it('still records the donation when the toy listing was deleted', () => {
    renderCard(completedRequest(1, { toy: null }))
    expect(screen.getByText('Đồ chơi không còn tồn tại')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows the photo of the toy when there is one', () => {
    renderCard(completedRequest(1, { toy: { ...completedRequest(1).toy!, imageUrl: 'https://img.test/toy.jpg' } }))
    expect(screen.getByRole('img', { name: 'Đồ chơi đã tặng 1' })).toHaveAttribute('src', 'https://img.test/toy.jpg')
  })
})
