import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../../contexts/theme-provider'
import { PATHS } from '../../routes/paths'
import { renderWithProviders } from '../../test/render'
import { AccountLayout } from './account-layout'

// Menu danh mục của header gọi GET /categories: giữ request treo, test không đụng mạng
vi.mock('../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/http-client')>()),
  httpClient: { get: vi.fn(() => new Promise(() => {})), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

afterEach(() => {
  document.documentElement.classList.remove('dark')
  localStorage.clear()
})

function renderLayout() {
  return renderWithProviders(
    <ThemeProvider>
      <MemoryRouter>
        <AccountLayout activeItem="wallet">
          <h1>Ví ToyFlow</h1>
        </AccountLayout>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('Khung trang tài khoản', () => {
  it('dùng header chung của site: có tìm kiếm, đăng đồ chơi và nút đổi giao diện', async () => {
    const user = userEvent.setup()
    renderLayout()

    const header = screen.getByRole('banner')
    expect(within(header).getByRole('button', { name: 'Tìm đồ chơi' })).toBeInTheDocument()
    expect(within(header).getByRole('link', { name: 'Đăng đồ chơi' })).toBeInTheDocument()

    await user.click(within(header).getByRole('button', { name: 'Chuyển sang giao diện tối' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('toyflow-theme')).toBe('dark')
  })

  it('hàng chip chuyển trang tài khoản, đánh dấu trang đang xem', () => {
    renderLayout()

    const nav = screen.getByRole('navigation', { name: 'Tài khoản của tôi' })
    const current = within(nav).getByRole('link', { name: 'Ví' })
    expect(current).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Đơn thuê' })).toHaveAttribute('href', PATHS.myRentals)
    expect(within(nav).getByRole('link', { name: 'Đơn thuê' })).not.toHaveAttribute('aria-current')
    expect(within(nav).getByRole('link', { name: 'Quyên góp' })).toHaveAttribute('href', PATHS.myDonations)
  })

  it('nội dung trang nằm trong vùng nội dung chính của site', () => {
    renderLayout()
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Ví ToyFlow' })).toBeInTheDocument()
  })
})
