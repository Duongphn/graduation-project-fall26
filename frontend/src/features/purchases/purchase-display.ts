import type { DeliveryAddress, DeliveryMethod, PurchaseHistoryEntry, PurchaseOrder, PurchaseRole, PurchaseStatus } from './purchase-api'

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  PENDING: 'Chờ thanh toán',
  PAID: 'Đã thanh toán',
  SHIPPING: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã huỷ',
  DISPUTING: 'Đang khiếu nại',
}

export const PURCHASE_STATUS_TONES: Record<PurchaseStatus, string> = {
  PENDING: 'bg-tf-surface text-tf-ink-muted',
  PAID: 'bg-amber-50 text-amber-800',
  SHIPPING: 'bg-sky-50 text-sky-800',
  DELIVERED: 'bg-indigo-50 text-indigo-800',
  COMPLETED: 'bg-emerald-50 text-emerald-800',
  CANCELLED: 'bg-tf-surface text-tf-ink-muted',
  DISPUTING: 'bg-red-50 text-red-700',
}

/** Trạng thái lọc được ở danh sách đơn; PENDING và DISPUTING chưa luồng nào tạo ra */
export const PURCHASE_FILTER_STATUSES = ['PAID', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'CANCELLED'] as const satisfies readonly PurchaseStatus[]

/** Người làm mỗi lần đổi trạng thái: "Người bán · Trần B", hoặc "Hệ thống" */
export function historyActor(entry: PurchaseHistoryEntry, order: PurchaseOrder): string {
  if (entry.by === 'SYSTEM') return 'Hệ thống'
  if (entry.by === 'ADMIN') return 'Quản trị viên'
  const [role, name] = entry.by === 'BUYER' ? ['Người mua', order.buyerName] : ['Người bán', order.sellerName]
  return name ? `${role} · ${name}` : role
}

export const DELIVERY_METHOD_LABELS: Record<DeliveryMethod, string> = {
  DELIVERY: 'Giao tận nơi',
  LOCAL_PICKUP: 'Tự đến lấy',
}

/** Việc người xem cần làm tiếp với đơn này (undefined: không có) */
export function nextAction(order: PurchaseOrder, role: PurchaseRole): string | undefined {
  if (role === 'seller' && order.status === 'PAID') return 'Cần gửi hàng'
  if (role === 'buyer' && order.status === 'SHIPPING') return 'Gửi ảnh nhận hàng'
  if (role === 'buyer' && order.status === 'DELIVERED') return 'Xác nhận đã nhận'
  return undefined
}

/** Lý do huỷ chọn nhanh trong hộp huỷ đơn mua, theo vai người xem */
export const PURCHASE_CANCEL_REASON_PRESETS: Record<PurchaseRole, readonly string[]> = {
  buyer: [
    'Mình đổi ý, không còn cần món đồ này nữa.',
    'Mình đã tìm được món đồ chơi khác phù hợp hơn.',
    'Mình đặt nhầm địa chỉ hoặc cách nhận hàng.',
  ],
  seller: [
    'Đồ chơi bị hỏng, không còn bán được.',
    'Món đồ đã được bán ở nơi khác.',
    'Mình không sắp xếp được việc gửi hàng.',
  ],
}

/** "12 Lý Thường Kiệt, Phường Hoàn Kiếm, Hà Nội" — bỏ phần trống */
export const formatAddress = (address: DeliveryAddress) =>
  [address.street, address.ward, address.district, address.province].filter(Boolean).join(', ')

/** Đơn vị vận chuyển cho ô chọn của người bán; "Giao trực tiếp" không cần mã vận đơn */
export const CARRIERS = [
  'Giao Hàng Nhanh (GHN)',
  'Giao Hàng Tiết Kiệm (GHTK)',
  'Viettel Post',
  'J&T Express',
  'SPX Express',
  'Ahamove / Grab Express',
  'Giao trực tiếp',
] as const

export const HAND_DELIVERY = 'Giao trực tiếp'

/** 34 tỉnh, thành sau sắp xếp năm 2025 — gợi ý cho ô Tỉnh/Thành phố (vẫn gõ tự do được) */
export const PROVINCES = [
  'Hà Nội',
  'TP. Hồ Chí Minh',
  'Hải Phòng',
  'Đà Nẵng',
  'Cần Thơ',
  'Huế',
  'An Giang',
  'Bắc Ninh',
  'Cà Mau',
  'Cao Bằng',
  'Đắk Lắk',
  'Điện Biên',
  'Đồng Nai',
  'Đồng Tháp',
  'Gia Lai',
  'Hà Tĩnh',
  'Hưng Yên',
  'Khánh Hòa',
  'Lai Châu',
  'Lâm Đồng',
  'Lạng Sơn',
  'Lào Cai',
  'Nghệ An',
  'Ninh Bình',
  'Phú Thọ',
  'Quảng Ngãi',
  'Quảng Ninh',
  'Quảng Trị',
  'Sơn La',
  'Tây Ninh',
  'Thái Nguyên',
  'Thanh Hóa',
  'Tuyên Quang',
  'Vĩnh Long',
] as const
