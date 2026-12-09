import { useLayoutEffect } from 'react'
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom'

/**
 * Trang có `scroll-behavior: smooth` (cho link #neo); riêng lúc chuyển trang thì tắt tạm, để trang mới
 * hiện ngay ở đầu thay vì cuộn dần lên. Đặt trước ScrollRestoration để chạy trước nó.
 */
function InstantScrollOnNavigate() {
  const { key } = useLocation()

  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.scrollBehavior = 'auto'
    const frame = requestAnimationFrame(() => {
      root.style.scrollBehavior = ''
    })
    return () => {
      cancelAnimationFrame(frame)
      root.style.scrollBehavior = ''
    }
  }, [key])

  return null
}

/**
 * Route gốc của toàn ứng dụng: mở trang mới (kể cả bấm sang món đồ chơi khác ngay trong trang chi tiết)
 * thì hiện ngay ở đầu trang; bấm Quay lại thì trở về đúng chỗ đang xem; link có #neo thì cuộn tới phần tử đó.
 */
export function RootRoute() {
  return (
    <>
      <InstantScrollOnNavigate />
      <ScrollRestoration />
      <Outlet />
    </>
  )
}
