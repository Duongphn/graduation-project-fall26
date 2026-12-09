import { Outlet, ScrollRestoration } from 'react-router-dom'

/**
 * Route gốc của toàn ứng dụng: mở trang mới (kể cả bấm sang món đồ chơi khác ngay trong trang chi tiết)
 * thì cuộn lên đầu; bấm Quay lại thì trở về đúng chỗ đang xem; link có #neo thì cuộn tới phần tử đó.
 */
export function RootRoute() {
  return (
    <>
      <ScrollRestoration />
      <Outlet />
    </>
  )
}
