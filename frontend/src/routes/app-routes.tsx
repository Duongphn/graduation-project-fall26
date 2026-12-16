import { createBrowserRouter, Navigate, Outlet, type LoaderFunctionArgs, type RouteObject } from 'react-router-dom'
import { PageLoadingFallback } from '../components/ui/page-loading-fallback'
import { parseCatalogSearch } from '../features/toy-catalog/catalog-search-params'
import { toyDetailQuery, toySearchQuery } from '../features/toy-catalog/toy-catalog-queries'
import {
  donateToysQuery,
  featuredRentalsQuery,
  homeCategoriesQuery,
  resaleToysQuery,
} from '../features/home/home-queries'
import { parseMyListingsSearch } from '../features/toy-listings/listing-display'
import {
  categoriesQuery,
  listingCountsQuery,
  myListingQuery,
  myListingsQuery,
} from '../features/toy-listings/toy-listing-queries'
import { ForgotPasswordPage } from '../pages/forgot-password-page'
import { addressesQuery, latestVerificationQuery, profileQuery } from '../features/profile/profile-queries'
import { IdentityVerificationPage } from '../pages/identity-verification-page'
import { ChangePasswordPage } from '../pages/change-password-page'
import { FavoritesPage } from '../pages/favorites-page'
import { ToyBoxPage } from '../pages/toy-box-page'
import { parseToyBoxFilter, relistDraftQuery, toyBoxQuery } from '../features/toy-box/toy-box-queries'
import { TOY_BOX_PARAM } from '../features/toy-box/relist-prefill'
import { HomePage } from '../pages/home-page'
import { LoginPage } from '../pages/login-page'
import { MyListingsPage } from '../pages/my-listings-page'
import { MyReviewsPage } from '../pages/my-reviews-page'
import { NotificationsPage } from '../pages/notifications-page'
import { ProfilePage } from '../pages/profile-page'
import { PrivacyPage } from '../pages/privacy-page'
import { RegisterPage } from '../pages/register-page'
import { TermsPage } from '../pages/terms-page'
import { ToyDetailPage } from '../pages/toy-detail-page'
import { ToyListingEditorPage } from '../pages/toy-listing-editor-page'
import { ToySearchPage } from '../pages/toy-search-page'
import { queryClient } from '../services/query-client'
import { getCurrentRole } from '../services/current-role'
import { getAccessToken } from '../services/token-storage'
import { PATHS } from './paths'
import { GuestOnly } from './guest-only'
import { RequireAuth } from './require-auth'
import { lazyPage } from './lazy-page'
import { AppRouteError } from './app-route-error'
import { RootRoute } from './root-route'
import {
  completedDonationsQuery,
  myDonationQuery,
  myDonationsQuery,
  parseMyDonationsSearch,
} from '../features/donations/donor-queries'
import {
  organizationDetailQuery,
  organizationListQuery,
  parseOrganizationSearch,
} from '../features/organizations/public-queries'
import { CharityOrganizationDetailPage } from '../pages/charity-organization-detail-page'
import { CharityOrganizationsPage } from '../pages/charity-organizations-page'
import { DonationHistoryPage } from '../pages/donation-history-page'
import { MyDonationDetailPage } from '../pages/my-donation-detail-page'
import { MyDonationsPage } from '../pages/my-donations-page'
import { NewDonationPage } from '../pages/new-donation-page'
import { MyDonationRequestDetailPage } from '../pages/my-donation-request-detail-page'
import { MyDonationRequestsPage } from '../pages/my-donation-requests-page'
import { WalletPage } from '../pages/wallet-page'
import { WalletTopupResultPage } from '../pages/wallet-topup-result-page'
import { WalletPayosCheckoutPage } from '../pages/wallet-payos-checkout-page'
import {
  myWalletQuery,
  parseWalletHistorySearch,
  walletTransactionsQuery,
} from '../features/wallet/wallet-queries'
import { RentalRequestDetailPage } from '../pages/rental-request-detail-page'
import { RentalOrdersListPage } from '../pages/rental-requests-page'
import { PurchaseCheckoutPage } from '../pages/purchase-checkout-page'
import { PurchaseOrderDetailPage } from '../pages/purchase-order-detail-page'
import { PurchaseOrdersPage } from '../pages/purchase-orders-page'
import { myRequestQuery, myRequestsQuery } from '../features/donations/receiver-queries'
import { adminRoute } from './router'

// Lỗi vẫn được lưu trong cache query, trang tự đọc và hiển thị (vd. 401 kèm nút đăng nhập)
const ignoreError = () => undefined

/**
 * Khách chưa đăng nhập (chắc chắn 401) hoặc Admin (các API của trang người dùng trả 403):
 * bỏ qua gọi API — RequireAuth sẽ chuyển khách sang trang đăng nhập, Admin về khu /admin.
 */
const skipsUserApis = () => getAccessToken() === null || getCurrentRole() === 'ADMIN'

/**
 * Trang chủ: bắt đầu gọi API ngay nhưng KHÔNG chờ. Hero, header hiện tức thì; từng section tự hiện
 * skeleton rồi dữ liệu khi API của nó trả về — một API chậm/lỗi không làm trắng cả trang.
 */
function homeLoader() {
  void queryClient.prefetchQuery(homeCategoriesQuery) // GET /categories
  void queryClient.prefetchInfiniteQuery(featuredRentalsQuery) // GET /toys/showcase?listingType=rent&sort=popular
  void queryClient.prefetchInfiniteQuery(resaleToysQuery) // GET /toys/showcase?listingType=sell&sort=newest
  void queryClient.prefetchInfiniteQuery(donateToysQuery) // GET /toys/showcase?listingType=donate&sort=newest
  return null
}

async function newListingLoader({ request }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  const toyBoxItemId = new URL(request.url).searchParams.get(TOY_BOX_PARAM)
  await Promise.all([
    queryClient.query(categoriesQuery).catch(ignoreError), // GET /categories
    queryClient.query(profileQuery).catch(ignoreError), // GET /users/profile (đã xác minh danh tính chưa)
    toyBoxItemId && queryClient.query(relistDraftQuery(toyBoxItemId)).catch(ignoreError), // GET /toy-box/:id/relist-draft
  ])
  return null
}

async function toyBoxLoader({ request }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  const filter = parseToyBoxFilter(new URL(request.url).searchParams)
  await queryClient.query(toyBoxQuery(filter)).catch(ignoreError) // GET /toy-box?filter=
  return null
}

async function walletLoader({ request }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  const filters = parseWalletHistorySearch(new URL(request.url).searchParams)
  await Promise.all([
    queryClient.query(myWalletQuery).catch(ignoreError), // GET /wallets/me
    queryClient.query(walletTransactionsQuery(filters)).catch(ignoreError), // GET /wallets/me/transactions?type=&direction=&page=
  ])
  return null
}

async function profileLoader() {
  if (skipsUserApis()) return null
  await Promise.all([
    queryClient.query(profileQuery).catch(ignoreError), // GET /users/profile
    queryClient.query(latestVerificationQuery).catch(ignoreError), // GET /identity-verifications/my-latest
  ])
  return null
}

async function myProfileLoader() {
  if (skipsUserApis()) return null
  await Promise.all([
    profileLoader(),
    queryClient.query(addressesQuery).catch(ignoreError), // GET /users/addresses
  ])
  return null
}

async function myListingsLoader({ request }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  const filters = parseMyListingsSearch(new URL(request.url).searchParams)
  await Promise.all([
    queryClient.query(myListingsQuery(filters)).catch(ignoreError), // GET /toys/mine?status=&page=
    queryClient.query(listingCountsQuery).catch(ignoreError), // GET /toys/mine?status=… (đếm theo trạng thái)
    queryClient.query(categoriesQuery).catch(ignoreError), // GET /categories
  ])
  return null
}

async function editListingLoader({ params }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  await Promise.all([
    queryClient.query(categoriesQuery).catch(ignoreError), // GET /categories
    queryClient.query(myListingQuery(params.toyId!)).catch(ignoreError), // GET /toys/mine
  ])
  return null
}

async function toySearchLoader({ request }: LoaderFunctionArgs) {
  const filters = parseCatalogSearch(new URL(request.url).searchParams)
  await Promise.all([
    queryClient.query(toySearchQuery(filters)).catch(ignoreError), // GET /toys?q=&type=&…
    queryClient.query(categoriesQuery).catch(ignoreError), // GET /categories
  ])
  return null
}

async function toyDetailLoader({ params }: LoaderFunctionArgs) {
  await queryClient.query(toyDetailQuery(params.toyId!)).catch(ignoreError) // GET /toys/:toyId
  return null
}

async function charityOrganizationsLoader({ request }: LoaderFunctionArgs) {
  const filters = parseOrganizationSearch(new URL(request.url).searchParams)
  await queryClient.query(organizationListQuery(filters)).catch(ignoreError) // GET /organizations?q=&page=
  return null
}

async function charityOrganizationLoader({ params }: LoaderFunctionArgs) {
  await queryClient.query(organizationDetailQuery(params.organizationId!)).catch(ignoreError) // GET /organizations/:id
  return null
}

async function myDonationsLoader({ request }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  const filters = parseMyDonationsSearch(new URL(request.url).searchParams)
  await queryClient.query(myDonationsQuery(filters)).catch(ignoreError) // GET /donation-requests/incoming?status=&page=
  return null
}

async function donationHistoryLoader() {
  if (skipsUserApis()) return null
  await Promise.all([
    queryClient.query(profileQuery).catch(ignoreError), // GET /users/profile
    queryClient.infiniteQuery(completedDonationsQuery).catch(ignoreError), // GET /donation-requests/incoming?status=COMPLETED
  ])
  return null
}

async function newDonationLoader({ request }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  const searchParams = new URL(request.url).searchParams
  const organizationId = searchParams.get('organizationId')
  const toyBoxItemId = searchParams.get(TOY_BOX_PARAM)
  await Promise.all([
    toyBoxItemId && queryClient.query(relistDraftQuery(toyBoxItemId)).catch(ignoreError), // GET /toy-box/:id/relist-draft
    queryClient.query(categoriesQuery).catch(ignoreError), // GET /categories
    queryClient.query(profileQuery).catch(ignoreError), // GET /users/profile (đã xác minh danh tính chưa)
    queryClient.query(organizationListQuery({ page: 1 })).catch(ignoreError), // GET /organizations
    organizationId && queryClient.query(organizationDetailQuery(organizationId)).catch(ignoreError),
  ])
  return null
}

async function myDonationLoader({ params }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  await Promise.all([
    queryClient.query(myDonationQuery(params.requestId!)).catch(ignoreError), // GET /donation-requests/:id
    queryClient.query(profileQuery).catch(ignoreError), // GET /users/profile (biết mình có phải người tặng)
  ])
  return null
}

async function myRequestsLoader({ request }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  const filters = parseMyDonationsSearch(new URL(request.url).searchParams)
  await queryClient.query(myRequestsQuery(filters)).catch(ignoreError) // GET /donation-requests/mine?status=&page=
  return null
}

async function myRequestLoader({ params }: LoaderFunctionArgs) {
  if (skipsUserApis()) return null
  await queryClient.query(myRequestQuery(params.requestId!)).catch(ignoreError) // GET /donation-requests/:id
  return null
}

const appRoutes: RouteObject[] = [
  { path: PATHS.home, loader: homeLoader, element: <HomePage />, HydrateFallback: PageLoadingFallback },
  {
    path: PATHS.login,
    element: (
      <GuestOnly>
        <LoginPage />
      </GuestOnly>
    ),
  },
  {
    path: PATHS.register,
    element: (
      <GuestOnly>
        <RegisterPage />
      </GuestOnly>
    ),
  },
  { path: PATHS.forgotPassword, element: <ForgotPasswordPage /> },
  { path: PATHS.terms, element: <TermsPage /> },
  { path: PATHS.privacy, element: <PrivacyPage /> },
  {
    path: PATHS.profile,
    loader: myProfileLoader,
    element: (
      <RequireAuth>
        <ProfilePage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.changePassword,
    element: (
      <RequireAuth>
        <ChangePasswordPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.identityVerification,
    loader: profileLoader,
    element: (
      <RequireAuth>
        <IdentityVerificationPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.myListings,
    loader: myListingsLoader,
    element: (
      <RequireAuth>
        <MyListingsPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.toyBox,
    loader: toyBoxLoader,
    element: (
      <RequireAuth>
        <ToyBoxPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.newListing,
    loader: newListingLoader,
    element: (
      <RequireAuth>
        <ToyListingEditorPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.editListing,
    loader: editListingLoader,
    element: (
      <RequireAuth>
        <ToyListingEditorPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.toys,
    loader: toySearchLoader,
    element: <ToySearchPage />,
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.toyDetail,
    loader: toyDetailLoader,
    element: <ToyDetailPage />,
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.charityOrganizations,
    loader: charityOrganizationsLoader,
    element: <CharityOrganizationsPage />,
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.charityOrganization,
    loader: charityOrganizationLoader,
    element: <CharityOrganizationDetailPage />,
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.myDonations,
    loader: myDonationsLoader,
    element: (
      <RequireAuth>
        <MyDonationsPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.donationHistory,
    loader: donationHistoryLoader,
    element: (
      <RequireAuth>
        <DonationHistoryPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.newDonation,
    loader: newDonationLoader,
    element: (
      <RequireAuth>
        <NewDonationPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.myDonation,
    loader: myDonationLoader,
    element: (
      <RequireAuth>
        <MyDonationDetailPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.myDonationRequests,
    loader: myRequestsLoader,
    element: (
      <RequireAuth>
        <MyDonationRequestsPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.myDonationRequest,
    loader: myRequestLoader,
    element: (
      <RequireAuth>
        <MyDonationRequestDetailPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.wallet,
    loader: walletLoader,
    element: (
      <RequireAuth>
        <WalletPage />
      </RequireAuth>
    ),
    HydrateFallback: PageLoadingFallback,
  },
  {
    path: PATHS.walletPayosCheckout,
    element: (
      <RequireAuth>
        <WalletPayosCheckoutPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.walletTopupPayosResult,
    element: (
      <RequireAuth>
        <WalletTopupResultPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.rentalRequests,
    element: (
      <RequireAuth>
        <RentalOrdersListPage role="owner" />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.toyBuy,
    element: (
      <RequireAuth>
        <PurchaseCheckoutPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.purchases,
    element: (
      <RequireAuth>
        <PurchaseOrdersPage role="buyer" />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.sales,
    element: (
      <RequireAuth>
        <PurchaseOrdersPage role="seller" />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.purchaseOrder,
    element: (
      <RequireAuth>
        <PurchaseOrderDetailPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.myRentals,
    element: (
      <RequireAuth>
        <RentalOrdersListPage role="renter" />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.favorites,
    element: (
      <RequireAuth>
        <FavoritesPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.myReviews,
    element: (
      <RequireAuth>
        <MyReviewsPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.myRental,
    element: (
      <RequireAuth>
        <RentalRequestDetailPage />
      </RequireAuth>
    ),
  },
  {
    path: PATHS.rentalRequest,
    element: (
      <RequireAuth>
        <RentalRequestDetailPage />
      </RequireAuth>
    ),
  },
  // Chat (UC25): hộp thư và phòng chat dùng chung một trang, tải riêng một chunk
  {
    element: (
      <RequireAuth>
        <Outlet />
      </RequireAuth>
    ),
    children: [PATHS.chat, PATHS.chatRoom].map((path) => ({
      path,
      ...lazyPage(() => import('../pages/chat-page'), 'ChatPage'),
    })),
  },
  {
    path: PATHS.notifications,
    element: (
      <RequireAuth>
        <NotificationsPage />
      </RequireAuth>
    ),
  },
  adminRoute,
  // Trang chưa xây (danh sách đồ, chi tiết, quyên góp…) và đường dẫn sai: đưa về trang chủ
  { path: '*', element: <Navigate to={PATHS.home} replace /> },
]

// Mọi trang nằm dưới RootRoute để vị trí cuộn được đặt lại khi chuyển trang
export const router = createBrowserRouter([
  { element: <RootRoute />, errorElement: <AppRouteError />, children: appRoutes },
])
