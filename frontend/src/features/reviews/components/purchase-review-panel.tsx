import { useQuery } from '@tanstack/react-query'
import { Clock } from 'lucide-react'
import { QueryErrorAlert } from '../../../components/common'
import type { PurchaseOrder } from '../../purchases/purchase-api'
import { formatDateTime, formatRemaining } from '../../rentals/rental-display'
import { orderReviewsQuery, useReviewWindowDays } from '../reviews-api'
import { ReviewItem } from './review-item'
import { MyReview, ReviewForm } from './rental-review-panel'

interface PurchaseReviewPanelProps {
  order: PurchaseOrder
  isBuyer: boolean
  now: number
}

/**
 * Đánh giá sau khi đơn mua hoàn tất (UC24): chỉ người mua chấm người bán và món đồ, một lần, trong số ngày
 * Admin cấu hình (mặc định 14) sau khi đơn hoàn tất. Người bán không chấm người mua: họ chỉ xem đánh giá nhận được.
 * Chỉ hiện khi đơn COMPLETED.
 */
export function PurchaseReviewPanel({ order, isBuyer, now }: PurchaseReviewPanelProps) {
  const reviews = useQuery(orderReviewsQuery(order.id, 'purchase'))
  const windowDays = useReviewWindowDays()

  if (reviews.isPending) {
    return <section className="review-panel review-panel--loading" aria-hidden />
  }
  if (reviews.isError) {
    return (
      <section className="review-panel">
        <QueryErrorAlert error={reviews.error} onRetry={() => void reviews.refetch()} />
      </section>
    )
  }

  const { myReview, theirReview, canReview, reviewDeadline } = reviews.data
  const remaining = reviewDeadline ? formatRemaining(reviewDeadline, now) : null

  if (!isBuyer) {
    return (
      <section className="review-panel" aria-labelledby="review-panel-title">
        <header className="review-panel__head">
          <p className="review-panel__eyebrow">Đánh giá giao dịch</p>
          <h2 id="review-panel-title" className="review-panel__title">
            Đánh giá người mua dành cho bạn
          </h2>
        </header>
        {theirReview ? (
          <ul className="review-list">
            <ReviewItem review={theirReview} />
          </ul>
        ) : (
          <p className="review-panel__text">
            Người mua chưa đánh giá. Người mua có {windowDays} ngày sau khi đơn hoàn tất để đánh giá bạn và món đồ.
          </p>
        )}
      </section>
    )
  }

  return (
    <section className="review-panel" aria-labelledby="review-panel-title">
      <header className="review-panel__head">
        <p className="review-panel__eyebrow">Đánh giá giao dịch</p>
        <h2 id="review-panel-title" className="review-panel__title">
          {myReview ? 'Bạn đã đánh giá' : canReview ? 'Bạn thấy người bán và món đồ thế nào?' : 'Đã hết hạn đánh giá'}
        </h2>
        {canReview && reviewDeadline && remaining && (
          <p className="review-panel__due">
            <Clock aria-hidden />
            Hạn đánh giá {formatDateTime(reviewDeadline)} · <strong>{remaining}</strong>
          </p>
        )}
      </header>

      {canReview ? (
        <ReviewForm
          kind="purchase"
          orderId={order.id}
          toyId={order.toyId}
          ratesToy
          counterpart="người bán"
          userLabel="Người bán: mô tả trung thực, đóng gói cẩn thận, gửi hàng đúng hẹn"
          placeholder="VD: Món đồ đúng như ảnh, người bán đóng gói kỹ và gửi hàng nhanh."
        />
      ) : myReview ? (
        <MyReview review={myReview} />
      ) : (
        <p className="review-panel__text">
          Người mua có {windowDays} ngày sau khi đơn hoàn tất để đánh giá. Đơn này đã quá thời hạn đó.
        </p>
      )}
    </section>
  )
}
