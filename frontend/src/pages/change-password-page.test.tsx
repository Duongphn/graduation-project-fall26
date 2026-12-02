import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, AxiosHeaders } from 'axios'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { renderWithProviders } from '../test/render'
import { ChangePasswordPage } from './change-password-page'

// No network: the axios instance is replaced; each test decides what the server answers.
vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

// The account sidebar (menu, sign-out, theme) is not part of this form.
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const post = vi.mocked(httpClient.post)

const httpError = (status: number, code: string, message: string) =>
  new AxiosError(message, 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { success: false, error: { code, message } },
  })

const renderPage = () => {
  const router = createMemoryRouter([{ path: PATHS.changePassword, element: <ChangePasswordPage /> }], {
    initialEntries: [PATHS.changePassword],
  })
  renderWithProviders(<RouterProvider router={router} />)
  return userEvent.setup()
}

const fillForm = async (user: ReturnType<typeof userEvent.setup>, current: string, next: string, confirm = next) => {
  await user.type(screen.getByLabelText('Mật khẩu hiện tại'), current)
  await user.type(screen.getByLabelText('Mật khẩu mới'), next)
  await user.type(screen.getByLabelText('Nhập lại mật khẩu mới'), confirm)
  await user.click(screen.getByRole('button', { name: /Cập nhật mật khẩu/ }))
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  // Người dùng đã chọn "Ghi nhớ đăng nhập": token nằm ở localStorage
  localStorage.setItem('toyflow-access-token', 'old-access')
  localStorage.setItem('toyflow-refresh-token', 'old-refresh')
})

describe('Trang Đổi mật khẩu', () => {
  it('gửi mật khẩu hiện tại và mật khẩu mới, rồi thay token mới vào đúng chỗ đang lưu', async () => {
    post.mockResolvedValueOnce({ data: { data: { tokens: { accessToken: 'new-access', refreshToken: 'new-refresh' } } } })
    const user = renderPage()

    await fillForm(user, 'secret123', 'newpass456')

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/auth/change-password', { currentPassword: 'secret123', newPassword: 'newpass456' }),
    )
    await waitFor(() => expect(localStorage.getItem('toyflow-refresh-token')).toBe('new-refresh'))
    expect(localStorage.getItem('toyflow-access-token')).toBe('new-access')
    expect(sessionStorage.getItem('toyflow-refresh-token')).toBeNull()
    expect(await screen.findByText(/Đổi mật khẩu thành công/)).toBeInTheDocument()
    expect(screen.getByLabelText('Mật khẩu hiện tại')).toHaveValue('')
  })

  it('không gửi khi nhập lại không khớp hoặc mật khẩu mới trùng mật khẩu hiện tại', async () => {
    const user = renderPage()

    await fillForm(user, 'secret123', 'secret123', 'secret123')
    expect(await screen.findByText('Mật khẩu mới phải khác mật khẩu hiện tại')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Mật khẩu mới'))
    await user.type(screen.getByLabelText('Mật khẩu mới'), 'newpass456')
    await user.click(screen.getByRole('button', { name: /Cập nhật mật khẩu/ }))
    expect(await screen.findByText('Mật khẩu nhập lại không khớp')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('hiện lỗi của server khi mật khẩu hiện tại sai và giữ nguyên token cũ', async () => {
    post.mockRejectedValueOnce(httpError(400, 'INVALID_CURRENT_PASSWORD', 'Mật khẩu hiện tại không đúng.'))
    const user = renderPage()

    await fillForm(user, 'wrongpass1', 'newpass456')

    expect(await screen.findByText('Mật khẩu hiện tại không đúng.')).toBeInTheDocument()
    expect(localStorage.getItem('toyflow-refresh-token')).toBe('old-refresh')
  })

  it('chỉ đường cho tài khoản Google hoặc người quên mật khẩu hiện tại', () => {
    renderPage()

    expect(screen.getByRole('link', { name: 'Đặt mật khẩu qua email' })).toHaveAttribute('href', PATHS.forgotPassword)
  })
})
