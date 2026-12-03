import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useApiMutation } from '../../hooks/useApiMutation'
import { apiGetPage, apiPatch, apiPost } from '../../services/http'
import type { PaginationParams } from '../../types/api'

/** Admin phát hành và quản lý voucher đơn thuê (UC36) — server/docs/api/vouchers.md */

const ADMIN_URL = '/admin/vouchers'

export type VoucherDiscountType = 'percentage' | 'fixed'
export type VoucherStatus = 'active' | 'used_up' | 'disabled'

export interface Voucher {
  id: string
  code: string
  discountType: VoucherDiscountType
  discountValue: number
  minOrderValue: number
  maxDiscount?: number
  quantity: number
  usedCount: number
  remaining: number
  validFrom: string
  validTo: string
  status: VoucherStatus
  createdAt: string
  updatedAt: string
}

export interface VoucherInput {
  discountType: VoucherDiscountType
  discountValue: number
  minOrderValue: number
  maxDiscount?: number | null
  quantity: number
  validFrom: string
  validTo: string
}

export type CreateVoucherInput = VoucherInput & { code: string }
export type UpdateVoucherInput = Partial<VoucherInput>

export type VoucherListParams = PaginationParams & { status?: VoucherStatus; q?: string }

export const voucherKeys = {
  all: ['admin-vouchers'] as const,
  list: (params: VoucherListParams) => [...voucherKeys.all, 'list', params] as const,
}

export const useAdminVouchers = (params: VoucherListParams) =>
  useQuery({
    queryKey: voucherKeys.list(params),
    queryFn: () => apiGetPage<Voucher>(ADMIN_URL, params),
    placeholderData: keepPreviousData,
  })

export const useCreateVoucher = (onError?: (error: unknown) => boolean | void) =>
  useApiMutation({
    mutationFn: (input: CreateVoucherInput) => apiPost<Voucher>(ADMIN_URL, input),
    successMessage: (voucher) => `Đã tạo voucher ${voucher.code}.`,
    invalidate: [voucherKeys.all],
    ...(onError ? { onError } : {}),
  })

export const useUpdateVoucher = (onError?: (error: unknown) => boolean | void) =>
  useApiMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateVoucherInput }) =>
      apiPatch<Voucher>(`${ADMIN_URL}/${id}`, input),
    successMessage: (voucher) => `Đã lưu voucher ${voucher.code}.`,
    invalidate: [voucherKeys.all],
    refetchOnStale: true,
    ...(onError ? { onError } : {}),
  })

export const useSetVoucherActive = () =>
  useApiMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      active
        ? apiPatch<Voucher>(`${ADMIN_URL}/${id}`, { status: 'active' })
        : apiPost<Voucher>(`${ADMIN_URL}/${id}/disable`),
    successMessage: (voucher) =>
      voucher.status === 'disabled' ? `Đã tắt voucher ${voucher.code}.` : `Đã bật lại voucher ${voucher.code}.`,
    invalidate: [voucherKeys.all],
    refetchOnStale: true,
  })
