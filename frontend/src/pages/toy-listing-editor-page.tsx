import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronRight, Home } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { RelistDraftError } from '../features/toy-box/components/relist-draft-error'
import { RelistDraftNotice } from '../features/toy-box/components/relist-draft-notice'
import { draftToListingValues, parseRelistListingType, TOY_BOX_PARAM } from '../features/toy-box/relist-prefill'
import { markToyBoxItemRelisted } from '../features/toy-box/toy-box-api'
import { relistDraftQuery, TOY_BOX_ROOT_KEY } from '../features/toy-box/toy-box-queries'
import { DonationPostEditForm } from '../features/donations/components/donation-post-edit-form'
import { ToyListingForm } from '../features/toy-listings/components/toy-listing-form'
import { getListingErrorMessage, isUnauthorizedError, type ToyListing } from '../features/toy-listings/toy-listing-api'
import { displayCode } from '../features/toy-listings/listing-display'
import { categoriesQuery, MY_LISTINGS_ROOT_KEY, myListingQuery } from '../features/toy-listings/toy-listing-queries'
import { profileQuery } from '../features/profile/profile-queries'
import { AccountLayout } from '../layouts/account/account-layout'
import { PATHS, toyListingEditPath } from '../routes/paths'

const TOAST_DURATION_MS = 4000

/** Một trang cho cả tạo mới (/listings/new) và chỉnh sửa (/listings/:toyId/edit) */
export function ToyListingEditorPage() {
  const { toyId } = useParams<{ toyId: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const isEdit = Boolean(toyId)
  const code = toyId ? displayCode(toyId) : undefined
  // UC38: /listings/new?fromToyBox=<itemId>&type=rent|sell mở form điền sẵn từ món trong Toy box
  const [searchParams] = useSearchParams()
  const toyBoxItemId = isEdit ? null : searchParams.get(TOY_BOX_PARAM)

  // Dữ liệu đã được loader của route tải sẵn vào cache; useQuery chỉ đọc lại và theo dõi trạng thái
  const categoriesResult = useQuery(categoriesQuery)
  const listingQuery = useQuery({ ...myListingQuery(toyId ?? ''), enabled: isEdit })
  const listing = listingQuery.data ?? undefined
  const draftQuery = useQuery({ ...relistDraftQuery(toyBoxItemId ?? ''), enabled: Boolean(toyBoxItemId) })
  const draft = toyBoxItemId ? draftQuery.data : undefined
  // MSG17 / GB-06: chỉ người đã xác minh danh tính mới đăng tin; báo ngay khi mở form thay vì lúc gửi.
  // Không tải được hồ sơ thì vẫn hiện form: backend vẫn chặn bằng USER_NOT_VERIFIED.
  const profileResult = useQuery({ ...profileQuery, enabled: !isEdit })
  const mustVerify = !isEdit && profileResult.data !== undefined && profileResult.data.verificationStatus !== 'verified'

  const justCreated = (location.state as { justCreated?: boolean } | null)?.justCreated === true
  const [toast, setToast] = useState<string | null>(null)
  // /listings/new và /listings/:toyId/edit dùng chung một instance: xử lý mỗi lần điều hướng (location.key)
  const [handledKey, setHandledKey] = useState<string | null>(null)
  if (justCreated && handledKey !== location.key) {
    setHandledKey(location.key)
    setToast('Đăng tin thành công! Tin đang ở trạng thái chờ duyệt.')
  }

  // Xoá state để tải lại trang không hiện lại thông báo
  useEffect(() => {
    if (justCreated) navigate(location.pathname, { replace: true, state: null })
  }, [justCreated, location.pathname, navigate])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_DURATION_MS)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    document.title = `${isEdit ? 'Chỉnh sửa tin đăng' : 'Đăng tin đồ chơi'} - ToyFlow`
  }, [isEdit])

  const handleSaved = (saved: ToyListing) => {
    // Cập nhật cache để loader của trang sửa không phải gọi lại API
    queryClient.setQueryData(myListingQuery(saved.id).queryKey, saved)
    void queryClient.invalidateQueries({ queryKey: MY_LISTINGS_ROOT_KEY })
    if (isEdit)
      setToast(
        saved.status === 'pending'
          ? `Đã lưu thay đổi. Tin ${displayCode(saved.id)} đang chờ Quản trị viên duyệt.`
          : saved.status === 'hidden'
            ? `Đã lưu thay đổi. Tin ${displayCode(saved.id)} vẫn đang ẩn, bấm "Hiện lại" ở Tin đăng của tôi để gửi duyệt.`
            : `Cập nhật tin thành công! Tin ${displayCode(saved.id)} đã được lưu an toàn.`,
      )
    else {
      // Gắn tin mới với món trong Toy box; lỗi gắn không ảnh hưởng tin đã tạo (món vẫn ở Toy box)
      if (toyBoxItemId) {
        void markToyBoxItemRelisted(toyBoxItemId, saved.id)
          .catch(() => undefined)
          .finally(() => void queryClient.invalidateQueries({ queryKey: TOY_BOX_ROOT_KEY }))
      }
      navigate(toyListingEditPath(saved.id), { state: { justCreated: true } })
    }
  }

  const loadError = categoriesResult.error ?? listingQuery.error

  return (
    <AccountLayout activeItem="listings">
      <nav aria-label="Breadcrumb" className="tf-breadcrumb">
        <Link to={PATHS.home} className="tf-breadcrumb__link">
          <Home aria-hidden /> Trang chủ
        </Link>
        <ChevronRight aria-hidden />
        <Link to={PATHS.myListings} className="tf-breadcrumb__link">
          Tin đăng của tôi
        </Link>
        <ChevronRight aria-hidden />
        <span aria-current="page" className="tf-breadcrumb__current">
          {isEdit ? `Chỉnh sửa tin đăng ${code}` : 'Đăng tin mới'}
        </span>
      </nav>

      <div className="editor-header">
        <div className="editor-header__text">
          <div className="editor-header__title-row">
            <h1 className="editor-header__title">Đăng tin đồ chơi</h1>
          </div>
          <p className="editor-header__lead">
            Điền thông tin chi tiết về món đồ chơi. Tin đăng sẽ hiện lên sàn sau khi ToyFlow xem qua, để bảo đảm an toàn cho các bé.
          </p>
        </div>
      </div>

      {loadError ? (
        <div className="tf-card load-state load-state--error" role="alert">
          <p>{getListingErrorMessage(loadError)}</p>
          {isUnauthorizedError(loadError) ? (
            <Link to={PATHS.login} state={{ from: location.pathname }} className="tf-btn tf-btn--primary tf-btn--inline">
              Đăng nhập
            </Link>
          ) : (
            <button
              type="button"
              className="tf-btn tf-btn--soft tf-btn--inline"
              onClick={() => void Promise.all([categoriesResult.refetch(), listingQuery.refetch()])}
            >
              Thử lại
            </button>
          )}
        </div>
      ) : mustVerify ? (
        <div className="tf-card load-state" role="alert">
          <p>Vui lòng xác minh danh tính trước khi tiếp tục.</p>
          <Link to={PATHS.identityVerification} className="tf-btn tf-btn--primary tf-btn--inline">
            Xác minh danh tính
          </Link>
        </div>
      ) : toyBoxItemId && draftQuery.isError ? (
        <RelistDraftError error={draftQuery.error} onRetry={() => void draftQuery.refetch()} />
      ) : toyBoxItemId && draftQuery.isPending ? (
        <div className="tf-card load-state">Đang tải thông tin món đồ từ Tủ đồ chơi...</div>
      ) : isEdit && listingQuery.isPending ? (
        <div className="tf-card load-state">Đang tải tin đăng...</div>
      ) : isEdit && !listing ? (
        <div className="tf-card load-state">Không tìm thấy tin đăng này trong danh sách tin của bạn.</div>
      ) : listing?.listingType === 'donate' && listing.status === 'hidden' ? (
        // Tin tặng bị từ chối (hoặc bị ẩn): sửa bằng form quyên góp (không có giá) rồi gửi duyệt lại
        <DonationPostEditForm
          key={listing.id}
          listing={listing}
          categories={categoriesResult.data ?? []}
          categoriesLoading={categoriesResult.isPending}
          onSaved={handleSaved}
        />
      ) : listing?.listingType === 'donate' ? (
        // Tin tặng không có giá: form đăng tin (cho thuê / bán) sẽ đổi nhầm loại tin
        <div className="tf-card load-state">
          <p>
            {listing.status === 'pending'
              ? 'Tin tặng đang chờ Quản trị viên duyệt.'
              : 'Tin tặng đang hiển thị không chỉnh sửa ở đây.'}{' '}
            Theo dõi các yêu cầu nhận đồ trong mục Quyên góp của tôi.
          </p>
          <Link to={PATHS.myDonations} className="tf-btn tf-btn--soft tf-btn--inline">
            Quyên góp của tôi
          </Link>
        </div>
      ) : (
        <ToyListingForm
          key={listing?.id ?? toyBoxItemId ?? 'new'}
          listing={listing}
          initialValues={
            draft ? draftToListingValues(draft, parseRelistListingType(searchParams.get('type'), draft)) : undefined
          }
          notice={draft ? <RelistDraftNotice draft={draft} /> : undefined}
          categories={categoriesResult.data ?? []}
          categoriesLoading={categoriesResult.isPending}
          categoriesLoaded={categoriesResult.isSuccess}
          onSaved={handleSaved}
        />
      )}

      <div className={`tf-toast ${toast ? 'is-visible' : ''}`} role="status" aria-live="polite">
        <span className="tf-toast__icon">
          <Check aria-hidden />
        </span>
        <span className="tf-toast__text">{toast}</span>
      </div>
    </AccountLayout>
  )
}
