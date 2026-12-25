import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../../contexts/theme-provider'
import { OtpVerificationForm } from './components/otp-verification-form'
import { savePendingRegistration } from './pending-registration'
import { LoginPage } from '../../pages/login-page'
import { RegisterPage } from '../../pages/register-page'
import { PATHS } from '../../routes/paths'
import { httpClient } from '../../services/http-client'
import { getAccessToken, getStoredUser } from '../../services/token-storage'
import { renderWithProviders } from '../../test/render'

// No network: each test decides what the server answers.
vi.mock('../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn(), defaults: { baseURL: '/api/v1' } },
}))

const post = vi.mocked(httpClient.post)
const ok = <T,>(data: T) => ({ data: { success: true, data } }) as never

const EMAIL = 'moi@example.com'
const SESSION = {
  user: { id: 'u1', email: EMAIL, fullName: 'Nguyễn Văn Mới', role: 'USER' },
  // Token USER (payload {"role":"USER"}) — chỉ dùng để đọc vai trò khi điều hướng
  tokens: { accessToken: 'h.eyJyb2xlIjoiVVNFUiJ9.s', refreshToken: 'refresh-1' },
}

/** Trang auth trong router nhỏ: `/` là trang chủ giả để biết đã chuyển tới đâu */
const renderAt = (element: ReactElement, path: string, url = path) => {
  const router = createMemoryRouter(
    [
      { path, element },
      { path: PATHS.home, element: <p>Trang chủ</p> },
      ...(path === PATHS.login ? [] : [{ path: PATHS.login, element: <p>Trang đăng nhập</p> }]),
    ],
    { initialEntries: [url] },
  )
  renderWithProviders(
    <ThemeProvider>
      <RouterProvider router={router} />
    </ThemeProvider>,
  )
  return router
}

const fillRegisterForm = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn Mới')
  await user.type(screen.getByLabelText('Số điện thoại'), '0912345670')
  await user.type(screen.getByLabelText('Email'), EMAIL)
  await user.type(screen.getByLabelText('Mật khẩu'), 'Test@1234')
  await user.type(screen.getByLabelText('Nhập lại mật khẩu'), 'Test@1234')
  await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByRole('button', { name: /Tiếp tục/ }))
}

const otpBoxes = () => screen.getAllByRole('textbox').filter((box) => box.closest('.otp-input'))
const findOtpBox = async (index: number) => {
  await screen.findByText('Mã xác minh')
  return otpBoxes()[index]
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

describe('Đăng ký xong được đăng nhập và mở trang chủ (R03 UC01 bước 5)', () => {
  it('lưu phiên và chuyển về trang chủ, không về trang đăng nhập', async () => {
    const user = userEvent.setup()
    post.mockImplementation(async (url: string) => {
      if (url === '/auth/register') return ok({ email: EMAIL, resendAfterSeconds: 60 })
      if (url === '/auth/register/verify-otp') return ok(SESSION)
      throw new Error(`unexpected ${url}`)
    })
    const router = renderAt(<RegisterPage />, PATHS.register)

    await fillRegisterForm(user)
    // Đủ 6 số thì tự gửi mã, không cần bấm nút
    await user.type(await findOtpBox(0), '123456')

    expect(await screen.findByText('Trang chủ')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(PATHS.home)
    expect(post).toHaveBeenCalledWith('/auth/register/verify-otp', { email: EMAIL, otpCode: '123456' })
    await waitFor(() => expect(getAccessToken()).toBe(SESSION.tokens.accessToken))
    // DEF-ST-82: lưu cả người dùng để các trang biết ai là người bán/chủ tin
    expect(getStoredUser()).toEqual({ id: 'u1', fullName: 'Nguyễn Văn Mới' })
  })
})

describe('Đăng ký: email hoặc số điện thoại đã dùng báo ngay dưới ô (DEF-ST-74, MSG06, MSG07)', () => {
  const failWith = (status: number, code: string, message: string) =>
    post.mockRejectedValue(
      Object.assign(new Error('x'), { isAxiosError: true, response: { status, data: { success: false, error: { code, message } } } }),
    )

  it.each([
    ['EMAIL_EXISTS', 'Email', 'Email này đã được sử dụng. Vui lòng chọn email khác.'],
    ['PHONE_EXISTS', 'Số điện thoại', 'Số điện thoại này đã được sử dụng.'],
  ])('%s: lỗi ở ô %s, không có banner, giữ dữ liệu, sửa ô thì hết lỗi', async (code, label, message) => {
    const user = userEvent.setup()
    failWith(409, code, message)
    renderAt(<RegisterPage />, PATHS.register)
    await fillRegisterForm(user)

    const input = screen.getByLabelText(label)
    await waitFor(() => expect(input).toHaveAccessibleDescription(message))
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getAllByText(message)).toHaveLength(1)
    expect(screen.getByLabelText('Họ và tên')).toHaveValue('Nguyễn Văn Mới')

    // Sửa rồi gửi lại được
    post.mockResolvedValue(ok({ email: EMAIL, resendAfterSeconds: 60 }))
    await user.clear(input)
    await user.type(input, label === 'Email' ? 'khac@example.com' : '0912345679')
    await waitFor(() => expect(screen.queryByText(message)).toBeNull())
    await user.click(screen.getByRole('button', { name: /Tiếp tục/ }))
    expect(await screen.findByText('Mã xác minh')).toBeInTheDocument()
  })

  it('lỗi khác vẫn hiện ở banner', async () => {
    const user = userEvent.setup()
    failWith(429, 'OTP_HOURLY_LIMIT', 'Bạn đã yêu cầu quá 5 mã xác minh trong một giờ.')
    renderAt(<RegisterPage />, PATHS.register)
    await fillRegisterForm(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('quá 5 mã')
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'false')
  })
})

describe('Đăng nhập lưu kèm người dùng (DEF-ST-82)', () => {
  it('email/mật khẩu: lưu token và id/tên người dùng', async () => {
    const user = userEvent.setup()
    post.mockImplementation(async (url: string) => {
      if (url === '/auth/login') return ok(SESSION)
      throw new Error(`unexpected ${url}`)
    })
    const router = renderAt(<LoginPage />, PATHS.login)

    await user.type(await screen.findByLabelText('Số điện thoại hoặc email'), EMAIL)
    await user.type(screen.getByLabelText('Mật khẩu'), 'Test@1234')
    await user.click(screen.getByRole('button', { name: /Đăng nhập/ }))

    await waitFor(() => expect(router.state.location.pathname).toBe(PATHS.home))
    expect(getAccessToken()).toBe(SESSION.tokens.accessToken)
    expect(getStoredUser()).toEqual({ id: 'u1', fullName: 'Nguyễn Văn Mới' })
  })

  it('Google (Gmail đã đăng ký): đổi googleCode rồi lưu kèm người dùng', async () => {
    post.mockImplementation(async (url: string) => {
      if (url === '/auth/google/exchange') return ok(SESSION)
      throw new Error(`unexpected ${url}`)
    })
    const router = renderAt(<LoginPage />, PATHS.login, `${PATHS.login}?googleCode=abc`)

    await waitFor(() => expect(router.state.location.pathname).toBe(PATHS.home))
    expect(getStoredUser()).toEqual({ id: 'u1', fullName: 'Nguyễn Văn Mới' })
  })

  it('Google (Gmail mới): nhập OTP xong lưu kèm người dùng', async () => {
    const user = userEvent.setup()
    post.mockImplementation(async (url: string) => {
      if (url === '/auth/google/verify-otp') return ok(SESSION)
      throw new Error(`unexpected ${url}`)
    })
    const router = renderAt(<LoginPage />, PATHS.login, `${PATHS.login}?step=otp&tempToken=t1&email=${EMAIL}`)

    await user.type(await findOtpBox(0), '123456')

    await waitFor(() => expect(router.state.location.pathname).toBe(PATHS.home))
    expect(getStoredUser()).toEqual({ id: 'u1', fullName: 'Nguyễn Văn Mới' })
  })
})

describe('Màn nhập OTP theo R03 III.1.1.1 (12)–(14)', () => {
  const renderOtp = (verify: (otp: string) => Promise<unknown>) =>
    renderWithProviders(
      <OtpVerificationForm
        destination="mo***@example.com"
        resendAfterSeconds={60}
        verify={verify}
        resend={async () => ({ resendAfterSeconds: 60 })}
        onVerified={vi.fn()}
        submitLabel="Xác minh và tạo tài khoản"
        backLabel="Sửa thông tin đăng ký"
        onBack={vi.fn()}
      />,
    )

  it('nút xác minh tắt khi chưa đủ 6 số; đủ 6 số thì tự gửi mã', async () => {
    const user = userEvent.setup()
    const verify = vi.fn(async () => ({}))
    renderOtp(verify)

    const submit = screen.getByRole('button', { name: 'Xác minh và tạo tài khoản' })
    expect(submit).toBeDisabled()
    await user.type(otpBoxes()[0], '12345')
    expect(submit).toBeDisabled()
    expect(verify).not.toHaveBeenCalled()

    await user.type(otpBoxes()[5], '6')
    await waitFor(() => expect(verify).toHaveBeenCalledWith('123456'))
    expect(verify).toHaveBeenCalledTimes(1)
  })

  it('mã sai: báo lỗi ngay dưới ô và xoá các ô để nhập lại', async () => {
    const user = userEvent.setup()
    const verify = vi.fn(async () => {
      throw Object.assign(new Error('bad'), {
        isAxiosError: true,
        response: { status: 400, data: { success: false, error: { code: 'INVALID_OTP', message: 'Mã OTP không chính xác hoặc đã hết hạn.' } } },
      })
    })
    renderOtp(verify)

    await user.type(otpBoxes()[0], '111111')
    expect(await screen.findByText('Mã OTP không chính xác hoặc đã hết hạn.')).toBeInTheDocument()
    await waitFor(() => otpBoxes().forEach((box) => expect(box).toHaveValue('')))
    expect(screen.getByRole('button', { name: 'Xác minh và tạo tài khoản' })).toBeDisabled()
  })

  it.each([
    [' 123456 '],
    ['123456\n'],
    ['123 456'],
    ['1 2 3 4 5 6'],
    ['\t123456\u00a0'],
    ['Mã: 123456'],
    ['1234567'],
  ])('dán %j điền đủ 6 ô và gửi mã một lần (DEF-ST-05)', async (text) => {
    const user = userEvent.setup()
    const verify = vi.fn(() => new Promise<unknown>(() => {}))
    renderOtp(verify)

    await user.click(otpBoxes()[0])
    await user.paste(text)
    await waitFor(() => expect(verify).toHaveBeenCalledWith('123456'))
    expect(verify).toHaveBeenCalledTimes(1)
    expect(otpBoxes().map((box) => (box as HTMLInputElement).value).join('')).toBe('123456')
  })

  it('dán chưa đủ 6 số thì không gửi', async () => {
    const user = userEvent.setup()
    const verify = vi.fn(async () => ({}))
    renderOtp(verify)
    await user.click(otpBoxes()[0])
    await user.paste('12345')
    expect(verify).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Xác minh và tạo tài khoản' })).toBeDisabled()
  })

  it('đếm ngược hạn mã 5 phút', () => {
    vi.useFakeTimers()
    try {
      renderOtp(vi.fn())
      expect(screen.getByRole('timer')).toHaveTextContent('Mã hết hạn sau 5:00')
      // Mỗi giây một lần cập nhật (setTimeout nối tiếp)
      for (let second = 0; second < 61; second++) act(() => vi.advanceTimersByTime(1000))
      expect(screen.getByRole('timer')).toHaveTextContent('Mã hết hạn sau 3:59')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Tải lại trang ở bước nhập OTP vẫn ở bước OTP', () => {
  it('mở lại /register hiện bước 2 với email đã che; quay lại bước 1 giữ thông tin, không giữ mật khẩu', async () => {
    const user = userEvent.setup()
    savePendingRegistration(
      { email: EMAIL, resendAfterSeconds: 60 },
      { fullName: 'Nguyễn Văn Mới', phone: '0912345670', email: EMAIL, password: 'Test@1234', confirmPassword: 'Test@1234', acceptTerms: true },
    )
    expect(sessionStorage.getItem('toyflow-pending-registration')).not.toContain('Test@1234')

    renderAt(<RegisterPage />, PATHS.register)

    const notice = await screen.findByText(/đã được gửi tới/)
    expect(within(notice).getByText('mo***@example.com')).toBeInTheDocument()
    expect(screen.getByRole('timer')).toHaveTextContent(/Mã hết hạn sau [45]:\d\d/)

    await user.click(screen.getByRole('button', { name: /Sửa thông tin đăng ký/ }))
    expect(screen.getByLabelText('Họ và tên')).toHaveValue('Nguyễn Văn Mới')
    expect(screen.getByLabelText('Email')).toHaveValue(EMAIL)
    expect(screen.getByLabelText('Mật khẩu')).toHaveValue('')
    expect(sessionStorage.getItem('toyflow-pending-registration')).toBeNull()
  })
})

describe('Phiên đã kết thúc (R03 V.2 MSG58)', () => {
  it('bị đưa về /login vì phiên bị thu hồi thì báo "Phiên đăng nhập đã kết thúc"', async () => {
    renderAt(<LoginPage />, PATHS.login, `${PATHS.login}?redirect=%2Fprofile&reason=session-ended`)
    expect(await screen.findByText('Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')).toBeInTheDocument()
  })

  it('mở /login bình thường thì không báo', async () => {
    renderAt(<LoginPage />, PATHS.login)
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument()
    expect(screen.queryByText('Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.')).toBeNull()
  })
})

describe('Trang đăng nhập: đổi giao diện không làm hiện lỗi', () => {
  it('ô đầu tự focus, bấm nút đổi giao diện không báo "Vui lòng nhập…"; bấm Đăng nhập mới kiểm tra', async () => {
    const user = userEvent.setup()
    renderAt(<LoginPage />, PATHS.login)

    expect(await screen.findByLabelText('Số điện thoại hoặc email')).toHaveFocus()
    await user.click(screen.getByRole('button', { name: /Chuyển sang giao diện/ }))
    // Kiểm tra của react-hook-form chạy bất đồng bộ: chờ một nhịp rồi mới khẳng định không có lỗi
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
    expect(screen.queryByText('Vui lòng nhập số điện thoại hoặc email')).toBeNull()

    await user.click(screen.getByRole('button', { name: /Đăng nhập/ }))
    expect(await screen.findByText('Vui lòng nhập số điện thoại hoặc email')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()

    // Sau lần bấm đầu, lỗi cập nhật khi gõ
    await user.type(screen.getByLabelText('Số điện thoại hoặc email'), 'an@example.com')
    expect(screen.queryByText('Vui lòng nhập số điện thoại hoặc email')).toBeNull()
  })
})
