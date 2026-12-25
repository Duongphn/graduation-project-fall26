import { useQuery } from '@tanstack/react-query'
import { Alert, App, Spin } from 'antd'
import { useCallback, useEffect } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  exchangeGoogleLoginCode,
  GOOGLE_OTP_RESEND_SECONDS,
  resendGoogleOtp,
  verifyGoogleOtp,
  type AuthSession,
} from '../features/auth/auth-api'
import { AuthLayout } from '../features/auth/components/auth-layout'
import { LoginForm } from '../features/auth/components/login-form'
import { OtpVerificationForm } from '../features/auth/components/otp-verification-form'
import { ADMIN_ROOT, PATHS } from '../routes/paths'
import { getApiErrorMessage, SESSION_ENDED_REASON } from '../services/http-client'
import { queryClient } from '../services/query-client'
import { getCurrentRole } from '../services/current-role'
import { saveSession } from '../services/token-storage'
import { maskEmail } from '../utils/mask-contact'

/** State các trang khác có thể truyền khi điều hướng tới trang đăng nhập */
export interface LoginPageState {
  from?: string
}

/** Mã lỗi backend gắn vào `?error=` khi chuyển hướng về sau bước đăng nhập Google */
const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  no_code: 'Bạn đã huỷ đăng nhập Google hoặc Google không trả về mã xác thực.',
  no_id_token: 'Google không trả về thông tin tài khoản. Vui lòng thử lại.',
  GOOGLE_EMAIL_UNVERIFIED: 'Email Google của bạn chưa được xác minh.',
  USER_INACTIVE: 'Tài khoản của bạn đã bị khóa hoặc ngừng hoạt động.',
  USER_LOCKED: 'Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
  MAIL_SEND_FAILED: 'Không thể gửi mã xác minh tới Gmail của bạn. Vui lòng thử lại sau.',
  google_auth_failed: 'Đăng nhập Google thất bại. Vui lòng thử lại sau.',
}

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { message } = App.useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const state = location.state as LoginPageState | null
  // Chưa có trang chủ (`/` đang quay về /login) nên mặc định đưa vào trang hồ sơ
  // ?redirect= comes from the /admin guard; only same-site paths are accepted.
  const redirectParam = searchParams.get('redirect')
  const safeRedirect = redirectParam?.startsWith('/') && !redirectParam.startsWith('//') ? redirectParam : null
  // R03 III.1.2.1 (8): with no page that asked for sign-in, a User lands on the home page
  const redirectTo = state?.from ?? safeRedirect ?? PATHS.home

  // Sau khi Google xác thực, backend chuyển về một trong hai dạng:
  // - Gmail đã đăng ký:  /login?googleCode=...                   → đổi mã lấy phiên, vào thẳng
  // - Gmail chưa đăng ký: /login?step=otp&tempToken=...&email=... → nhập OTP để tạo tài khoản
  const googleCode = searchParams.get('googleCode')
  const googleTempToken = searchParams.get('step') === 'otp' ? searchParams.get('tempToken') : null
  const googleEmail = searchParams.get('email') ?? ''
  const googleErrorCode = searchParams.get('error')
  const googleError = googleErrorCode && (GOOGLE_ERROR_MESSAGES[googleErrorCode] ?? GOOGLE_ERROR_MESSAGES.google_auth_failed)

  // R03 V.2 MSG58: bị đưa về đây vì phiên đã kết thúc (refresh token bị thu hồi/hết hạn)
  const sessionEnded = searchParams.get('reason') === SESSION_ENDED_REASON
  useEffect(() => {
    // key cố định: StrictMode chạy effect hai lần vẫn chỉ một thông báo
    if (sessionEnded) message.warning({ key: 'session-ended', content: 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.' })
  }, [sessionEnded, message])

  // useQuery thay vì gọi trong useEffect: StrictMode mount 2 lần sẽ không gửi trùng (mã chỉ dùng được một lần)
  const googleExchange = useQuery({
    queryKey: ['google-login-exchange', googleCode],
    queryFn: () => exchangeGoogleLoginCode(googleCode!),
    enabled: !!googleCode,
    retry: false,
    staleTime: Infinity,
  })

  const completeLogin = useCallback(
    ({ tokens, user }: AuthSession, rememberMe: boolean) => {
      // Lưu kèm id/tên người dùng: các trang dựa vào đó để biết ai là người bán/chủ tin (DEF-ST-82)
      saveSession({ ...tokens, user }, rememberMe)
      // Bỏ dữ liệu/lỗi 401 đã cache trước khi đăng nhập để trang đích tải lại bằng token mới
      queryClient.clear()
      const target = getCurrentRole() === 'ADMIN' && !redirectTo.startsWith(ADMIN_ROOT) ? ADMIN_ROOT : redirectTo
      navigate(target, { replace: true })
    },
    [navigate, redirectTo],
  )

  useEffect(() => {
    if (googleExchange.data) completeLogin(googleExchange.data, true)
  }, [googleExchange.data, completeLogin])

  if (googleCode && !googleExchange.isError) {
    return (
      <AuthLayout pageTitle="Đăng nhập" brand={{ eyebrow: 'Chào mừng bạn quay lại', lead: 'Đang hoàn tất đăng nhập bằng Google...' }}>
        <div className="flex flex-col items-center gap-4 py-16" role="status">
          <Spin size="large" />
          <p className="text-slate-500 dark:text-slate-400">Đang đăng nhập bằng Google...</p>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      pageTitle="Đăng nhập"
      brand={{
        eyebrow: 'Chào mừng bạn quay lại',
        lead: 'Đăng nhập để thuê đồ, theo dõi đơn hàng, ví và tiền cọc của bạn.',
      }}
    >
      <header className="auth-panel__header">
        <h2 className="auth-panel__title">Đăng nhập</h2>
        <p className="auth-panel__subtitle">
          Chưa có tài khoản?{' '}
          <Link to={PATHS.register} className="text-link">
            Đăng ký miễn phí
          </Link>
        </p>
      </header>

      {googleTempToken ? (
        <OtpVerificationForm
          destination={maskEmail(googleEmail)}
          hint="Gmail này chưa có tài khoản ToyFlow. Nhập mã vừa gửi tới Gmail để tạo tài khoản."
          resendAfterSeconds={GOOGLE_OTP_RESEND_SECONDS}
          verify={(otpCode) => verifyGoogleOtp({ tempToken: googleTempToken, otpCode })}
          resend={() => resendGoogleOtp(googleTempToken)}
          onVerified={(session) => completeLogin(session, true)}
          submitLabel="Xác minh và tạo tài khoản"
          backLabel="Đăng nhập cách khác"
          onBack={() => setSearchParams({}, { replace: true })}
        />
      ) : (
        <>
          {googleError && <Alert type="error" showIcon title={googleError} className="auth-form__alert" />}

          {googleExchange.isError && (
            <Alert type="error" showIcon title={getApiErrorMessage(googleExchange.error)} className="auth-form__alert" />
          )}

          <LoginForm onSuccess={(session, rememberMe) => completeLogin(session, rememberMe)} />
        </>
      )}
    </AuthLayout>
  )
}
