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
  startDate?: string
  endDate?: string
  page: number
}

const isType = (value: string | null): value is WalletTransactionType =>
  walletTransactionTypes.includes(value as WalletTransactionType)

const isDirection = (value: string | null): value is WalletTransactionDirection =>
  walletTransactionDirections.includes(value as WalletTransactionDirection)

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/

function isValidDateOnly(value: string | null): value is string {
  if (!value) return false
  const match = DATE_ONLY_REGEX.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

/** Bộ lọc trên URL: ?type=rental&direction=debit&startDate=2026-11-25&endDate=2026-11-27&page=2 — giá trị lạ bị bỏ qua */
export function parseWalletHistorySearch(searchParams: URLSearchParams): WalletHistoryFilters {
  const type = searchParams.get('type')
  const direction = searchParams.get('direction')
  const rawStart = searchParams.get('startDate')
  const rawEnd = searchParams.get('endDate')
  let startDate = isValidDateOnly(rawStart) ? rawStart : undefined
  let endDate = isValidDateOnly(rawEnd) ? rawEnd : undefined
  if (startDate && endDate && startDate > endDate) {
    startDate = undefined
    endDate = undefined
  }
  const page = Number(searchParams.get('page'))
  return {
    type: isType(type) ? type : undefined,
    direction: isDirection(direction) ? direction : undefined,
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  }
}

export function toWalletHistorySearch({ type, direction, startDate, endDate, page }: WalletHistoryFilters) {
  const params = new URLSearchParams()
  if (type) params.set('type', type)
  if (direction) params.set('direction', direction)
  if (startDate) params.set('startDate', startDate)
  if (endDate) params.set('endDate', endDate)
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
        ...(filters.startDate ? { startDate: filters.startDate } : {}),
        ...(filters.endDate ? { endDate: filters.endDate } : {}),
      }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    retry: false,
  })
