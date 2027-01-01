import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, BadgeCheck, Check, ChevronRight, Clock, Home, ShieldAlert, UserRound, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { OpenChatButton } from '../features/chat/components/open-chat-button'

import { QueryErrorAlert, ReasonModal, useConfirmAction } from '../components/common'
import { profileQuery } from '../features/profile/profile-queries'
import { RentalDeliveryCard } from '../features/rentals/components/rental-delivery-card'
import { RentalFinancialBreakdown } from '../features/rentals/components/rental-financial-breakdown'
import { RentalPeriod, RentalStatusBadge, RentalThumb } from '../features/rentals/components/rental-parts'
import { RentalProgress } from '../features/rentals/components/rental-progress'
import { RentalTimeline } from '../features/rentals/components/rental-timeline'
import { RentalCancelAction } from '../features/rentals/components/rental-cancel-action'
import { RentalComplaintPanel } from '../features/rentals/components/rental-complaint-panel'
import { RentalDisputePanel } from '../features/rentals/components/rental-dispute-panel'
import { RentalReviewPanel } from '../features/reviews/components/rental-review-panel'
import { RentalHandoverPanel, RentalHandoverRecord } from '../features/rentals/components/rental-handover-panel'
import { RentalNotReturnedPanel } from '../features/rentals/components/rental-not-returned-panel'
import { RentalPayPanel } from '../features/rentals/components/rental-pay-panel'
import { RentalReturnPanel, RentalReturnRecord } from '../features/rentals/components/rental-return-panel'
import { RentalSettlePanel, RentalSettlementRecord } from '../features/rentals/components/rental-settle-panel'
import { disputingStatusText } from '../features/rentals/dispute-status-text'
import {
  rentalDetailQuery,
  rentalDisputeQuery,
  useOwnerRentalDecision,
  type RentalOrderDetail,
} from '../features/rentals/rental-orders-api'
import {
  describeReturnDue,
  estimateLateFee,
  formatDateTime,
  formatFullDate,
  formatRemaining,
  OWNER_REJECT_REASON_PRESETS,
  RENTAL_STATUS_META,
  useNow,
} from '../features/rentals/rental-display'
import { formatPercent } from '../features/toy-catalog/rental-policy-format'
import { formatVnd } from '../features/toy-listings/format-vnd'
import { AccountLayout } from '../layouts/account/account-layout'
import { PATHS } from '../routes/paths'

const toyDetailPath = (toyId: string) => PATHS.toyDetail.replace(':toyId', toyId)

/** Người thuê như chủ đồ thấy: tên, đã xác thực danh tính chưa, điểm tin cậy */
function RenterCard({ renter }: { renter: RentalOrderDetail['renter'] }) {
  if (!renter) return null
  const score = renter.trustScore
  return (
    <section className="rental-renter" aria-labelledby="renter-title">
      <h2 id="renter-title" className="rental-section-title">
        Người thuê
      </h2>
      <div className="rental-renter__id">
        {renter.avatar ? (
          <img src={renter.avatar} alt="" className="rental-renter__avatar" />
        ) : (
          <span className="rental-renter__avatar rental-renter__avatar--empty" aria-hidden="true">
            <UserRound />
          </span>
        )}
        <span className="rental-renter__name">
          <strong>{renter.fullName}</strong>
          {renter.verified ? (
            <span className="rental-renter__verified">
              <BadgeCheck aria-hidden /> Đã xác thực danh tính
            </span>
          ) : (
            <span className="rental-renter__unverified">
              <ShieldAlert aria-hidden /> Chưa xác thực danh tính
            </span>
          )}
        </span>
      </div>
      <dl className="rental-renter__trust">
        <dt>Điểm tin cậy</dt>
        <dd>
          {score === undefined ? (
            <span className="rental-renter__no-score">Chưa có điểm</span>
          ) : (
            <strong>{score.toFixed(1).replace('.', ',')}</strong>
          )}
        </dd>
      </dl>
      <p className="rental-renter__hint">
        Điểm tính từ đánh giá của những người từng giao dịch với người thuê này.
      </p>
    </section>
  )
}

/** Hạn chủ đồ phải giao và quyền huỷ miễn phí khi quá hạn (UC09, UC14); đơn cũ không có hạn thì nói chung */
const shipDueText = (order: RentalOrderDetail, now: number) => {
  if (!order.shipDueAt || order.period) {
    return 'Chủ đồ sẽ giao đồ chơi kèm ảnh tình trạng; bạn kiểm tra và xác nhận khi nhận được.'
  }
  const due = formatDateTime(order.shipDueAt)
  return now >= Date.parse(order.shipDueAt)
    ? `Chủ đồ chưa giao trước hạn ${due}. Bạn có thể huỷ đơn ngay và được hoàn đủ tiền, hoặc chờ thêm.`
    : `Chủ đồ phải giao trước ${due}, kèm ảnh tình trạng để bạn kiểm tra khi nhận. Quá hạn mà chưa giao, bạn được huỷ đơn miễn phí và hoàn đủ tiền.`
}

interface DecisionPanelProps {
  order: RentalOrderDetail
  isOwner: boolean
  isRenter: boolean
  now: number
}

/**
 * Việc tiếp theo theo trạng thái đơn và vai trò người xem: chủ đồ duyệt khi PENDING còn hạn,
 * người thuê thanh toán khi ACCEPTED còn hạn, chủ đồ giao khi PAID, người thuê xác nhận nhận khi
 * SHIPPING còn hạn (UC09), người thuê gửi trả khi IN_USE (UC10), chủ đồ quyết toán khi RETURNING (UC11);
 * các trạng thái khác chỉ để xem.
 */
function DecisionPanel({ order, isOwner, isRenter, now }: DecisionPanelProps) {
  const [rejectOpen, setRejectOpen] = useState(false)
  const { accept, reject } = useOwnerRentalDecision(order.id, order.toyId)
  const confirmAction = useConfirmAction()
  const busy = accept.isPending || reject.isPending
  const remaining = order.timer ? formatRemaining(order.timer.dueAt, now) : null
  // Cùng query với RentalDisputePanel nên không gọi API thêm; cần để biết bên kia đã phản hồi chưa
  const dispute = useQuery({ ...rentalDisputeQuery(order.id), enabled: order.status === 'DISPUTING' })

  const confirmAccept = () =>
    confirmAction({
      title: 'Xác nhận chấp nhận yêu cầu thuê?',
      content: 'Người thuê được báo và phải thanh toán tiền thuê cùng tiền cọc trong thời hạn.',
      onOk: () => accept.mutate(),
    })

  if (order.status === 'PENDING' && isOwner && remaining && order.timer) {
    return (
      <section className="rental-decision" aria-labelledby="decision-title">
        <p className="rental-decision__due">
          <Clock aria-hidden />
          Hạn phản hồi {formatDateTime(order.timer.dueAt)} · <strong>{remaining}</strong>
        </p>
        <h2 id="decision-title" className="rental-decision__title">
          Bạn có cho thuê không?
        </h2>
        <p className="rental-decision__text">
          Chấp nhận: người thuê được báo và phải thanh toán tiền thuê cùng tiền cọc vào ví ToyFlow trong thời hạn, nếu
          không đơn hết hạn. Từ chối: bạn cần nêu lý do, món đồ được mở cho người khác thuê ngay.
        </p>
        <div className="rental-decision__actions">
          <button type="button" className="rental-btn rental-btn--primary" disabled={busy} onClick={confirmAccept}>
            <Check aria-hidden /> {accept.isPending ? 'Đang chấp nhận…' : 'Chấp nhận'}
          </button>
          <button
            type="button"
            className="rental-btn rental-btn--ghost"
            disabled={busy}
            onClick={() => setRejectOpen(true)}
          >
            <X aria-hidden /> Từ chối
          </button>
        </div>
        <ReasonModal
          open={rejectOpen}
          title="Từ chối yêu cầu thuê"
          okText="Từ chối"
          label="Lý do từ chối (người thuê sẽ thấy)"
          presets={OWNER_REJECT_REASON_PRESETS}
          loading={reject.isPending}
          onCancel={() => setRejectOpen(false)}
          onSubmit={(reason) => reject.mutate(reason, { onSuccess: () => setRejectOpen(false) })}
        />
      </section>
    )
  }

  if (order.status === 'ACCEPTED' && isRenter && remaining) {
    return <RentalPayPanel order={order} remaining={remaining} />
  }

  if (order.status === 'PAID' && isOwner) {
    return <RentalHandoverPanel order={order} step="ship" />
  }

  if (order.status === 'SHIPPING' && isRenter && remaining) {
    return <RentalHandoverPanel order={order} step="receive" remaining={remaining} />
  }

  if (order.status === 'IN_USE' && isRenter) {
    return <RentalReturnPanel order={order} now={now} />
  }

  if (order.status === 'RETURNING' && isOwner) {
    return <RentalSettlePanel order={order} remaining={remaining} />
  }

  if (order.status === 'IN_USE' && order.period) {
    const { endDate } = order.period
    const due = describeReturnDue(endDate, now)
    const { lateDays, lateFee } = estimateLateFee(order, now)
    return (
      <section
        className={`rental-decision rental-decision--info rental-decision--${due.late ? 'alert' : 'go'}`}
        aria-labelledby="decision-title"
      >
        <h2 id="decision-title" className="rental-decision__title">
          {due.late ? 'Người thuê đã quá hạn trả' : 'Người thuê đang sử dụng đồ chơi'}
        </h2>
        <dl className="rental-term">
          {order.rentalStartedAt && (
            <div>
              <dt>Bắt đầu tính</dt>
              <dd>{formatDateTime(order.rentalStartedAt)}</dd>
            </div>
          )}
          <div>
            <dt>Hạn trả</dt>
            <dd>
              Hết ngày {formatFullDate(endDate)}
              <span className={`rental-term__due ${due.late ? 'is-late' : ''}`}>{due.text}</span>
            </dd>
          </div>
        </dl>
        <p className="rental-decision__text">
          {due.late
            ? `Hệ thống đã nhắc người thuê. Phí trả trễ đang là ${formatVnd(lateFee)} (${lateDays} ngày), trừ vào tiền cọc và cộng cho bạn khi quyết toán.`
            : order.handover?.autoConfirmed
              ? 'Người thuê không xác nhận trước hạn nên hệ thống đã tự xác nhận nhận hàng. Bạn sẽ được báo khi người thuê gửi trả đồ.'
              : 'Bạn sẽ được báo khi người thuê gửi trả đồ.'}
        </p>
        {due.late && isOwner && <RentalNotReturnedPanel order={order} now={now} />}
      </section>
    )
  }

  // Các trạng thái chỉ để xem: nói rõ đơn đang ở đâu và ai làm bước tiếp theo
  let title: string
  let text: string | null
  if (order.status === 'PENDING') {
    title = isOwner ? 'Đã quá hạn phản hồi' : 'Đang chờ chủ đồ duyệt'
    text = isOwner
      ? 'Hệ thống sẽ chuyển yêu cầu sang “Hết hạn” và món đồ được mở cho người khác thuê.'
      : order.timer
        ? `Chủ đồ phản hồi trước ${formatDateTime(order.timer.dueAt)}.`
        : null
  } else if (order.status === 'ACCEPTED') {
    title = isRenter ? 'Đã quá hạn thanh toán' : 'Đang chờ người thuê thanh toán'
    text =
      order.timer && remaining
        ? `Hạn thanh toán ${formatDateTime(order.timer.dueAt)} (${remaining}). Quá hạn, đơn hết hạn và món đồ được mở cho người khác thuê.`
        : 'Đã quá hạn thanh toán, hệ thống sẽ chuyển đơn sang “Hết hạn”.'
  } else if (order.status === 'PAID') {
    title = 'Đang chờ chủ đồ giao đồ chơi'
    text = isRenter
      ? `Tiền thuê và tiền cọc đang được ToyFlow giữ. ${shipDueText(order, now)}`
      : 'Tiền thuê và tiền cọc đang được ToyFlow giữ. Chủ đồ sẽ giao đồ chơi kèm ảnh tình trạng để người thuê kiểm tra khi nhận.'
  } else if (order.status === 'SHIPPING') {
    title = isOwner ? 'Đang chờ người thuê xác nhận' : 'Đang chờ hệ thống tự xác nhận'
    text = isOwner
      ? order.timer && remaining
        ? `Người thuê kiểm tra và xác nhận trước ${formatDateTime(order.timer.dueAt)} (${remaining}). Quá hạn, hệ thống tự xác nhận và bắt đầu tính thời gian thuê.`
        : 'Đã quá hạn xác nhận, hệ thống sẽ tự xác nhận và bắt đầu tính thời gian thuê.'
      : 'Đã quá hạn xác nhận nhận hàng, hệ thống sẽ tự chuyển đơn sang “Đang thuê”.'
  } else if (order.status === 'RETURNING') {
    const lateFee = order.returnInfo?.lateFee ?? 0
    const deadline = order.timer && remaining ? `trước ${formatDateTime(order.timer.dueAt)} (${remaining})` : 'trong thời hạn kiểm tra'
    title = 'Đang chờ chủ đồ kiểm tra'
    text = `Chủ đồ kiểm tra tình trạng ${deadline}. Nếu đồ còn tốt, bạn được hoàn ${formatVnd(order.pricing.depositAmount - lateFee)} tiền cọc${lateFee > 0 ? ` (đã trừ ${formatVnd(lateFee)} phí trả trễ)` : ''}.`
  } else if (order.status === 'COMPLETED' && order.settlement?.resolution) {
    const { ownerAmount, renterAmount } = order.settlement.resolution
    title = 'Khiếu nại đã được giải quyết'
    text = isOwner
      ? `Quản trị viên đã ra phán quyết. ${formatVnd(ownerAmount)} đã vào ví của bạn. Xem chi tiết ở mục Quyết toán.`
      : `Quản trị viên đã ra phán quyết. ${formatVnd(renterAmount)} đã được hoàn vào ví của bạn. Xem chi tiết ở mục Quyết toán.`
  } else if (order.status === 'COMPLETED') {
    const refund = order.pricing.depositAmount - (order.returnInfo?.lateFee ?? 0)
    title = 'Đơn thuê đã hoàn tất'
    text = isOwner
      ? 'Tiền thuê sau phí nền tảng (cộng phí trả trễ nếu có) đã vào ví của bạn. Xem chi tiết ở mục Quyết toán.'
      : `${formatVnd(refund)} tiền cọc đã được hoàn vào ví của bạn. Cảm ơn bạn đã giữ gìn đồ chơi.`
  } else if (order.status === 'DISPUTING') {
    // Không có quyết toán: người thuê khiếu nại khi nhận đồ (UC17); có: chủ đồ báo hư hỏng khi đối soát (UC11)
    ;({ title, text } = disputingStatusText({
      isOwner,
      claimant: order.settlement || order.notReturned ? 'owner' : 'renter',
      notReturned: Boolean(order.notReturned),
      dispute: dispute.data,
      now,
    }))
  } else if (order.status === 'REJECTED') {
    title = 'Đã từ chối yêu cầu'
    text = order.rejectionReason ? `Lý do: ${order.rejectionReason}` : null
  } else if (order.status === 'CANCELLED') {
    const c = order.cancellation
    const byMe = c ? (c.by === 'OWNER') === isOwner : false
    const who = !c ? 'Đơn' : byMe ? 'Bạn' : c.by === 'OWNER' ? 'Chủ đồ' : 'Người thuê'
    title = `${who} đã huỷ đơn thuê`
    const money = !c
      ? ''
      : c.fee > 0
        ? ` Người thuê được hoàn ${formatVnd(order.pricing.totalPayable - c.fee)}, phí huỷ ${formatVnd(c.fee)} chuyển cho chủ đồ.`
        : ''
    text = c
      ? `Lý do: “${c.reason}” · ${formatDateTime(c.cancelledAt)}.${money} Người khác có thể thuê món đồ này.`
      : 'Người khác có thể thuê món đồ này.'
  } else {
    // Còn lại EXPIRED: hệ thống chuyển khi quá hạn; mốc cuối của lịch sử cho biết hạn nào đã qua
    const from = order.timeline?.find((entry) => entry.newStatus === 'EXPIRED')?.oldStatus
    const cause =
      from === 'PENDING'
        ? 'chủ đồ không phản hồi trong thời hạn'
        : from === 'ACCEPTED'
          ? 'người thuê không thanh toán trong thời hạn'
          : 'quá hạn phản hồi hoặc thanh toán'
    title = from === 'ACCEPTED' ? 'Đơn thuê đã hết hạn' : 'Yêu cầu đã hết hạn'
    text = `Đơn hết hạn vì ${cause}. Không có tiền nào bị trừ, người khác có thể thuê món đồ này.`
  }

  return (
    <section className={`rental-decision rental-decision--info rental-decision--${RENTAL_STATUS_META[order.status].tone}`}>
      <h2 className="rental-decision__title">{title}</h2>
      {text && <p className="rental-decision__text">{text}</p>}
    </section>
  )
}

/** Chủ đồ xem một yêu cầu thuê: người thuê + điểm tin cậy, chấp nhận hoặc từ chối kèm lý do (UC07) */
export function RentalRequestDetailPage() {
  const { orderId = '' } = useParams()
  const detail = useQuery(rentalDetailQuery(orderId))
  const profile = useQuery(profileQuery)
  const order = detail.data
  const now = useNow()
  const isOwner = Boolean(order && profile.data && order.ownerId === profile.data.id)
  const isRenter = Boolean(order && profile.data && order.renterId === profile.data.id)
  // Breadcrumb quay về đúng danh sách của vai trò người xem; quản trị viên không tham gia đơn về tab Tất cả
  const isAdminViewer = order?.financialBreakdown?.role === 'admin'
  const backTo = isRenter
    ? { to: PATHS.myRentals, label: 'Đơn thuê của tôi' }
    : isAdminViewer && !isOwner
      ? { to: `${PATHS.myRentals}?role=all`, label: 'Tất cả đơn thuê' }
      : { to: PATHS.rentalRequests, label: 'Yêu cầu thuê nhận được' }

  useEffect(() => {
    document.title = `${order ? `Đơn thuê ${order.code}` : 'Đơn thuê'} | ToyFlow`
  }, [order])

  const pricing = order?.pricing
  // Đếm ngược của bước hiện tại (hạn phản hồi, thanh toán, xác nhận…) hiện ngay ở đầu trang
  const remainingNow = order?.timer ? formatRemaining(order.timer.dueAt, now) : null
  // Ước tính phần chủ đồ nhận chỉ có nghĩa khi đơn còn chạy và chưa quyết toán
  const showOwnerEstimate =
    isOwner && order && !order.settlement && !['CANCELLED', 'REJECTED', 'EXPIRED'].includes(order.status)
  const ownerReceives = pricing ? pricing.rentalFee - pricing.platformFee : 0

  return (
    <AccountLayout activeItem="rentals">
      <div className="rental-page">
        <nav aria-label="Breadcrumb" className="rental-crumbs">
          <Link to={PATHS.home}>
            <Home aria-hidden /> Trang chủ
          </Link>
          <ChevronRight aria-hidden />
          <Link to={backTo.to}>{backTo.label}</Link>
          {order && (
            <>
              <ChevronRight aria-hidden />
              <span aria-current="page">{order.code}</span>
            </>
          )}
        </nav>

        {detail.isPending && (
          <div className="rental-detail-skeleton" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        )}

        {detail.isError && (
          <div className="rental-detail-error">
            <QueryErrorAlert error={detail.error} onRetry={() => void detail.refetch()} />
            <Link to={backTo.to} className="rental-btn rental-btn--ghost">
              <ArrowLeft aria-hidden /> Về {backTo.label.toLowerCase()}
            </Link>
          </div>
        )}

        {order && pricing && (
          <div className="rental-detail">
            <header className="rental-detail__head">
              <RentalThumb src={order.toy?.primaryImage} className="rental-detail__thumb" />
              <div className="rental-detail__heading">
                <p className="rental-detail__meta">
                  <span className="rental-row__code">{order.code}</span>
                  <RentalStatusBadge status={order.status} />
                  {remainingNow && (
                    <span className="rental-detail__timer">
                      <Clock aria-hidden /> {remainingNow}
                    </span>
                  )}
                </p>
                <h1 className="rental-detail__title">
                  {order.toy ? (
                    <Link to={toyDetailPath(order.toyId)}>{order.toy.name}</Link>
                  ) : (
                    'Tin đồ chơi đã ẩn hoặc bị xoá'
                  )}
                </h1>
              </div>
              <RentalProgress status={order.status} />
            </header>

            <aside className="rental-detail__side">
              {isOwner && <RenterCard renter={order.renter} />}
              <DecisionPanel order={order} isOwner={isOwner} isRenter={isRenter} now={now} />
              {/* UC17: trong 24 giờ đầu sau khi nhận, người thuê báo đồ có vấn đề */}
              {isRenter && order.status === 'IN_USE' && <RentalComplaintPanel order={order} now={now} />}
              {(isOwner || isRenter) && (
                <>
                  <RentalCancelAction order={order} role={isOwner ? 'owner' : 'renter'} now={now} />
                  <OpenChatButton
                    kind="RENTAL_ORDER"
                    id={order.id}
                    className="rental-btn rental-btn--ghost rental-detail__chat"
                    label={isOwner ? 'Nhắn tin với người thuê' : 'Nhắn tin với chủ đồ'}
                  />
                </>
              )}
            </aside>

            <div className="rental-detail__main">
              {/* Đơn hoàn tất: việc còn lại của cả hai bên là đánh giá nhau */}
              {order.status === 'COMPLETED' && (isOwner || isRenter) && (
                <RentalReviewPanel order={order} isRenter={isRenter} now={now} />
              )}

              {/* Khiếu nại (UC17–UC19): nội dung hai bên và form phản hồi; vẫn hiện sau phán quyết để xem lại */}
              {(isOwner || isRenter) && (order.status === 'DISPUTING' || order.settlement?.resolution) && (
                <RentalDisputePanel orderId={order.id} now={now} />
              )}

              <section className="rental-block" aria-labelledby="period-title">
                <h2 id="period-title" className="rental-section-title">
                  Thời gian thuê
                </h2>
                <div className="rental-detail__period">
                  <RentalPeriod period={order.period} days={order.pricing.days} />
                </div>
                <p className="rental-block__note">
                  {order.period
                    ? `Nhận ngày ${formatFullDate(order.period.startDate)}, trả ngày ${formatFullDate(order.period.endDate)}.`
                    : 'Ngày nhận và ngày trả được ghi khi người thuê xác nhận đã nhận đồ chơi.'}
                </p>
              </section>

              <RentalDeliveryCard order={order} isRenter={isRenter} />

              <RentalHandoverRecord order={order} />
              <RentalReturnRecord order={order} isOwner={isOwner} />
              <RentalSettlementRecord order={order} isOwner={isOwner} />

              <section className="rental-block" aria-labelledby="money-title">
                <h2 id="money-title" className="rental-section-title">
                  Giá thuê
                </h2>
                <dl className="rental-money">
                  <div>
                    <dt>
                      Tiền thuê ({formatVnd(pricing.dailyRate)} × {pricing.days} ngày)
                    </dt>
                    <dd>{formatVnd(pricing.rentalFee)}</dd>
                  </div>
                  <div>
                    <dt>Tiền cọc (hoàn lại khi trả đồ)</dt>
                    <dd>{formatVnd(pricing.depositAmount)}</dd>
                  </div>
                  <div className="rental-money__total">
                    <dt>Người thuê thanh toán</dt>
                    <dd>{formatVnd(pricing.totalPayable)}</dd>
                  </div>
                </dl>
                {showOwnerEstimate && (
                  <dl className="rental-money rental-money--owner">
                    <div>
                      <dt>Tiền thuê</dt>
                      <dd>{formatVnd(pricing.rentalFee)}</dd>
                    </div>
                    <div>
                      <dt>Phí nền tảng {formatPercent(pricing.platformFeeRate)}</dt>
                      <dd>−{formatVnd(pricing.platformFee)}</dd>
                    </div>
                    <div className="rental-money__total">
                      <dt>Dự kiến bạn nhận khi hoàn tất</dt>
                      <dd>{formatVnd(ownerReceives)}</dd>
                    </div>
                  </dl>
                )}
                {showOwnerEstimate && (
                  <p className="rental-block__note">
                    Tiền nằm trong ví ký quỹ ToyFlow cho đến khi bạn nhận lại đồ. Phí trả trễ (nếu có) được cộng thêm
                    cho bạn khi quyết toán.
                  </p>
                )}
              </section>

              {order.financialBreakdown && <RentalFinancialBreakdown breakdown={order.financialBreakdown} />}

              <section className="rental-block" aria-labelledby="history-title">
                <h2 id="history-title" className="rental-section-title">
                  Lịch sử đơn
                </h2>
                <RentalTimeline entries={order.timeline ?? []} />
              </section>
            </div>
          </div>
        )}
      </div>
    </AccountLayout>
  )
}
