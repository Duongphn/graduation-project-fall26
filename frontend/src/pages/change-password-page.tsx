import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input } from 'antd'
import { Check, ChevronRight, CircleCheck, Home, LogOut, MailCheck, MonitorSmartphone, ShieldCheck } from 'lucide-react'
import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { FormItem } from '../components/ui/form-item'
import { changePassword } from '../features/auth/auth-api'
import { changePasswordSchema, PASSWORD_MIN_LENGTH, type ChangePasswordFormValues } from '../features/auth/auth-schemas'
import { AccountLayout } from '../layouts/account/account-layout'
import { PATHS } from '../routes/paths'
import { getApiErrorMessage } from '../services/http-client'
import { replaceAuthTokens } from '../services/token-storage'

const EMPTY_VALUES: ChangePasswordFormValues = {
  currentPassword: '',
  password: '',
  confirmPassword: '',
}

/** Yêu cầu của mật khẩu mới, khớp changePasswordSchema; tick xanh ngay khi gõ */
const passwordRules = (password: string, currentPassword: string) => [
  {
    key: 'length',
    label: `Ít nhất ${PASSWORD_MIN_LENGTH} ký tự`,
    met: password.length >= PASSWORD_MIN_LENGTH,
  },
  { key: 'letter', label: 'Có chữ cái', met: /[a-zA-Z]/.test(password) },
  { key: 'digit', label: 'Có chữ số', met: /\d/.test(password) },
  {
    key: 'different',
    label: 'Khác mật khẩu hiện tại',
    met: password.length > 0 && currentPassword.length > 0 && password !== currentPassword,
  },
]

const AFTER_CHANGE = [
  {
    icon: MonitorSmartphone,
    title: 'Thiết bị này vẫn đăng nhập',
    hint: 'Bạn không phải đăng nhập lại ở đây.',
  },
  {
    icon: LogOut,
    title: 'Thiết bị khác bị đăng xuất',
    hint: 'Điện thoại, máy tính khác cần đăng nhập bằng mật khẩu mới.',
  },
  {
    icon: ShieldCheck,
    title: 'Ví và đơn hàng giữ nguyên',
    hint: 'Chỉ mật khẩu thay đổi, dữ liệu tài khoản không bị ảnh hưởng.',
  },
]

/**
 * Đổi mật khẩu khi đang đăng nhập. Server đăng xuất các thiết bị khác và trả cặp token mới,
 * thiết bị này thay token tại chỗ (giữ nguyên lựa chọn "Ghi nhớ đăng nhập") nên không bị đăng xuất.
 * Tài khoản tạo bằng Google không có mật khẩu người dùng biết: đặt mật khẩu qua luồng Quên mật khẩu.
 */
export function ChangePasswordPage() {
  const { message } = App.useApp()
  const { control, handleSubmit, reset } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: EMPTY_VALUES,
    mode: 'onTouched',
  })
  const [currentPassword, password] = useWatch({
    control,
    name: ['currentPassword', 'password'],
  })
  const rules = passwordRules(password ?? '', currentPassword ?? '')
  const metCount = rules.filter((rule) => rule.met).length

  const changeMutation = useMutation({
    mutationFn: ({ currentPassword: current, password: newPassword }: ChangePasswordFormValues) =>
      changePassword({ currentPassword: current, newPassword }),
    onSuccess: (tokens) => {
      replaceAuthTokens(tokens)
      reset(EMPTY_VALUES)
      message.success('Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất.')
    },
  })
  const isSubmitting = changeMutation.isPending

  useEffect(() => {
    document.title = 'Đổi mật khẩu - ToyFlow'
  }, [])

  return (
    <AccountLayout activeItem="password">
      <nav aria-label="Breadcrumb" className="tf-breadcrumb">
        <Link to={PATHS.home} className="tf-breadcrumb__link">
          <Home aria-hidden /> Trang chủ
        </Link>
        <ChevronRight aria-hidden />
        <Link to={PATHS.profile} className="tf-breadcrumb__link">
          Hồ sơ của tôi
        </Link>
        <ChevronRight aria-hidden />
        <span aria-current="page" className="tf-breadcrumb__current">
          Đổi mật khẩu
        </span>
      </nav>

      <header className="listings-header">
        <div className="listings-header__text">
          <h1 className="listings-header__title">Đổi mật khẩu</h1>
          <p className="listings-header__lead">
            Dùng mật khẩu riêng cho ToyFlow, không trùng với email hay mạng xã hội.
          </p>
        </div>
      </header>

      <div className="verify-layout">
        <section className="tf-card pw-form" aria-labelledby="pw-form-title">
          <h2 id="pw-form-title" className="verify-form__title">
            Mật khẩu đăng nhập
          </h2>

          <Form
            layout="vertical"
            size="large"
            requiredMark={false}
            noValidate
            disabled={isSubmitting}
            onFinish={() => handleSubmit((values) => changeMutation.mutate(values))()}
          >
            <div className="pw-form__section">
              <div className="pw-form__section-head">
                <p className="pw-form__section-title">Bước 1 · Xác nhận là bạn</p>
                <Link to={PATHS.forgotPassword} className="text-link text-link--small">
                  Quên mật khẩu?
                </Link>
              </div>
              <div className="pw-form__field">
                <FormItem control={control} name="currentPassword" label="Mật khẩu hiện tại">
                  {(field, controlProps) => (
                    <Input.Password {...field} {...controlProps} autoComplete="current-password" />
                  )}
                </FormItem>
              </div>
            </div>

            <div className="pw-form__section">
              <p className="pw-form__section-title">Bước 2 · Đặt mật khẩu mới</p>
              <div className="pw-form__new">
                <div className="pw-form__new-password">
                  <FormItem control={control} name="password" label="Mật khẩu mới">
                    {(field, controlProps) => (
                      <Input.Password
                        {...field}
                        {...controlProps}
                        autoComplete="new-password"
                        aria-describedby="pw-rules"
                      />
                    )}
                  </FormItem>
                </div>

                <div className="pw-rules">
                  <p className="pw-rules__title">Mật khẩu mới cần</p>
                  <ul id="pw-rules" className="pw-rules__list" aria-label="Yêu cầu của mật khẩu mới">
                    {rules.map((rule) => (
                      <li key={rule.key} className={`pw-rules__item ${rule.met ? 'is-met' : ''}`}>
                        <span className="verify-step__check pw-rules__check" aria-hidden>
                          <Check />
                        </span>
                        {rule.label}
                        <span className="sr-only">{rule.met ? ' (đã đạt)' : ' (chưa đạt)'}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pw-form__confirm">
                  <FormItem control={control} name="confirmPassword" label="Nhập lại mật khẩu mới">
                    {(field, controlProps) => (
                      <Input.Password {...field} {...controlProps} autoComplete="new-password" />
                    )}
                  </FormItem>
                </div>
              </div>
            </div>

            {changeMutation.isError && (
              <Alert
                type="error"
                showIcon
                title={getApiErrorMessage(changeMutation.error)}
                className="pw-form__alert"
              />
            )}

            <div className="verify-form__footer">
              <span className="verify-form__progress tabular-nums" aria-live="polite">
                {metCount === rules.length && <CircleCheck aria-hidden />}
                Đạt {metCount}/{rules.length} yêu cầu
              </span>
              <Button type="primary" htmlType="submit" loading={isSubmitting} className="pw-form__submit">
                {isSubmitting ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
              </Button>
            </div>
          </Form>
        </section>

        <aside className="verify-guide">
          <section className="tf-card tf-card--side" aria-labelledby="pw-after-title">
            <h2 id="pw-after-title" className="tf-section-title tf-section-title--sm">
              Sau khi đổi mật khẩu
            </h2>
            <ul className="verify-tips">
              {AFTER_CHANGE.map(({ icon: Icon, title, hint }) => (
                <li key={title} className="verify-tips__item">
                  <span className="verify-tips__icon">
                    <Icon aria-hidden />
                  </span>
                  <span>
                    <span className="verify-tips__title">{title}</span>
                    <span className="verify-tips__hint">{hint}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="tf-card tf-card--side pw-google" aria-labelledby="pw-google-title">
            <h2 id="pw-google-title" className="pw-google__title">
              <MailCheck aria-hidden />
              Đăng ký bằng Google?
            </h2>
            <p className="pw-google__text">
              Tài khoản tạo bằng Google chưa có mật khẩu riêng. Nhận mã qua email để đặt mật khẩu, sau đó có thể đăng
              nhập bằng email và mật khẩu.
            </p>
            <Link to={PATHS.forgotPassword} className="text-link pw-google__link">
              Đặt mật khẩu qua email
              <ChevronRight aria-hidden />
            </Link>
          </section>
        </aside>
      </div>
    </AccountLayout>
  )
}
