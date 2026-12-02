import { useQuery } from '@tanstack/react-query'
import { ChevronRight, EyeOff, Heart, Home, Search } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { QueryErrorAlert } from '../components/common'
import { favoritesListQuery } from '../features/favorites/favorites-api'
import { ToyCard, ToyCardSkeleton } from '../features/home/components/toy-card'
import { useCategoryLookup } from '../features/home/hooks/use-category-lookup'
import { AccountLayout } from '../layouts/account/account-layout'
import { PATHS } from '../routes/paths'

/** Lưới hẹp hơn lưới trang chủ vì nằm cạnh sidebar tài khoản */
const FAVORITES_GRID = 'grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'

/** Đồ chơi người dùng đã bấm ♡ (GET /favorites), mới lưu trước; bỏ ♡ ngay trên thẻ để xoá khỏi danh sách */
export function FavoritesPage() {
  const favorites = useQuery(favoritesListQuery)
  const categoryById = useCategoryLookup()
  const items = favorites.data?.items ?? []
  const hiddenCount = favorites.data?.hiddenCount ?? 0

  useEffect(() => {
    document.title = 'Danh sách yêu thích - ToyFlow'
  }, [])

  return (
    <AccountLayout activeItem="favorites">
      <nav aria-label="Breadcrumb" className="tf-breadcrumb">
        <Link to={PATHS.home} className="tf-breadcrumb__link">
          <Home aria-hidden /> Trang chủ
        </Link>
        <ChevronRight aria-hidden />
        <span aria-current="page" className="tf-breadcrumb__current">
          Danh sách yêu thích
        </span>
      </nav>

      <header className="listings-header">
        <div className="listings-header__text">
          <h1 className="listings-header__title">Danh sách yêu thích</h1>
          <p className="listings-header__lead">
            Đồ chơi bạn đã bấm ♡. Bấm ♡ lần nữa trên thẻ để bỏ khỏi danh sách.
          </p>
        </div>
        {items.length > 0 && (
          <p className="favorites-count tabular-nums" aria-live="polite">
            {items.length} món
          </p>
        )}
      </header>

      {favorites.isError ? (
        <QueryErrorAlert error={favorites.error} onRetry={() => void favorites.refetch()} />
      ) : favorites.isPending ? (
        <div className={FAVORITES_GRID} aria-busy="true">
          {Array.from({ length: 8 }, (_, index) => (
            <ToyCardSkeleton key={index} />
          ))}
        </div>
      ) : (
        <>
          {hiddenCount > 0 && (
            <p className="favorites-hidden-note">
              <EyeOff aria-hidden />
              {hiddenCount} món bạn đã lưu không còn hiển thị (chủ đồ đã ẩn tin hoặc đã bán) nên không hiện ở đây.
            </p>
          )}

          {items.length === 0 ? (
            <div className="favorites-empty">
              <span className="favorites-empty__icon">
                <Heart aria-hidden />
              </span>
              <p className="favorites-empty__title">Chưa có món nào trong danh sách</p>
              <p className="favorites-empty__text">
                Bấm ♡ ở góc ảnh đồ chơi để lưu lại, so sánh và quay lại thuê hoặc mua sau.
              </p>
              <Link to={PATHS.browseToys} className="tf-btn tf-btn--primary favorites-empty__action">
                <Search aria-hidden /> Tìm đồ chơi
              </Link>
            </div>
          ) : (
            <div className={FAVORITES_GRID}>
              {items.map((toy) => (
                <ToyCard key={toy.id} toy={toy} category={categoryById.get(toy.categoryId)} />
              ))}
            </div>
          )}
        </>
      )}
    </AccountLayout>
  )
}
