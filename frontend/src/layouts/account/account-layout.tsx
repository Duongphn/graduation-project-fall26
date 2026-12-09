import type { ReactNode } from 'react'
import { SiteLayout } from '../site/site-layout'
import { AccountNav, type AccountNavKey } from './account-nav'

interface AccountLayoutProps {
  activeItem: AccountNavKey
  children: ReactNode
}

/**
 * Khung trang tài khoản: dùng chung header/footer với cả site (tìm kiếm, thông báo, tin nhắn, đăng đồ
 * luôn ở trên cùng), thêm hàng chip để chuyển giữa các trang tài khoản.
 */
export function AccountLayout({ activeItem, children }: AccountLayoutProps) {
  return (
    <SiteLayout>
      <div className="account-layout">
        <div className="home-container">
          <AccountNav activeKey={activeItem} />
          <div className="account-content">{children}</div>
        </div>
      </div>
    </SiteLayout>
  )
}
