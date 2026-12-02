import { useQuery } from '@tanstack/react-query'
import { App } from 'antd'
import { Heart } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useIsSignedIn } from '../../../hooks/use-is-signed-in'
import { PATHS } from '../../../routes/paths'
import { getApiErrorMessage } from '../../../services/http-client'
import { favoriteIdsQuery, useToggleFavorite } from '../favorites-api'

interface FavoriteButtonProps {
  toyId: string
  toyTitle: string
  className?: string
}

/**
 * Nút ♡ trên thẻ đồ chơi. Khách → sang trang đăng nhập (đăng nhập xong quay lại trang đang xem);
 * đã đăng nhập → lưu/bỏ lưu vào danh sách yêu thích của tài khoản.
 */
export function FavoriteButton({ toyId, toyTitle, className = '' }: FavoriteButtonProps) {
  const { message } = App.useApp()
  const isSignedIn = useIsSignedIn()
  const favoriteIds = useQuery({ ...favoriteIdsQuery, enabled: isSignedIn })
  const toggle = useToggleFavorite()
  const navigate = useNavigate()
  const location = useLocation()
  const isFavorite = isSignedIn && (favoriteIds.data?.includes(toyId) ?? false)

  const handleClick = () => {
    if (!isSignedIn) {
      navigate(PATHS.login, { state: { from: location.pathname + location.search } })
      return
    }
    toggle.mutate(
      { toyId, save: !isFavorite },
      {
        onSuccess: () => {
          if (!isFavorite) message.success('Đã thêm vào danh sách yêu thích')
        },
        onError: (error) => message.error(getApiErrorMessage(error)),
      },
    )
  }

  return (
    <button
      type="button"
      className={`grid size-8 cursor-pointer place-items-center rounded-full bg-white/95 shadow-sm transition-[color,transform,background-color] duration-200 ease-out-quint hover:scale-110 hover:text-tf-error focus-ring active:scale-95 dark:bg-night-900/90 ${
        isFavorite
          ? 'text-tf-error dark:text-rose-400 dark:hover:text-rose-400'
          : 'text-tf-ink-muted dark:text-slate-300'
      } ${className}`}
      aria-pressed={isFavorite}
      aria-label={isFavorite ? `Bỏ "${toyTitle}" khỏi yêu thích` : `Thêm "${toyTitle}" vào yêu thích`}
      onClick={handleClick}
    >
      <Heart
        className={`size-4 transition-[fill,transform] duration-200 ${isFavorite ? 'scale-110 fill-current' : ''}`}
        aria-hidden
      />
    </button>
  )
}
