import { screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { renderWithProviders } from '../test/render'
import { DonationHistoryPage } from './donation-history-page'

// No network: the axios instance is replaced; the server never answers here.
vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

// The account sidebar (menu, sign-out, theme) is not part of this page.
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(httpClient.get).mockReturnValue(new Promise(() => {}))
})

describe('Trang Lịch sử quyên góp', () => {
  // PR #58: Admin ghi nhận tổ chức đã nhận không bắt buộc ảnh, nên không hứa "kèm ảnh nhận hàng".
  it('không nói mọi lượt hoàn tất đều kèm ảnh nhận hàng', async () => {
    const router = createMemoryRouter([{ path: PATHS.donationHistory, element: <DonationHistoryPage /> }], {
      initialEntries: [PATHS.donationHistory],
    })
    renderWithProviders(<RouterProvider router={router} />)

    expect(await screen.findByText('Đợt quyên góp đã hoàn tất')).toBeInTheDocument()
    expect(screen.getByText('Chỉ gồm các lượt đã được xác nhận là bên nhận đã nhận đồ chơi.')).toBeInTheDocument()
    expect(screen.queryByText(/ảnh nhận hàng/)).not.toBeInTheDocument()
  })
})
