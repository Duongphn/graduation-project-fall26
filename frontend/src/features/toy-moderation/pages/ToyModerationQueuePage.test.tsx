import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { toyModerationApi } from '../api'
import type { ToyModerationListItem } from '../types'
import { ToyModerationQueuePage } from './ToyModerationQueuePage'

vi.mock('../api', () => ({ toyModerationApi: { queue: vi.fn(), counts: vi.fn(), rejectMany: vi.fn() } }))
vi.mock('../../categories/hooks', () => ({ useAdminCategoryOptions: () => ({ data: [], isLoading: false }) }))

const queue = vi.mocked(toyModerationApi.queue)

const rejected = {
  id: '64b000000000000000000001',
  title: 'Xe gỗ',
  listingType: 'rent',
  status: 'hidden',
  condition: 'good',
  ageRange: { minAge: 3, maxAge: 6 },
  priceOrRate: 20_000,
  depositPrice: 100_000,
  coverImage: null,
  imageCount: 3,
  category: null,
  owner: null,
  moderation: { submittedAt: '2026-12-01T00:00:00.000Z', rejectReason: 'Ảnh không rõ.' },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as ToyModerationListItem

const renderAt = (url: string) =>
  renderWithProviders(
    <RouterProvider router={createMemoryRouter([{ path: '*', element: <ToyModerationQueuePage /> }], { initialEntries: [url] })} />,
  )

beforeEach(() => {
  vi.clearAllMocks()
  queue.mockResolvedValue({ items: [rejected], pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false } })
  vi.mocked(toyModerationApi.counts).mockResolvedValue({ pending: 4, active: 20, hidden: 9, rejected: 7 })
})

describe('Hàng chờ duyệt tin (R03 III.7.1.1 (3)-(4), DEF-IT-15)', () => {
  it('có tab Bị từ chối kèm số đếm; mở tab thì lọc rejected và hiện lý do', async () => {
    renderAt('/')
    const tab = await screen.findByRole('tab', { name: /Bị từ chối/ })
    await waitFor(() => expect(tab).toHaveTextContent('7'))
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    expect(queue).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'pending' }))

    await userEvent.setup().click(tab)
    await waitFor(() => expect(queue).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'rejected' })))
    expect((await screen.findAllByText('Ảnh không rõ.')).length).toBeGreaterThan(0)
  })

  it('địa chỉ cũ ?status=hidden mở tab Chờ duyệt', async () => {
    renderAt('/?status=hidden')
    await waitFor(() => expect(queue).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending' })))
  })
})

describe('Từ chối nhiều tin (R03 III.7.1.1 (5), DEF-ST-123)', () => {
  const pending = ['Xe gỗ', 'Búp bê'].map((title, index) => ({
    ...rejected,
    id: `64b00000000000000000001${index}`,
    title,
    status: 'pending',
    moderation: { ...rejected.moderation, rejectReason: null },
  })) as ToyModerationListItem[]
  const pagination = { page: 1, limit: 10, totalItems: 2, totalPages: 1, hasNextPage: false, hasPrevPage: false }

  it('chọn tin thì hiện thanh thao tác, gửi một lý do chung và báo tin chưa từ chối được', async () => {
    queue.mockResolvedValue({ items: pending, pagination })
    vi.mocked(toyModerationApi.rejectMany).mockResolvedValue({
      rejected: [pending[0]!.id],
      failed: [{ id: pending[1]!.id, code: 'TOY_CHANGED', message: 'Người đăng vừa sửa tin này.' }],
    })
    const user = userEvent.setup()
    renderAt('/')

    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tin Xe gỗ' }))
    expect(screen.getByText('Đã chọn 1 tin')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Chọn tin Búp bê' }))
    // Không có duyệt hàng loạt
    expect(screen.queryByRole('button', { name: /^Duyệt/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Từ chối các tin đã chọn/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('textbox'))
    await user.paste('Ảnh không rõ')
    await user.click(within(dialog).getByRole('button', { name: 'Từ chối' }))

    await waitFor(() =>
      expect(toyModerationApi.rejectMany).toHaveBeenCalledWith(
        pending.map((toy) => ({ id: toy.id, expectedUpdatedAt: toy.updatedAt })),
        'Ảnh không rõ',
      ),
    )
    expect(await screen.findByText(/Người đăng vừa sửa tin này/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/Đã chọn/)).not.toBeInTheDocument())
  }, 20_000)

  it('tab khác Chờ duyệt không có ô chọn', async () => {
    renderAt('/?status=rejected')
    await screen.findAllByText('Xe gỗ')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
