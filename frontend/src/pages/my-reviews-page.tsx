import { useQuery } from '@tanstack/react-query'
import { Pagination } from 'antd'
import { CalendarClock, ChevronRight, Handshake, Home, MessageCircle, PackageCheck } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { QueryErrorAlert } from '../components/common'
import { profileQuery } from '../features/profile/profile-queries'
import { ReviewItem, ReviewListSkeleton } from '../features/reviews/components/review-item'
import {
  REVIEWS_PAGE_SIZE,
  useReviewWindowDays,
  userReviewsQuery,
  type ReceivedRole,
} from '../features/reviews/reviews-api'
import { AccountLayout } from '../layouts/account/account-layout'
import { PATHS } from '../routes/paths'

const ROLE_TABS: { key: ReceivedRole | undefined; label: string }[] = [
  { key: undefined, label: 'Tất cả' },
  { key: 'owner', label: 'Khi cho thuê' },
  { key: 'renter', label: 'Khi đi thuê' },
  { key: 'seller', label: 'Khi bán' },
]

/** Việc người dùng làm được để nhận đánh giá tốt; hiển thị ở cột bên phải */
const REVIEW_TIPS = [
  { icon: Handshake, title: 'Giao nhận đúng hẹn', hint: 'Đến đúng giờ đã hẹn, báo trước nếu có thay đổi.' },
  { icon: PackageCheck, title: 'Giữ đồ chơi như lúc nhận', hint: 'Vệ sinh, đủ phụ kiện khi trả hoặc khi giao.' },
  { icon: MessageCircle, title: 'Trả lời tin nhắn nhanh', hint: 'Bên kia yên tâm hơn khi được phản hồi sớm.' },
]

/** Nhãn vai của người viết: đánh giá nhận khi cho thuê là do người thuê viết, khi bán là do người mua viết */
const WRITER_ROLE = { RENTER_TO_OWNER: 'Người thuê', OWNER_TO_RENTER: 'Chủ đồ', BUYER_TO_SELLER: 'Người mua' } as const

const parseRole = (value: string | null): ReceivedRole | undefined =>
  value === 'owner' || value === 'renter' || value === 'seller' ? value : undefined

const parsePage = (value: string | null) => {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : 1
}

/** Đánh giá người khác để lại cho mình sau các đơn thuê và đơn bán (GET /users/:id/reviews), lọc theo vai */
export function MyReviewsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const role = parseRole(searchParams.get('role'))
  const page = parsePage(searchParams.get('page'))
  const profile = useQuery(profileQuery)
  const userId = profile.data?.id ?? ''
  const list = useQuery({ ...userReviewsQuery(userId, role, page), enabled: Boolean(userId) })
  const windowDays = useReviewWindowDays()

  useEffect(() => {
    document.title = 'Đánh giá nhận được | ToyFlow'
  }, [])

  const setFilter = (next: { role?: ReceivedRole; page?: number }) => {
    const params = new URLSearchParams()
    if (next.role) params.set('role', next.role)
    if (next.page && next.page > 1) params.set('page', String(next.page))
    setSearchParams(params, { replace: true })
  }

  const error = profile.error ?? list.error
  const total = list.data?.total ?? 0

  return (
    <AccountLayout activeItem="reviews">
      <div className="reviews-page">
        <nav aria-label="Breadcrumb" className="tf-breadcrumb">
          <Link to={PATHS.home} className="tf-breadcrumb__link">
            <Home aria-hidden /> Trang chủ
          </Link>
          <ChevronRight aria-hidden />
          <span aria-current="page" className="tf-breadcrumb__current">
            Đánh giá nhận được
          </span>
        </nav>

        <header className="listings-header">
          <div className="listings-header__text">
            <h1 className="listings-header__title">Đánh giá nhận được</h1>
            <p className="listings-header__lead">Những gì người thuê, chủ đồ và người mua nói về bạn sau mỗi đơn thuê, đơn bán hoàn tất.</p>
          </div>
        </header>

        <div className="verify-layout">
          <div className="reviews-page__main">
            <div className="reviews-page__tabs" role="tablist" aria-label="Lọc theo vai trò">
              {ROLE_TABS.map((tab) => (
                <button
                  key={tab.label}
                  type="button"
                  role="tab"
                  aria-selected={role === tab.key}
                  className={`reviews-page__tab ${role === tab.key ? 'is-active' : ''}`}
                  onClick={() => setFilter({ role: tab.key })}
                >
                  {tab.label}
                  {role === tab.key && list.data && <span className="reviews-page__tab-count">{total}</span>}
                </button>
              ))}
            </div>

            {error ? (
              <QueryErrorAlert
                error={error}
                onRetry={() => void (profile.isError ? profile.refetch() : list.refetch())}
              />
            ) : !list.data ? (
              <ReviewListSkeleton rows={4} />
            ) : list.data.items.length === 0 ? (
              <div className="reviews-page__empty">
                <p className="reviews-page__empty-title">Chưa có đánh giá nào</p>
                <p>Khi một đơn thuê hoàn tất, người thuê hoặc chủ đồ sẽ đánh giá bạn và đánh giá hiện ở đây.</p>
                <Link to={PATHS.myRentals} className="reviews-page__empty-link">
                  Xem đơn thuê của tôi <ChevronRight aria-hidden />
                </Link>
              </div>
            ) : (
              <>
                <ul className="review-list" aria-busy={list.isPlaceholderData}>
                  {list.data.items.map((review, index) => (
                    <ReviewItem
                      key={review.id}
                      review={review}
                      index={index}
                      roleLabel={WRITER_ROLE[review.direction]}
                    />
                  ))}
                </ul>
                {total > REVIEWS_PAGE_SIZE && (
                  <Pagination
                    className="review-pagination"
                    current={page}
                    pageSize={REVIEWS_PAGE_SIZE}
                    total={total}
                    showSizeChanger={false}
                    onChange={(next) => setFilter({ role, page: next })}
                  />
                )}
              </>
            )}
          </div>

          <aside className="verify-guide">
            <section className="tf-card tf-card--side" aria-labelledby="review-tips-title">
              <h2 id="review-tips-title" className="tf-section-title tf-section-title--sm">
                Để nhận đánh giá tốt
              </h2>
              <ul className="verify-tips">
                {REVIEW_TIPS.map(({ icon: Icon, title, hint }) => (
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

            <section className="tf-card tf-card--side" aria-labelledby="review-window-title">
              <h2 id="review-window-title" className="reviews-page__note-title">
                <CalendarClock aria-hidden />
                Hạn đánh giá {windowDays} ngày
              </h2>
              <p className="reviews-page__note-text">
                Sau khi đơn hoàn tất, mỗi bên có {windowDays} ngày để đánh giá nhau. Đánh giá đã gửi không sửa hay xoá được.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </AccountLayout>
  )
}
