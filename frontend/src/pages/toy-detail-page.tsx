import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Home, ShoppingBag } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { OpenChatButton } from '../features/chat/components/open-chat-button'
import { RatingSummaryText } from '../features/reviews/components/star-rating'
import { ToyReviews } from '../features/reviews/components/toy-reviews'
import { RentalPolicy } from '../features/toy-catalog/components/rental-policy'
import { RequestDonationCard } from '../features/donations/components/request-donation-card'
import { FavoriteButton } from '../features/favorites/components/favorite-button'
import { RentalBookingCard } from '../features/toy-catalog/components/rental-booking-card'
import { SimilarToys } from '../features/toy-catalog/components/similar-toys'
import { ToyGallery } from '../features/toy-catalog/components/toy-gallery'
import { formatAgeRange, toCatalogSearch } from '../features/toy-catalog/catalog-search-params'
import type { ToyDetail } from '../features/toy-catalog/toy-catalog-api'
import { toyDetailQuery } from '../features/toy-catalog/toy-catalog-queries'
import { formatVnd } from '../features/toy-listings/format-vnd'
import { formatDate } from '../features/toy-listings/listing-display'
import { ReportButton } from '../features/violation-reports/components/ReportButton'
import { SiteLayout } from '../layouts/site/site-layout'
import { profileQuery } from '../features/profile/profile-queries'
import { useIsAdminAccount } from '../hooks/use-is-admin-account'
import { useIsSignedIn } from '../hooks/use-is-signed-in'
import { PATHS, toyBuyPath } from '../routes/paths'
import { getApiErrorCode, getApiErrorMessage } from '../services/http-client'
import { getCurrentUserId } from '../services/current-role'

const LISTING_LABELS: Record<ToyDetail['listingType'], string> = {
  rent: 'Cho thuê',
  sell: 'Bán lại',
  donate: 'Quyên góp',
}

const SPEC_LABELS: Record<ToyDetail['listingType'], string> = {
  rent: 'Cho thuê theo ngày',
  sell: 'Bán lại',
  donate: 'Tặng miễn phí',
}

/** "Mẹ Bảo Anh" → "BA": chữ cái đầu của hai từ cuối */
const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((word) => word.charAt(0))
    .join('')
    .toLocaleUpperCase('vi') || '?'

/** "Thường trả lời trong 45 phút / 3 giờ / 2 ngày" */
const responseText = (minutes: number) => {
  if (minutes < 60) return `Thường trả lời trong ${minutes} phút`
  const hours = Math.round(minutes / 60)
  return `Thường trả lời trong ${hours < 24 ? `${hours} giờ` : `${Math.round(hours / 24)} ngày`}`
}

function Shell({ crumb, children }: { crumb?: ToyDetail; children: ReactNode }) {
  return (
    <SiteLayout>
      <div className="home-container catalog-page toy-detail py-6 sm:py-8">
        <nav aria-label="Breadcrumb" className="tf-breadcrumb">
          <Link to={PATHS.home} className="tf-breadcrumb__link">
            <Home aria-hidden /> Trang chủ
          </Link>
          <ChevronRight aria-hidden />
          <Link to={PATHS.toys} className="tf-breadcrumb__link">
            Tìm đồ chơi
          </Link>
          {crumb && (
            <>
              <ChevronRight aria-hidden />
              <Link
                to={`${PATHS.toys}?${toCatalogSearch({ categoryId: crumb.category.id, page: 1 })}`}
                className="tf-breadcrumb__link"
              >
                {crumb.category.name}
              </Link>
              <ChevronRight aria-hidden />
              <span aria-current="page" className="tf-breadcrumb__current">
                {crumb.title}
              </span>
            </>
          )}
        </nav>
        {children}
      </div>
    </SiteLayout>
  )
}

function SpecsCard({ toy }: { toy: ToyDetail }) {
  const isRent = toy.listingType === 'rent'
  const specs: Array<[string, string]> = [
    ['Độ tuổi phù hợp', formatAgeRange(toy.ageRange)],
    ['Danh mục', toy.category.name],
    ['Tình trạng', toy.condition],
    ['Hình thức', SPEC_LABELS[toy.listingType]],
    ...(isRent && toy.depositPrice ? [['Tiền cọc', formatVnd(toy.depositPrice)] as [string, string]] : []),
    ['Ngày đăng', formatDate(toy.createdAt)],
  ]

  return (
    <section className="tf-card" aria-labelledby="specs-title">
      <h2 id="specs-title" className="tf-section-title tf-section-title--sm">
        Thông số
      </h2>
      <dl className="toy-specs">
        {specs.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

type DetailTab = 'description' | 'reviews' | 'policy'

/** Mô tả cho mọi tin; tin cho thuê có thêm Đánh giá và Chính sách thuê & cọc */
function DetailTabs({ toy }: { toy: ToyDetail }) {
  const [tab, setTab] = useState<DetailTab>('description')
  const reviewCount = toy.rating?.count ?? 0
  // Đánh giá đến từ đơn thuê đã hoàn tất, nên tin bán lại / quyên góp không có tab này
  const tabs: { key: DetailTab; label: string; count?: number }[] = [
    { key: 'description', label: 'Mô tả' },
    ...(toy.listingType === 'rent'
      ? [
          { key: 'reviews' as const, label: 'Đánh giá', count: reviewCount },
          { key: 'policy' as const, label: 'Chính sách thuê & cọc' },
        ]
      : []),
  ]

  return (
    <section className="tf-card detail-tabs">
      <div className="status-tabs detail-tabs__list" role="tablist" aria-label="Thông tin món đồ chơi">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`tab-${item.key}-trigger`}
            aria-selected={tab === item.key}
            aria-controls={`tab-${item.key}`}
            className={`status-tab ${tab === item.key ? 'is-active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
            {item.count !== undefined && item.count > 0 && <span className="status-tab__count">{item.count}</span>}
          </button>
        ))}
      </div>
      <div
        id={`tab-${tab}`}
        role="tabpanel"
        aria-labelledby={`tab-${tab}-trigger`}
        className="detail-tabs__panel"
      >
        {tab === 'description' ? (
          <p className="toy-description">{toy.description}</p>
        ) : tab === 'reviews' ? (
          <ToyReviews toyId={toy.id} rating={toy.rating} />
        ) : (
          <RentalPolicy dailyRate={toy.priceOrRate} deposit={toy.depositPrice} />
        )}
      </div>
    </section>
  )
}

export function OwnerCard({ toy }: { toy: ToyDetail }) {
  const isSignedIn = useIsSignedIn()
  // Admin không có hồ sơ người dùng (GET /users/profile trả 403 cho Admin)
  const isAdminAccount = useIsAdminAccount()
  const profile = useQuery({ ...profileQuery, enabled: isSignedIn && !isAdminAccount })
  // Chủ tin không nhắn tin với chính mình (server cũng chặn: CHAT_WITH_SELF)
  const isOwner = isSignedIn && profile.data?.id === toy.owner.id
  return (
    <section className="tf-card owner-card" aria-label="Chủ đồ chơi">
      {toy.owner.avatar ? (
        <img src={toy.owner.avatar} alt="" className="owner-card__avatar" />
      ) : (
        <span className="owner-card__avatar" aria-hidden>
          {initialsOf(toy.owner.displayName)}
        </span>
      )}
      <div className="owner-card__text">
        <span className="tf-caption">Chủ đồ chơi</span>
        <strong className="owner-card__name">{toy.owner.displayName}</strong>
        {toy.owner.rating && <RatingSummaryText rating={toy.owner.rating} />}
        {typeof toy.owner.responseMinutes === 'number' && (
          <span className="tf-caption">{responseText(toy.owner.responseMinutes)}</span>
        )}
      </div>
      {!isOwner && (
        <>
          <OpenChatButton kind="TOY" id={toy.id} className="tf-btn tf-btn--soft tf-btn--inline owner-card__chat" />
          {/* Cùng cách nhận biết chủ tin với nút báo cáo tin đăng: không chờ hồ sơ tải xong */}
          {getCurrentUserId() !== toy.owner.id && (
            <ReportButton
              target={{ kind: 'user', id: toy.owner.id, label: toy.owner.displayName }}
              className="owner-card__report"
              title="Báo cáo người dùng này"
            />
          )}
        </>
      )}
    </section>
  )
}

/** UC12: mua ngay bằng ví (trang /toys/:id/buy chọn cách nhận, xem phí giao rồi thanh toán vào ký quỹ) */
function BuyCard({ toy }: { toy: ToyDetail }) {
  const isOwnToy = getCurrentUserId() === toy.owner.id
  if (toy.sold) return <SoldCard toy={toy} />
  return (
    <section className="tf-card booking-card" aria-label="Mua lại">
      <p className="booking-card__price">
        <strong>{formatVnd(toy.priceOrRate)}</strong>
      </p>
      <p className="booking-card__row">
        <span>Tình trạng</span>
        <strong>{toy.condition}</strong>
      </p>
      {isOwnToy ? (
        <button type="button" className="tf-btn tf-btn--primary" disabled aria-describedby="buy-note">
          <ShoppingBag aria-hidden />
          Mua món này
        </button>
      ) : (
        <Link to={toyBuyPath(toy.id)} className="tf-btn tf-btn--primary" aria-describedby="buy-note">
          <ShoppingBag aria-hidden />
          Mua món này
        </Link>
      )}
      <p id="buy-note" className="booking-card__note">
        {isOwnToy
          ? 'Đây là tin của bạn.'
          : 'Thanh toán bằng ví ToyFlow, tiền được giữ ký quỹ tới khi bạn xác nhận đã nhận hàng.'}
      </p>
    </section>
  )
}

/** DEF-ST-87: món đã bán vẫn xem được (ảnh, mô tả, người bán) nhưng không còn nút mua */
function SoldCard({ toy }: { toy: ToyDetail }) {
  return (
    <section className="tf-card booking-card" aria-label="Đã bán">
      <p className="booking-card__price">
        <strong>{formatVnd(toy.priceOrRate)}</strong>
      </p>
      <p className="booking-card__row">
        <span>Trạng thái</span>
        <strong>Đã bán</strong>
      </p>
      <p className="booking-card__note">Món đồ chơi này đã được bán qua ToyFlow nên không thể mua nữa.</p>
      <Link to={`${PATHS.toys}?${toCatalogSearch({ type: 'sell', page: 1 })}`} className="tf-btn tf-btn--soft">
        Xem đồ chơi bán lại khác
      </Link>
    </section>
  )
}

function DetailSkeleton() {
  return (
    <div className="toy-detail__layout" aria-busy="true" aria-label="Đang tải món đồ chơi">
      <div className="toy-detail__main">
        <div className="skeleton-block toy-detail__skeleton-media" />
      </div>
      <div className="toy-detail__side">
        <div className="tf-card">
          <span className="skeleton-line" style={{ width: '25%' }} />
          <span className="skeleton-line skeleton-line--xl" style={{ width: '85%' }} />
          <span className="skeleton-line skeleton-line--lg" style={{ width: '45%' }} />
        </div>
      </div>
    </div>
  )
}

export function ToyDetailPage() {
  const { toyId = '' } = useParams()
  const detail = useQuery(toyDetailQuery(toyId))
  const toy = detail.data

  useEffect(() => {
    document.title = toy ? `${toy.title} | ToyFlow` : 'Đồ chơi | ToyFlow'
  }, [toy])

  if (detail.isPending) {
    return (
      <Shell>
        <DetailSkeleton />
      </Shell>
    )
  }

  if (detail.isError) {
    const code = getApiErrorCode(detail.error)
    const notFound = code === 'NOT_FOUND' || code === 'INVALID_TOY_ID'
    return (
      <Shell>
        <div className="tf-card load-state" role="alert">
          <p className="tf-section-title tf-section-title--md">
            {notFound ? 'Món đồ chơi này không còn trên ToyFlow.' : 'Chưa tải được món đồ chơi.'}
          </p>
          <p>
            {notFound
              ? 'Có thể chủ đồ chơi đã ẩn tin hoặc món đồ đã được bán.'
              : getApiErrorMessage(detail.error)}
          </p>
          {notFound ? (
            <Link to={PATHS.toys} className="tf-btn tf-btn--primary tf-btn--inline">
              Xem các món khác
            </Link>
          ) : (
            <button type="button" className="tf-btn tf-btn--soft tf-btn--inline" onClick={() => void detail.refetch()}>
              Thử lại
            </button>
          )}
        </div>
      </Shell>
    )
  }

  const data = detail.data
  const isRent = data.listingType === 'rent'
  const isDonate = data.listingType === 'donate'
  const label = LISTING_LABELS[data.listingType]
  const isOwnToy = getCurrentUserId() === data.owner.id
  const badge = <span className={`toy-detail__badge toy-detail__badge--${data.listingType}`}>{label}</span>

  return (
    <Shell crumb={data}>
      <div className="toy-detail__layout">
        <div className="toy-detail__main">
          <ToyGallery images={data.images} title={data.title} badge={badge} />
          <SpecsCard toy={data} />
          <DetailTabs toy={data} />
        </div>

        <aside className="toy-detail__side" aria-label="Thông tin chính">
          <header className="toy-detail__head">
            <span className={`tf-pill ${isRent ? 'tf-pill--primary' : 'tf-pill--secondary'}`}>{label}</span>
            {data.sold && <span className="tf-pill toy-detail__sold">Đã bán</span>}
            <h1 className="toy-detail__title">{data.title}</h1>
            {data.listingType === 'rent' && <RatingSummaryText rating={data.rating} />}
            <div className="toy-detail__actions">
              <FavoriteButton toyId={data.id} toyTitle={data.title} className="toy-detail__favorite" />
              {/* UC28: chủ tin không tự báo cáo tin của mình (server cũng chặn: CANNOT_REPORT_SELF) */}
              {!isOwnToy && (
                <ReportButton
                  target={{ kind: 'toy', id: data.id, label: data.title }}
                  className="toy-detail__action"
                  title="Báo cáo tin đăng vi phạm"
                >
                  Báo cáo
                </ReportButton>
              )}
            </div>
          </header>

          <OwnerCard toy={data} />
          <div id="dat-thue">
            {isDonate ? (
              <RequestDonationCard toyId={data.id} ownerId={data.owner.id} />
            ) : isRent ? (
              <RentalBookingCard toy={data} />
            ) : (
              <BuyCard toy={data} />
            )}
          </div>
        </aside>
      </div>

      <SimilarToys toy={data} />

      {/* Màn hẹp, tin cho thuê: giá và lối tới thẻ đặt thuê luôn trong tầm tay */}
      {isRent && (
        <div className="toy-detail__bar">
          <p className="toy-detail__bar-price">
            {formatVnd(data.priceOrRate)}
            <span> / ngày</span>
          </p>
          <a href="#dat-thue" className="tf-btn tf-btn--primary tf-btn--inline">
            Chọn số ngày thuê
          </a>
        </div>
      )}
    </Shell>
  )
}
