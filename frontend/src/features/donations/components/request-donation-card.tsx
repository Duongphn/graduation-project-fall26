import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Alert, Form, Input } from 'antd'
import { Gift, LogIn, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { FormField, useConfirmAction } from '../../../components/common'
import { useIsSignedIn } from '../../../hooks/use-is-signed-in'
import { useIsAdminAccount } from '../../../hooks/use-is-admin-account'
import { myDonationRequestPath, PATHS } from '../../../routes/paths'
import { profileQuery } from '../../profile/profile-queries'
import { useCreateDonationRequest } from '../receiver-queries'
import { requestToySchema, type RequestToyValues } from '../schemas'

interface RequestDonationCardProps {
  toyId: string
  ownerId: string
}

/** "Xin nhận đồ chơi này" trên trang chi tiết tin quyên góp (POST /donation-requests) */
export function RequestDonationCard({ toyId, ownerId }: RequestDonationCardProps) {
  const isSignedIn = useIsSignedIn()
  // Admin không có hồ sơ người dùng (GET /users/profile trả 403 cho Admin)
  const isAdminAccount = useIsAdminAccount()
  const profile = useQuery({ ...profileQuery, enabled: isSignedIn && !isAdminAccount })
  const location = useLocation()
  const navigate = useNavigate()
  const [failure, setFailure] = useState<string | null>(null)
  const confirmAction = useConfirmAction()
  const loginPath = `${PATHS.login}?redirect=${encodeURIComponent(location.pathname + location.search)}`

  const { control, handleSubmit } = useForm<RequestToyValues>({
    resolver: zodResolver(requestToySchema),
    defaultValues: { message: '' },
  })
  const create = useCreateDonationRequest({
    onCreated: (requestId) => navigate(myDonationRequestPath(requestId)),
    onFailed: setFailure,
    onUnauthorized: () => navigate(loginPath),
  })

  // Chủ tin không tự xin nhận đồ của mình
  if (isSignedIn && profile.data?.id === ownerId) return null
  // GB-06, MSG17: chỉ người đã xác minh danh tính mới xin nhận được (backend chặn bằng USER_NOT_VERIFIED).
  // Chưa tải được hồ sơ thì vẫn hiện form: backend vẫn chặn.
  const mustVerify = isSignedIn && profile.data !== undefined && profile.data.verificationStatus !== 'verified'

  const submit = handleSubmit(({ message }) => {
    if (!isSignedIn) {
      navigate(loginPath)
      return
    }
    setFailure(null)
    // Chỉ gửi yêu cầu sau khi người dùng bấm "Xác nhận" trong hộp xác nhận
    confirmAction({
      title: 'Xác nhận gửi yêu cầu xin nhận?',
      content: (
        <div className="flex flex-col gap-1">
          {message && <p className="whitespace-pre-line">Lời nhắn: “{message}”</p>}
          <p>Yêu cầu được gửi tới người tặng; số điện thoại hai bên chỉ hiện sau khi người tặng đồng ý.</p>
        </div>
      ),
      onOk: () => create.mutate({ toyId, ...(message ? { message } : {}) }),
    })
  })

  return (
    <section className="tf-card booking-card" aria-labelledby="request-donation-title">
      <h2 id="request-donation-title" className="tf-section-title tf-section-title--sm">
        Xin nhận đồ chơi này
      </h2>
      <p className="booking-card__note">
        Đồ chơi được tặng miễn phí. Người tặng xem lời nhắn và chọn người nhận phù hợp; số điện thoại hai bên
        chỉ hiện sau khi được đồng ý.
      </p>

      {mustVerify ? (
        <>
          <Alert type="info" showIcon title="Vui lòng xác minh danh tính trước khi tiếp tục." />
          <Link to={PATHS.identityVerification} className="tf-btn tf-btn--primary">
            <ShieldCheck aria-hidden /> Xác minh danh tính
          </Link>
        </>
      ) : isSignedIn ? (
        <Form layout="vertical" component="div" disabled={create.isPending}>
          <FormField control={control} name="message" label="Lời nhắn cho người tặng">
            {(field) => (
              <Input.TextArea
                {...field}
                rows={4}
                maxLength={1000}
                showCount
                placeholder="VD: Bé nhà mình 5 tuổi rất thích xếp hình, mình có thể qua lấy cuối tuần."
              />
            )}
          </FormField>
        </Form>
      ) : null}

      {failure && <Alert type="warning" showIcon title={failure} />}

      {mustVerify ? null : isSignedIn ? (
        <button
          type="button"
          className="tf-btn tf-btn--primary"
          disabled={create.isPending}
          onClick={() => void submit()}
        >
          <Gift aria-hidden />
          {create.isPending ? 'Đang gửi…' : 'Gửi yêu cầu nhận'}
        </button>
      ) : (
        <Link to={loginPath} className="tf-btn tf-btn--primary">
          <LogIn aria-hidden /> Đăng nhập để xin nhận
        </Link>
      )}
    </section>
  )
}
