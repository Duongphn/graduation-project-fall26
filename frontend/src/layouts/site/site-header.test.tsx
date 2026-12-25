import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../../contexts/theme-provider'
import { PATHS } from '../../routes/paths'
import { httpClient } from '../../services/http-client'
import { saveSession, updateStoredUser } from '../../services/token-storage'
import { renderWithProviders } from '../../test/render'
import { SiteHeader } from './site-header'

// No network: the category menu (drawer) asks for categories.
vi.mock('../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const renderHeaderAt = (url: string) => {
  const router = createMemoryRouter([{ path: '*', element: <SiteHeader /> }], { initialEntries: [url] })
  renderWithProviders(
    <ThemeProvider>
      <RouterProvider router={router} />
    </ThemeProvider>,
  )
  return within(screen.getByRole('navigation', { name: 'Điều hướng chính' }))
}

const isCurrent = (nav: ReturnType<typeof renderHeaderAt>, name: string) =>
  nav.getByRole('link', { name }).getAttribute('aria-current') === 'page'

beforeEach(() => {
  vi.mocked(httpClient.get).mockResolvedValue({ data: { success: true, data: [] } } as never)
  localStorage.clear()
})

describe('Mục đang chọn ở menu header', () => {
  it('trang chủ: không mục nào sáng, kể cả "Quyên góp"', () => {
    const nav = renderHeaderAt('/')
    expect(isCurrent(nav, 'Quyên góp')).toBe(false)
    expect(nav.getByRole('link', { name: 'Quyên góp' })).not.toHaveClass('is-active')
    expect(isCurrent(nav, 'Thuê đồ chơi')).toBe(false)
  })

  it('"Quyên góp" chỉ sáng khi đang ở mục Đồ chơi quyên góp (/#do-choi-quyen-gop)', () => {
    const nav = renderHeaderAt('/#do-choi-quyen-gop')
    expect(isCurrent(nav, 'Quyên góp')).toBe(true)
  })

  it('"Thuê đồ chơi" và "Mua lại" trỏ tới mục trên trang chủ, chỉ mục đang xem sáng', () => {
    const nav = renderHeaderAt('/#do-choi-mua-lai')
    expect(nav.getByRole('link', { name: 'Thuê đồ chơi' })).toHaveAttribute('href', PATHS.rentToys)
    expect(nav.getByRole('link', { name: 'Mua lại' })).toHaveAttribute('href', PATHS.resaleToys)
    expect(isCurrent(nav, 'Mua lại')).toBe(true)
    expect(isCurrent(nav, 'Thuê đồ chơi')).toBe(false)
    expect(isCurrent(nav, 'Quyên góp')).toBe(false)
  })
})

describe('Nút trên header khi đã đăng nhập', () => {
  const AVATAR = 'https://res.cloudinary.com/demo/image/upload/v1/avatar.jpg'
  const signIn = (avatar?: string) =>
    saveSession({ accessToken: 'h.eyJyb2xlIjoiVVNFUiJ9.s', user: { id: 'u1', fullName: 'An', avatar } }, true)
  const accountImage = () => screen.getByRole('button', { name: 'Tài khoản của tôi' }).querySelector('img')

  it('có link thẳng tới đơn (DEF-ST-18, R03 IV.2.1); khách không thấy', () => {
    renderHeaderAt('/')
    expect(screen.queryByRole('link', { name: 'Đơn của tôi' })).toBeNull()
    act(() => signIn())
    expect(screen.getByRole('link', { name: 'Đơn của tôi' })).toHaveAttribute('href', PATHS.myRentals)
  })

  it('nút tài khoản hiện ảnh đại diện, đổi ảnh thì cập nhật ngay (DEF-ST-75)', () => {
    signIn(AVATAR)
    renderHeaderAt('/')
    expect(accountImage()?.getAttribute('src')).toContain('v1/avatar.jpg')

    act(() => updateStoredUser({ avatar: 'https://example.com/moi.png' }))
    expect(accountImage()).toHaveAttribute('src', 'https://example.com/moi.png')
  })

  it('chưa có ảnh hoặc ảnh lỗi thì hiện biểu tượng người', () => {
    signIn()
    renderHeaderAt('/')
    expect(accountImage()).toBeNull()

    act(() => updateStoredUser({ avatar: 'https://example.com/hong.png' }))
    fireEvent.error(accountImage()!)
    expect(accountImage()).toBeNull()
  })

  it('hồ sơ của tài khoản khác không ghi đè người đang đăng nhập', () => {
    signIn(AVATAR)
    renderHeaderAt('/')
    act(() => updateStoredUser({ id: 'u2', fullName: 'Bình', avatar: 'https://example.com/binh.png' }))
    expect(accountImage()?.getAttribute('src')).toContain('v1/avatar.jpg')
  })
})

describe('Menu ☰ (màn hẹp không có menu chính ở header)', () => {
  it('có Quyên góp và Tổ chức từ thiện cùng các mục chính, ngoài danh mục đồ chơi', async () => {
    renderHeaderAt('/')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Mở menu danh mục' }))

    const menu = within(await screen.findByRole('navigation', { name: 'Khám phá' }))
    expect(menu.getByRole('link', { name: 'Quyên góp' })).toHaveAttribute('href', PATHS.donations)
    expect(menu.getByRole('link', { name: 'Tổ chức từ thiện' })).toHaveAttribute('href', PATHS.charityOrganizations)
    expect(menu.getByRole('link', { name: 'Thuê đồ chơi' })).toHaveAttribute('href', PATHS.rentToys)
    expect(menu.getByRole('link', { name: 'Mua lại' })).toHaveAttribute('href', PATHS.resaleToys)
    expect(screen.getByRole('navigation', { name: 'Danh mục đồ chơi' })).toBeInTheDocument()
  })
})
