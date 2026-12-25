import { keepPreviousData, queryOptions } from '@tanstack/react-query'

import { purchaseApi, type DeliveryMethod, type PurchaseRole, type PurchaseStatus } from './purchase-api'
import { PURCHASE_FILTER_STATUSES } from './purchase-display'

export const PURCHASE_PAGE_SIZE = 10

/** Mọi khoá dưới ['purchases'] để một lần invalidate làm mới cả danh sách lẫn chi tiết */
export const purchaseKeys = {
  all: ['purchases'] as const,
  list: (role: PurchaseRole, page: number, status?: PurchaseStatus) =>
    [...purchaseKeys.all, 'list', role, page, status ?? 'all'] as const,
  detail: (orderId: string) => [...purchaseKeys.all, 'detail', orderId] as const,
  quote: (toyId: string, method: DeliveryMethod) => [...purchaseKeys.all, 'quote', toyId, method] as const,
}

export const purchaseQuoteQuery = (toyId: string, method: DeliveryMethod) =>
  queryOptions({
    queryKey: purchaseKeys.quote(toyId, method),
    queryFn: () => purchaseApi.quote(toyId, method),
    staleTime: 30_000,
    retry: false,
  })

export const purchaseListQuery = (role: PurchaseRole, page: number, status?: PurchaseStatus) =>
  queryOptions({
    queryKey: purchaseKeys.list(role, page, status),
    queryFn: () => purchaseApi.list(role, page, PURCHASE_PAGE_SIZE, status),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
  })

export const purchaseDetailQuery = (orderId: string) =>
  queryOptions({
    queryKey: purchaseKeys.detail(orderId),
    queryFn: () => purchaseApi.detail(orderId),
    staleTime: 10_000,
    retry: false,
  })

/** ?status=PAID trên URL danh sách đơn — giá trị lạ là xem tất cả */
export const parsePurchaseStatus = (searchParams: URLSearchParams) =>
  PURCHASE_FILTER_STATUSES.find((status) => status === searchParams.get('status')?.toUpperCase())

/** ?page=2 trên URL danh sách đơn — giá trị lạ về trang 1 */
export const parsePurchasePage = (searchParams: URLSearchParams) => {
  const page = Number(searchParams.get('page'))
  return Number.isInteger(page) && page > 1 ? page : 1
}
