import { keepPreviousData, queryOptions } from '@tanstack/react-query'

import {
  WALLET_TYPE_KINDS,
  walletApi,
  walletTransactionDirections,
  walletTransactionTypes,
  type WalletTransactionDirection,
  type WalletTransactionType,
} from './wallet-api'

export const WALLET_HISTORY_PAGE_SIZE = 10

export interface WalletHistoryFilters {
  type?: WalletTransactionType
  direction?: WalletTransactionDirection
  /** Từ ngày / đến ngày, dạng YYYY-MM-DD (BUG-06) */
  from?: string
  to?: string
  page: number
}

/** YYYY-MM-DD và là ngày có thật (2026-02-30 không hợp lệ) */
export const isIsoDate = (value: string | null | undefined): value is string => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Khoảng ngày hợp lệ khi thiếu một đầu hoặc từ ngày ≤ đến ngày (cùng luật với server) */
export const isDateRangeValid = (from: string | undefined, to: string | undefined) => !from || !to || from <= to

const isType = (value: string | null): value is WalletTransactionType =>
  walletTransactionTypes.includes(value as WalletTransactionType)

const isDirection = (value: string | null): value is WalletTransactionDirection =>
  walletTransactionDirections.includes(value as WalletTransactionDirection)

/**
 * Bộ lọc trên URL: ?type=rental&direction=debit&from=2026-12-01&to=2026-12-10&page=2 — giá trị lạ bị bỏ qua;
 * khoảng ngày ngược (từ > đến) bị bỏ cả hai đầu để server không trả 400
 */
export function parseWalletHistorySearch(searchParams: URLSearchParams): WalletHistoryFilters {
  const type = searchParams.get('type')
  const direction = searchParams.get('direction')
  const page = Number(searchParams.get('page'))
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const validFrom = isIsoDate(from) ? from : undefined
  const validTo = isIsoDate(to) ? to : undefined
  const rangeOk = isDateRangeValid(validFrom, validTo)
  return {
    type: isType(type) ? type : undefined,
    direction: isDirection(direction) ? direction : undefined,
    from: rangeOk ? validFrom : undefined,
    to: rangeOk ? validTo : undefined,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  }
}

export function toWalletHistorySearch({ type, direction, from, to, page }: WalletHistoryFilters) {
  const params = new URLSearchParams()
  if (type) params.set('type', type)
  if (direction) params.set('direction', direction)
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  if (page > 1) params.set('page', String(page))
  return params
}

/** Mọi key nằm dưới ['wallet', 'me'] nên invalidate walletKeys.me làm mới cả số dư lẫn lịch sử */
export const walletKeys = {
  me: ['wallet', 'me'] as const,
  transactions: (filters: WalletHistoryFilters) => [...walletKeys.me, 'transactions', filters] as const,
  withdrawals: ['wallet', 'me', 'withdrawals'] as const,
}

/** Số lệnh rút gần nhất hiện trên màn hình ví */
export const RECENT_WITHDRAWALS_LIMIT = 5

export const myWithdrawalsQuery = queryOptions({
  queryKey: walletKeys.withdrawals,
  queryFn: () => walletApi.myWithdrawals({ page: 1, limit: RECENT_WITHDRAWALS_LIMIT }),
  staleTime: 10_000,
  retry: false,
})

export const myWalletQuery = queryOptions({
  queryKey: walletKeys.me,
  queryFn: () => walletApi.me(),
  staleTime: 10_000,
  retry: false,
})

export const walletTransactionsQuery = (filters: WalletHistoryFilters) =>
  queryOptions({
    queryKey: walletKeys.transactions(filters),
    queryFn: () =>
      walletApi.transactions({
        page: filters.page,
        limit: WALLET_HISTORY_PAGE_SIZE,
        // Backend: `type` là chiều tiền (credit/debit), `kind` là loại giao dịch
        ...(filters.direction ? { type: filters.direction } : {}),
        ...(filters.type ? { kind: WALLET_TYPE_KINDS[filters.type] } : {}),
        // Backend nhận YYYY-MM-DD, hiểu theo ngày Việt Nam và tính cả hai đầu
        ...(filters.from ? { startDate: filters.from } : {}),
        ...(filters.to ? { endDate: filters.to } : {}),
      }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    retry: false,
  })
