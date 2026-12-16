export const PATHS = {
  home: '/',
  login: '/login',
  register: '/register',
  forgotPassword: '/forgot-password',
  terms: '/terms',
  privacy: '/privacy',
  profile: '/profile',
  identityVerification: '/profile/verification',
  changePassword: '/profile/password',
  myListings: '/listings',
  newListing: '/listings/new',
  editListing: '/listings/:toyId/edit',
  toys: '/toys',
  toyDetail: '/toys/:toyId',
  charityOrganizations: '/organizations',
  charityOrganization: '/organizations/:organizationId',
  myDonations: '/donations',
  newDonation: '/donations/new',
  donationHistory: '/profile/donations',
  myDonation: '/donations/:requestId',
  myDonationRequests: '/donation-requests/mine',
  myDonationRequest: '/donation-requests/:requestId',
  rentalRequests: '/rentals/requests',
  rentalRequest: '/rentals/requests/:orderId',
  myRentals: '/rentals/mine',
  myReviews: '/profile/reviews',
  myRental: '/rentals/mine/:orderId',
  wallet: '/wallet',
  /** PayOS chuyển về đây sau khi thanh toán hoặc huỷ (PAYOS_RETURN_URL ở server) */
  walletTopupPayosResult: '/wallet/topup/payos-result',
  /** Trang mã VietQR của ToyFlow cho một giao dịch PayOS */
  walletPayosCheckout: '/wallet/topup/payos/:code',
  notifications: '/notifications',
  /** Hộp thư chat (UC25) */
  chat: '/chat',
  /** Phòng chat: đúng link máy chủ gửi trong thông báo CHAT_MESSAGE (services/chat.notifications.ts) */
  chatRoom: '/chat/:conversationId',
  /** UC12: trang Mua ngay của một tin bán lại */
  toyBuy: '/toys/:toyId/buy',
  /** UC12–13: đơn mua (người mua) và đơn bán (người bán); thông báo của server trỏ tới /purchases/:id */
  purchases: '/purchases',
  sales: '/purchases/sales',
  purchaseOrder: '/purchases/:orderId',
  // Các trang dưới đây chưa được xây — link trỏ sẵn đúng địa chỉ, tạm thời route `*` đưa về trang chủ
  browseToys: '/toys',
  // Menu "Thuê đồ chơi", "Mua lại", "Quyên góp": cuộn tới mục tương ứng ngay trên trang chủ, không sang trang
  // khác (trang /toys vẫn mở qua "Xem tất cả" của từng mục; /donations là trang của người tặng, cần đăng nhập)
  rentToys: '/#do-choi-cho-thue',
  resaleToys: '/#do-choi-mua-lai',
  donations: '/#do-choi-quyen-gop',
  favorites: '/favorites',
  /** UC38: đồ đã mua / được tặng, nhắc khi bé đã lớn (link của thông báo REMINDER từ server) */
  toyBox: '/toy-box',
  aiAdvisor: '/ai-advisor',
  help: '/help',
} as const

/** Neo các mục trên trang chủ mà menu chính trỏ tới */
export const RENT_TOYS_ANCHOR = 'do-choi-cho-thue'
export const RESALE_TOYS_ANCHOR = 'do-choi-mua-lai'
export const DONATE_TOYS_ANCHOR = 'do-choi-quyen-gop'

export const toyListingEditPath = (toyId: string) => PATHS.editListing.replace(':toyId', toyId)

export const charityOrganizationPath = (organizationId: string) =>
  PATHS.charityOrganization.replace(':organizationId', organizationId)

export const myRentalPath = (orderId: string) => PATHS.myRental.replace(':orderId', orderId)

export const rentalRequestPath = (orderId: string) => PATHS.rentalRequest.replace(':orderId', orderId)

export const chatRoomPath = (conversationId: string) => PATHS.chatRoom.replace(':conversationId', conversationId)

export const myDonationRequestPath =(requestId: string) =>
  PATHS.myDonationRequest.replace(':requestId', requestId)

export const myDonationPath = (requestId: string) => PATHS.myDonation.replace(':requestId', requestId)

export const walletPayosCheckoutPath = (code: string) => PATHS.walletPayosCheckout.replace(':code', code)

export const walletPayosResultPath = (code: string) =>
  `${PATHS.walletTopupPayosResult}?${new URLSearchParams({ orderCode: code }).toString()}`

// Paths of the admin pages: admin-routes, admin-menu and every feature link use these.
export const ADMIN_ROOT = '/admin'

export const adminPaths = {
  dashboard: ADMIN_ROOT,
  toys: `${ADMIN_ROOT}/toys`,
  toy: (id: string) => `${ADMIN_ROOT}/toys/${id}`,
  identityVerifications: `${ADMIN_ROOT}/identity-verifications`,
  identityVerification: (id: string) => `${ADMIN_ROOT}/identity-verifications/${id}`,
  categories: `${ADMIN_ROOT}/categories`,
  vouchers: `${ADMIN_ROOT}/vouchers`,
  organizations: `${ADMIN_ROOT}/organizations`,
  donationRequests: `${ADMIN_ROOT}/donation-requests`,
  donationRequest: (id: string) => `${ADMIN_ROOT}/donation-requests/${id}`,
  disputes: `${ADMIN_ROOT}/disputes`,
  dispute: (id: string) => `${ADMIN_ROOT}/disputes/${id}`,
  notifications: `${ADMIN_ROOT}/notifications`,
  violationReports: `${ADMIN_ROOT}/violation-reports`,
  violationReport: (id: string) => `${ADMIN_ROOT}/violation-reports/${id}`,
  users: `${ADMIN_ROOT}/users`,
  user: (id: string) => `${ADMIN_ROOT}/users/${id}`,
  auditLogs: `${ADMIN_ROOT}/audit-logs`,
  settings: `${ADMIN_ROOT}/settings`,
  withdrawals: `${ADMIN_ROOT}/withdrawals`,
} as const

// Relative child path of /admin for the route table, e.g. 'toys' or 'toys/:id'.
export const adminChildPath = (path: string, suffix = '') =>
  `${path.slice(ADMIN_ROOT.length + 1)}${suffix}`

// First breadcrumb item of every admin page.
export const adminHomeCrumb = { title: 'Quản trị', to: ADMIN_ROOT }

export const toyDetailPath = (toyId: string) => PATHS.toyDetail.replace(':toyId', toyId)

export const toyBuyPath = (toyId: string) => PATHS.toyBuy.replace(':toyId', toyId)

export const purchaseOrderPath = (orderId: string) => PATHS.purchaseOrder.replace(':orderId', orderId)

export interface BrowseToysFilters {
  type?: 'rent' | 'sell'
  q?: string
  categoryId?: string
  ageMin?: number
  ageMax?: number
}

/**
 * /toys?type=rent&ageMin=3 … — bỏ qua tham số rỗng để URL gọn.
 * Tên tham số phải khớp parseCatalogSearch (catalog-search-params.ts), nếu không trang /toys bỏ qua bộ lọc.
 */
export function browseToysPath(filters: BrowseToysFilters = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const query = params.toString()
  return query ? `${PATHS.browseToys}?${query}` : PATHS.browseToys
}
