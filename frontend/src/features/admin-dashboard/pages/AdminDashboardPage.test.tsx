import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { adminPaths } from '../../../routes/paths'
import { ApiError } from '../../../services/api-error'
import { createTestQueryClient, renderWithProviders } from '../../../test/render'
import { adminDashboardApi } from '../api'
import type { AdminDashboardSummary } from '../types'
import { AdminDashboardPage } from './AdminDashboardPage'

const summary = (overrides: Partial<AdminDashboardSummary> = {}): AdminDashboardSummary => ({
  pendingToys: 3,
  pendingIdentityVerifications: 2,
  openDisputes: 1,
  pendingViolationReports: 4,
  pendingWithdrawals: 5,
  ...overrides,
})

const renderDashboard = (queryClient = createTestQueryClient()) => {
  const router = createMemoryRouter(
    [
      { path: adminPaths.dashboard, element: <AdminDashboardPage /> },
      { path: `${adminPaths.dashboard}/*`, element: <p>Trang danh sách</p> },
    ],
    { initialEntries: [adminPaths.dashboard] },
  )
  renderWithProviders(<RouterProvider router={router} />, queryClient)
  return { router, user: userEvent.setup() }
}

describe('AdminDashboardPage', () => {
  afterEach(() => vi.restoreAllMocks())

  it('hiển thị số việc đang chờ trên từng ô', async () => {
    vi.spyOn(adminDashboardApi, 'summary').mockResolvedValue(summary())
    renderDashboard()

    expect(await screen.findByRole('link', { name: 'Tin đăng chờ duyệt: 3' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Xác minh danh tính chờ duyệt: 2' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Khiếu nại đang mở: 1' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Báo cáo vi phạm mới: 4' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Lệnh rút tiền chờ chuyển khoản: 5' })).toBeInTheDocument()
    expect(screen.getByText('Tin đăng chờ duyệt')).toBeInTheDocument()
  })

  it('mỗi ô mở đúng danh sách, lọc sẵn đúng tab đã đếm', async () => {
    vi.spyOn(adminDashboardApi, 'summary').mockResolvedValue(summary())
    const { router, user } = renderDashboard()

    const expected: Array<[RegExp, string]> = [
      [/^Tin đăng chờ duyệt/, `${adminPaths.toys}?status=pending`],
      [/^Xác minh danh tính chờ duyệt/, `${adminPaths.identityVerifications}?status=pending`],
      [/^Khiếu nại đang mở/, `${adminPaths.disputes}?status=open`],
      [/^Báo cáo vi phạm mới/, `${adminPaths.violationReports}?status=pending`],
      [/^Lệnh rút tiền chờ chuyển khoản/, `${adminPaths.withdrawals}?status=pending`],
    ]
    for (const [name, href] of expected) {
      expect(await screen.findByRole('link', { name })).toHaveAttribute('href', href)
    }

    await user.click(screen.getByRole('link', { name: /^Khiếu nại đang mở/ }))
    expect(await screen.findByText('Trang danh sách')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(adminPaths.disputes)
    expect(router.state.location.search).toBe('?status=open')
  })

  it('tải lại số mới mỗi lần mở trang, kể cả khi đã có dữ liệu trong bộ nhớ đệm', async () => {
    const queryClient = createTestQueryClient()
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 60_000 } })
    const api = vi
      .spyOn(adminDashboardApi, 'summary')
      .mockResolvedValueOnce(summary({ pendingToys: 3 }))
      .mockResolvedValueOnce(summary({ pendingToys: 7 }))

    const first = renderDashboard(queryClient)
    expect(await screen.findByRole('link', { name: 'Tin đăng chờ duyệt: 3' })).toBeInTheDocument()

    await first.user.click(screen.getByRole('link', { name: /^Tin đăng chờ duyệt/ }))
    await screen.findByText('Trang danh sách')
    await first.router.navigate(adminPaths.dashboard)

    expect(await screen.findByRole('link', { name: 'Tin đăng chờ duyệt: 7' })).toBeInTheDocument()
    expect(api).toHaveBeenCalledTimes(2)
  })

  it('nút Tải lại đọc lại số đếm', async () => {
    const api = vi
      .spyOn(adminDashboardApi, 'summary')
      .mockResolvedValueOnce(summary({ openDisputes: 1 }))
      .mockResolvedValueOnce(summary({ openDisputes: 0 }))
    const { user } = renderDashboard()

    expect(await screen.findByRole('link', { name: 'Khiếu nại đang mở: 1' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Tải lại/ }))
    expect(await screen.findByRole('link', { name: 'Khiếu nại đang mở: 0' })).toBeInTheDocument()
    expect(api).toHaveBeenCalledTimes(2)
  })

  it('báo lỗi và cho thử lại khi không tải được', async () => {
    const api = vi
      .spyOn(adminDashboardApi, 'summary')
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Máy chủ đang bận.'))
      .mockResolvedValueOnce(summary())
    const { user } = renderDashboard()

    expect(await screen.findByText('Máy chủ đang bận.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Tin đăng chờ duyệt/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('link', { name: 'Tin đăng chờ duyệt: 3' })).toBeInTheDocument()
  })
})
