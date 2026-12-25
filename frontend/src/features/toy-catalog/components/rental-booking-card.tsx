import { useQuery } from '@tanstack/react-query'
import { InputNumber } from 'antd'
import { CheckCircle2, CircleAlert, Hourglass, LogIn, MapPin, ShieldCheck, TicketPercent } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useConfirmAction } from '../../../components/common'
import { useIsSignedIn } from '../../../hooks/use-is-signed-in'
import { useIsAdminAccount } from '../../../hooks/use-is-admin-account'
import { myRentalPath, PATHS } from '../../../routes/paths'
import { ApiError, getErrorMessage } from '../../../services/api-error'
import { profileQuery } from '../../profile/profile-queries'
import { usePublicSettings } from '../../system-settings/hooks'
import { formatVnd } from '../../toy-listings/format-vnd'
import type { ToyAvailability, ToyDetail } from '../toy-catalog-api'
import { toyAvailabilityQuery } from '../toy-catalog-queries'
import { formatPercent } from '../rental-policy-format'
import { rentalQuoteQuery, useCreateRental, type CreatedRentalOrder } from '../rental-request-api'

/** Số ngày thuê tối thiểu (khớp MIN_RENTAL_DAYS của server) */
const MIN_DAYS = 2
const DEFAULT_MAX_DAYS = 30
const RENTED_MESSAGE = 'Đồ chơi đang được thuê, vui lòng quay lại sau.'
const HELD_MESSAGE = 'Đồ chơi đang được giữ cho một yêu cầu thuê khác, vui lòng quay lại sau.'

/** Vì sao chưa đặt được: phân biệt đơn của chính mình, yêu cầu đang chờ duyệt và món đang được thuê */
const blockedMessage = ({ state, myOrderId }: Partial<ToyAvailability>) => {
  if (myOrderId) {
    return state === 'pending'
      ? 'Bạn đã gửi yêu cầu thuê món này, đang chờ chủ đồ duyệt.'
      : 'Bạn đang có đơn thuê món này.'
  }
  return state === 'pending' ? HELD_MESSAGE : RENTED_MESSAGE
}

const deadlineLabel = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
})

/** Lỗi khi gửi yêu cầu hoặc báo giá */
interface Failure {
  message: string
  code?: string
}

const toFailure = (error: unknown): Failure =>
  error instanceof ApiError ? { message: error.message, code: error.code } : { message: getErrorMessage(error) }

/**
 * Thẻ đặt thuê dạng "vé thuê" (UC06): người thuê chỉ chọn số ngày, server báo giá (POST /rentals/quote)
 * rồi gửi yêu cầu (POST /rentals) tạo đơn PENDING chờ chủ đồ duyệt. Thời gian thuê tính từ ngày nhận đồ;
 * mỗi món chỉ có một đơn hoạt động nên món đang được thuê thì khoá nút gửi. Chủ tin không tự thuê được.
 */
export function RentalBookingCard({ toy }: { toy: ToyDetail }) {
  const isSignedIn = useIsSignedIn()
  // Admin không có hồ sơ người dùng (GET /users/profile trả 403 cho Admin)
  const isAdminAccount = useIsAdminAccount()
  const profile = useQuery({ ...profileQuery, enabled: isSignedIn && !isAdminAccount })
  const isOwner = isSignedIn && profile.data?.id === toy.owner.id
  const location = useLocation()
  const loginPath = `${PATHS.login}?redirect=${encodeURIComponent(location.pathname + location.search)}`

  const settings = usePublicSettings()
  const maxDays = settings.data?.rental.maxDays ?? DEFAULT_MAX_DAYS
  const [daysInput, setDaysInput] = useState<number | null>(MIN_DAYS)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [created, setCreated] = useState<CreatedRentalOrder | null>(null)
  const confirmAction = useConfirmAction()

  const availability = useQuery({ ...toyAvailabilityQuery(toy.id), enabled: !isOwner })

  // 0 = chưa nhập số ngày hợp lệ
  const days =
    daysInput !== null && Number.isInteger(daysInput) && daysInput >= MIN_DAYS && daysInput <= maxDays ? daysInput : 0
  const daysInvalid = daysInput !== null && days === 0
  const quote = useQuery({
    ...rentalQuoteQuery({ toyId: toy.id, days }),
    enabled: days > 0 && isSignedIn && !isOwner && !created,
  })

  const create = useCreateRental(toy.id, {
    onCreated: (order) => setCreated(order),
    onFailed: (error) => {
      setFailure(toFailure(error))
      return true
    },
  })

  const deposit = toy.depositPrice ?? 0
  // Giá server báo (đã chốt theo cấu hình phí) ưu tiên hơn số tạm tính ở trình duyệt
  const pricing = quote.data?.pricing
  const dailyRate = pricing?.dailyRate ?? toy.priceOrRate
  const rentTotal = pricing?.rentalFee ?? days * toy.priceOrRate
  const depositTotal = pricing?.depositAmount ?? deposit
  const total = pricing?.totalPayable ?? rentTotal + depositTotal
  const quoteError = quote.isError ? toFailure(quote.error) : null
  const rented = availability.data?.available === false || quote.data?.available === false
  const canSubmit = days > 0 && quote.isSuccess && !rented && !create.isPending

  const submit = () => {
    if (days === 0) return
    setFailure(null)
    // Chỉ gửi yêu cầu thuê sau khi người dùng bấm "Xác nhận" trong hộp xác nhận
    confirmAction({
      title: 'Xác nhận gửi yêu cầu thuê?',
      content: (
        <div className="flex flex-col gap-1">
          <p>
            <strong>{toy.title}</strong>
          </p>
          <p>Thời gian thuê: {days} ngày, tính từ ngày bạn nhận đồ</p>
          <p>Tiền thuê: {formatVnd(rentTotal)}</p>
          {depositTotal > 0 && <p>Tiền cọc: {formatVnd(depositTotal)}</p>}
          <p>
            Tổng thanh toán: <strong>{formatVnd(total)}</strong>
          </p>
          <p>Gửi yêu cầu chưa bị trừ tiền; bạn chỉ thanh toán sau khi chủ đồ chấp nhận.</p>
        </div>
      ),
      onOk: () => create.mutate({ toyId: toy.id, days }),
    })
  }

  return (
    <section className="rent-ticket" aria-labelledby="booking-title">
      {/* Đầu vé: giá theo ngày là con số chính, tiền cọc đi kèm ngay bên dưới */}
      <header className="rent-ticket__head">
        <p className="rent-ticket__eyebrow">Giá thuê</p>
        <p className="rent-ticket__price">
          <strong>{formatVnd(toy.priceOrRate)}</strong>
          <span>/ ngày</span>
        </p>
        {deposit > 0 && (
          <p className="rent-ticket__deposit">
            <span>Tiền cọc (hoàn lại khi trả đồ)</span>
            <strong>{formatVnd(deposit)}</strong>
          </p>
        )}
      </header>

      <div className="rent-ticket__body">
        <div className="rent-ticket__section-head">
          <h2 id="booking-title" className="rent-ticket__title">
            Thuê theo số ngày
          </h2>
          <span className="rent-ticket__caption">
            {isOwner ? 'Món đồ của bạn' : `Từ ${MIN_DAYS} đến ${maxDays} ngày`}
          </span>
        </div>

        {!isOwner && (
          <>
            <div className="rent-ticket__days">
              <label htmlFor="rental-days" className="rent-ticket__days-label">
                Số ngày thuê
              </label>
              <InputNumber
                id="rental-days"
                decimalSeparator=","
                value={daysInput}
                status={daysInvalid ? 'error' : undefined}
                aria-invalid={daysInvalid || undefined}
                aria-describedby={daysInvalid ? 'rental-days-error' : undefined}
                disabled={create.isPending || Boolean(created)}
                onChange={(value) => {
                  setFailure(null)
                  setCreated(null)
                  setDaysInput(value)
                }}
              />
            </div>
            {/* UC06: số ngày sai thì báo lỗi, không tự đổi con số người thuê đã nhập */}
            {daysInvalid && (
              <div id="rental-days-error" className="rent-ticket__alert" role="alert">
                <CircleAlert aria-hidden />
                <p>
                  Số ngày thuê phải là số nguyên từ {MIN_DAYS} đến {maxDays}.
                </p>
              </div>
            )}
            <p className="rent-ticket__hint">
              <Hourglass aria-hidden />
              <span>
                Thời gian thuê tính từ ngày bạn nhận đồ.
                {days > 0 && ` Hạn trả là hết ngày thứ ${days}.`}
              </span>
            </p>

            {/* Voucher nhập ở bước thanh toán, sau khi chủ đồ chấp nhận (UC09) */}
            <p className="rent-ticket__voucher">
              <TicketPercent aria-hidden />
              Có mã giảm giá? Nhập khi thanh toán, sau khi chủ đồ chấp nhận. Mã chỉ giảm tiền thuê, không giảm cọc.
            </p>
          </>
        )}
      </div>

      {/* Đường xé vé tách phần chọn số ngày với phần tiền */}
      <div className="rent-ticket__perforation" aria-hidden="true" />

      <div className="rent-ticket__foot">
        {isOwner ? (
          <p className="rent-ticket__hint">
            <ShieldCheck aria-hidden />
            Đây là tin của bạn nên không thể tự đặt thuê. Yêu cầu thuê từ người khác sẽ được báo cho bạn để duyệt.
          </p>
        ) : created ? (
          <div className="rent-ticket__success" role="status">
            <p className="rent-ticket__success-title">
              <CheckCircle2 aria-hidden />
              Đã gửi yêu cầu thuê
            </p>
            <dl className="rent-ticket__summary">
              <div>
                <dt>Mã đơn</dt>
                <dd>{created.code}</dd>
              </div>
              <div>
                <dt>Thời gian thuê</dt>
                <dd>{created.pricing.days} ngày, tính từ ngày bạn nhận đồ</dd>
              </div>
              <div>
                <dt>Trạng thái</dt>
                <dd>Chờ chủ đồ duyệt</dd>
              </div>
              <div className="rent-ticket__total">
                <dt>Thanh toán sau khi được duyệt</dt>
                <dd>{formatVnd(created.pricing.totalPayable)}</dd>
              </div>
            </dl>
            <p className="rent-ticket__note">
              <ShieldCheck aria-hidden />
              {created.timer
                ? `Món đồ đã được giữ cho bạn. Chủ đồ phản hồi trước ${deadlineLabel.format(new Date(created.timer.dueAt))}, quá hạn yêu cầu sẽ hết hạn.`
                : 'Món đồ đã được giữ cho bạn trong lúc chờ chủ đồ phản hồi.'}
            </p>
            <Link to={myRentalPath(created.id)} className="rent-ticket__submit">
              Xem đơn thuê
            </Link>
          </div>
        ) : (
          <>
            {days > 0 ? (
              <dl className={`rent-ticket__summary ${quote.isFetching ? 'is-loading' : ''}`} aria-busy={quote.isFetching}>
                <div>
                  <dt>
                    Tiền thuê ({formatVnd(dailyRate)} × {days} ngày)
                  </dt>
                  <dd>{formatVnd(rentTotal)}</dd>
                </div>
                {depositTotal > 0 && (
                  <div>
                    <dt>Tiền cọc (giữ trong ví ToyFlow)</dt>
                    <dd>{formatVnd(depositTotal)}</dd>
                  </div>
                )}
                {pricing && pricing.platformFee > 0 && (
                  <div className="rent-ticket__fee">
                    <dt>
                      Phí nền tảng {formatPercent(pricing.platformFeeRate)}
                      <small>Trừ vào tiền thuê chủ đồ nhận, bạn không trả thêm</small>
                    </dt>
                    <dd>{formatVnd(pricing.platformFee)}</dd>
                  </div>
                )}
                <div className="rent-ticket__total">
                  <dt>Tổng thanh toán</dt>
                  <dd>{formatVnd(total)}</dd>
                </div>
              </dl>
            ) : (
              <p className="rent-ticket__hint">
                <Hourglass aria-hidden />
                Nhập số ngày thuê từ {MIN_DAYS} đến {maxDays} để xem tổng chi phí.
              </p>
            )}

            {/* Một thông báo lỗi: lỗi khi gửi thay cho lỗi báo giá / trạng thái "đang được thuê" khi chúng tải lại sau 409 */}
            {quoteError && !failure && !rented && (
              <div className="rent-ticket__alert" role="alert">
                <CircleAlert aria-hidden />
                <div>
                  <p>{quoteError.message}</p>
                  {quoteError.code === 'USER_NOT_VERIFIED' && (
                    <Link to={PATHS.identityVerification} className="rent-ticket__alert-link">
                      Xác thực danh tính
                    </Link>
                  )}
                </div>
              </div>
            )}

            {rented && !failure && (
              <div className="rent-ticket__alert" role="alert">
                <CircleAlert aria-hidden />
                <div>
                  <p>{blockedMessage(availability.data ?? {})}</p>
                  {availability.data?.myOrderId && (
                    <Link to={myRentalPath(availability.data.myOrderId)} className="rent-ticket__alert-link">
                      Xem đơn thuê
                    </Link>
                  )}
                </div>
              </div>
            )}

            {failure && (
              <div className="rent-ticket__alert" role="alert">
                <CircleAlert aria-hidden />
                <p>{failure.message}</p>
              </div>
            )}

            {isSignedIn ? (
              <button type="button" className="rent-ticket__submit" disabled={!canSubmit} onClick={submit}>
                {create.isPending ? 'Đang gửi yêu cầu…' : quote.isFetching ? 'Đang kiểm tra…' : 'Gửi yêu cầu thuê'}
              </button>
            ) : (
              <Link to={loginPath} className="rent-ticket__submit">
                <LogIn aria-hidden />
                Đăng nhập để đặt thuê
              </Link>
            )}
            {isSignedIn && (
              <p className="rent-ticket__note">
                <MapPin aria-hidden />
                Địa chỉ mặc định trong hồ sơ được lưu vào đơn để giao nhận. Chủ đồ chỉ thấy sau khi chấp nhận; bạn đổi
                được trong trang đơn thuê trước khi chủ đồ giao.
              </p>
            )}
            <p className="rent-ticket__note">
              <ShieldCheck aria-hidden />
              Gửi yêu cầu chưa bị trừ tiền. Món đồ được giữ cho bạn trong lúc chủ đồ duyệt; bạn chỉ thanh toán sau khi
              được chấp nhận.
            </p>
          </>
        )}
      </div>
    </section>
  )
}
