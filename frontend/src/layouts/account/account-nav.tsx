import {
  Archive,
  CircleUserRound,
  Gift,
  HandHeart,
  Heart,
  KeyRound,
  Package,
  ReceiptText,
  ShoppingBag,
  Star,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useFavoriteCount } from '../../features/favorites/favorites-api'
import { PATHS } from '../../routes/paths'

export type AccountNavKey =
  | 'donations'
  | 'profile'
  | 'listings'
  | 'toyBox'
  | 'donationRequests'
  | 'rentals'
  | 'purchases'
  | 'wallet'
  | 'favorites'
  | 'reviews'
  | 'password'

interface AccountNavItem {
  key: AccountNavKey
  label: string
  icon: LucideIcon
  to: string
}

/** Thứ tự theo tần suất dùng: đơn hàng và đồ của mình trước, cài đặt tài khoản sau cùng */
const ACCOUNT_NAV_ITEMS: AccountNavItem[] = [
  { key: 'rentals', label: 'Đơn thuê', icon: ReceiptText, to: PATHS.myRentals },
  { key: 'purchases', label: 'Đơn mua bán', icon: ShoppingBag, to: PATHS.purchases },
  { key: 'listings', label: 'Đồ chơi của tôi', icon: Package, to: PATHS.myListings },
  { key: 'toyBox', label: 'Tủ đồ chơi', icon: Archive, to: PATHS.toyBox },
  { key: 'wallet', label: 'Ví', icon: Wallet, to: PATHS.wallet },
  { key: 'donations', label: 'Quyên góp', icon: HandHeart, to: PATHS.myDonations },
  { key: 'donationRequests', label: 'Xin nhận đồ', icon: Gift, to: PATHS.myDonationRequests },
  { key: 'favorites', label: 'Yêu thích', icon: Heart, to: PATHS.favorites },
  { key: 'reviews', label: 'Đánh giá', icon: Star, to: PATHS.myReviews },
  { key: 'profile', label: 'Hồ sơ', icon: CircleUserRound, to: PATHS.profile },
  { key: 'password', label: 'Đổi mật khẩu', icon: KeyRound, to: PATHS.changePassword },
]

/**
 * Điều hướng giữa các trang tài khoản: hàng chip ngang nằm dưới header của site,
 * cuộn ngang trên màn hẹp (thay cho sidebar dọc kiểu trang quản trị).
 */
export function AccountNav({ activeKey }: { activeKey: AccountNavKey }) {
  const navRef = useRef<HTMLElement>(null)
  const activeRef = useRef<HTMLAnchorElement>(null)
  const favoriteCount = useFavoriteCount()

  // Màn hẹp: chip đang chọn có thể nằm ngoài khung nhìn. Chỉ cuộn ngang hàng chip để đưa nó vào giữa;
  // không dùng scrollIntoView vì nó cuộn cả trang theo chiều dọc.
  useEffect(() => {
    const nav = navRef.current
    const active = activeRef.current
    if (!nav || !active) return
    if (nav.scrollWidth <= nav.clientWidth) return
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
  }, [activeKey])

  return (
    <nav ref={navRef} aria-label="Tài khoản của tôi" className="account-nav">
      <ul className="account-nav__list">
        {ACCOUNT_NAV_ITEMS.map(({ key, label, icon: Icon, to }) => {
          const active = key === activeKey
          return (
            <li key={key}>
              <Link
                ref={active ? activeRef : undefined}
                to={to}
                className={`account-nav__item ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                aria-label={key === 'favorites' && favoriteCount > 0 ? `${label}, ${favoriteCount} món` : undefined}
              >
                <Icon aria-hidden />
                {label}
                {key === 'favorites' && favoriteCount > 0 && (
                  <span className="account-nav__badge" aria-hidden>
                    {favoriteCount > 99 ? '99+' : favoriteCount}
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
