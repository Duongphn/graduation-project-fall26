import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { useApiMutation } from '../../hooks/useApiMutation'
import { formatMoney } from '../../utils/format'
import { accountKeys } from '../accounts/hooks'
import { auditLogKeys } from '../audit-logs/hooks'
import { violationReportsApi } from './api'
import type {
  CreateReportInput,
  PayoutHoldInput,
  PurchaseRefundInput,
  ReportFilters,
  ReportListParams,
  ResolveReportInput,
} from './types'

export const reportKeys = {
  all: ['violation-reports'] as const,
  list: (params: ReportListParams) => [...reportKeys.all, 'list', params] as const,
  counts: (filters: ReportFilters) => [...reportKeys.all, 'counts', filters] as const,
  detail: (id: string) => [...reportKeys.all, 'detail', id] as const,
}

export const useReports = (params: ReportListParams) =>
  useQuery({
    queryKey: reportKeys.list(params),
    queryFn: () => violationReportsApi.list(params),
    placeholderData: keepPreviousData,
  })

export const useReportCounts = (filters: ReportFilters) =>
  useQuery({
    queryKey: reportKeys.counts(filters),
    queryFn: () => violationReportsApi.counts(filters),
    placeholderData: keepPreviousData,
  })

export const useReport = (id: string | undefined) =>
  useQuery({
    queryKey: reportKeys.detail(id ?? ''),
    queryFn: () => violationReportsApi.detail(id ?? ''),
    enabled: Boolean(id),
  })

export const useResolveReport = ({ onSuccess }: { onSuccess?: () => void } = {}) =>
  useApiMutation({
    mutationFn: ({ id, input }: { id: string; input: ResolveReportInput }) =>
      violationReportsApi.resolve(id, input),
    successMessage: (result) =>
      result.status === 'dismissed' ? 'Đã bỏ qua báo cáo.' : 'Đã xử lý báo cáo.',
    invalidate: [reportKeys.all, accountKeys.all, auditLogKeys.all],
    invalidateOnConflict: true,
    ...(onSuccess ? { onSuccess } : {}),
  })

// The buyer reported the seller: hold or release the payout of their sent purchase (JOB-08).
export const usePayoutHold = () =>
  useApiMutation({
    mutationFn: ({ id, input }: { id: string; input: PayoutHoldInput }) =>
      violationReportsApi.payoutHold(id, input),
    successMessage: (order) =>
      order.payoutHold ? 'Đã tạm giữ tiền của đơn.' : 'Đã bỏ giữ tiền của đơn.',
    invalidate: [reportKeys.all, auditLogKeys.all],
    invalidateOnConflict: true,
  })

// The report is right: refund the buyer of the held purchase in full.
export const usePurchaseRefund = () =>
  useApiMutation({
    mutationFn: ({ id, input }: { id: string; input: PurchaseRefundInput }) =>
      violationReportsApi.refundPurchase(id, input),
    successMessage: (order) => `Đã hoàn ${formatMoney(order.refund)} của đơn ${order.code} cho người mua.`,
    invalidate: [reportKeys.all, auditLogKeys.all],
    invalidateOnConflict: true,
  })

// UC28: a user reports a toy post, a user or a message. The caller shows server errors
// (409 REPORT_ALREADY_PENDING, 429 REPORT_RATE_LIMITED…) inside the form via onError.
export const useCreateReport = ({
  onSuccess,
  onError,
}: {
  onSuccess?: () => void
  onError?: (error: unknown) => boolean | void
} = {}) =>
  useApiMutation({
    mutationFn: (input: CreateReportInput) => violationReportsApi.create(input),
    // MSG42
    successMessage: 'Đã nhận được báo cáo của bạn.',
    ...(onSuccess ? { onSuccess } : {}),
    ...(onError ? { onError } : {}),
  })
