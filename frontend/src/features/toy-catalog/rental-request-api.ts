import { queryOptions } from '@tanstack/react-query'
import { useApiMutation } from '../../hooks/useApiMutation'
import { apiPost } from '../../services/http'

/** POST /rentals/quote, POST /rentals (UC06) — xem server/docs/api/rentals.md */

/** Người thuê chỉ chọn số ngày; kỳ thuê bắt đầu từ ngày nhận đồ */
export interface RentalDaysInput {
  toyId: string
  /** Số nguyên từ 2 tới rental.maxDays */
  days: number
}

export interface DateRange {
  startDate: string
  endDate: string
}

/**
 * Giá chốt bởi server. `totalPayable` = tiền thuê + cọc: phí nền tảng không thu thêm của người thuê
 * mà trừ vào phần tiền thuê chủ đồ nhận khi quyết toán.
 */
/** Voucher đã áp khi thanh toán (UC09): chỉ giảm tiền thuê, nền tảng chịu phần giảm */
export interface RentalVoucherSnapshot {
  voucherId: string
  code: string
  discountAmount: number
}

export interface RentalPricing {
  days: number
  dailyRate: number
  /** Giá thuê gốc; có voucher thì người thuê trả rentalFee − voucher.discountAmount */
  rentalFee: number
  depositAmount: number
  platformFeeRate: number
  platformFee: number
  /** Số người thuê thực trả: tiền thuê sau giảm + tiền cọc */
  totalPayable: number
  voucher?: RentalVoucherSnapshot
}

export interface RentalQuote {
  available: boolean
  pricing: RentalPricing
}

export interface CreatedRentalOrder {
  id: string
  code: string
  status: string
  /** Chưa có tới lúc người thuê nhận đồ */
  period?: DateRange
  pricing: RentalPricing
  /** Hạn chủ đồ phản hồi (timer OWNER_RESPONSE) */
  timer?: { kind: string; dueAt: string }
}

export const rentalRequestApi = {
  quote: (input: RentalDaysInput) => apiPost<RentalQuote>('/rentals/quote', input),
  create: (input: RentalDaysInput) => apiPost<CreatedRentalOrder>('/rentals', input),
}

export const rentalQuoteQuery = (input: RentalDaysInput) =>
  queryOptions({
    queryKey: ['rental-quote', input.toyId, input.days],
    queryFn: () => rentalRequestApi.quote(input),
    staleTime: 30_000,
    retry: false,
  })

interface CreateRentalCallbacks {
  onCreated: (order: CreatedRentalOrder) => void
  /** Trả true khi lỗi đã được hiển thị trên thẻ */
  onFailed: (error: unknown) => boolean
}

export const useCreateRental = (toyId: string, { onCreated, onFailed }: CreateRentalCallbacks) =>
  useApiMutation({
    mutationFn: rentalRequestApi.create,
    successMessage: 'Đã gửi yêu cầu thuê. Chủ đồ sẽ phản hồi sớm.',
    // Đơn mới chiếm món đồ ngay: tải lại trạng thái để thẻ hiện "đang được thuê"
    invalidate: [['toy-availability', toyId], ['rental-quote', toyId]],
    invalidateOnConflict: true,
    onSuccess: onCreated,
    onError: onFailed,
  })
