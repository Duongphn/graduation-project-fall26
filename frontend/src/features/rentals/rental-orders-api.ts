import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'
import { App } from 'antd'
import { useApiMutation } from '../../hooks/useApiMutation'
import { ApiError } from '../../services/api-error'
import { apiGet, apiPatch, apiPost, apiPostForm } from '../../services/http'
import type { RentalPricing } from '../toy-catalog/rental-request-api'
import type { ToyImage } from '../toy-listings/toy-listing-api'
import { myWalletQuery, walletKeys } from '../wallet/wallet-queries'
import { appendPhotos } from '../../utils/shrink-image'

/**
 * GET /rentals, GET /rentals/:id, /history, POST /:id/accept, /:id/reject (UC07), POST /:id/pay (UC08),
 * POST /:id/ship, /:id/receive (UC09), POST /:id/return (UC10), POST /:id/settle (UC11), POST /:id/cancel (UC14) và GET /wallets/me — server/docs/api/rentals.md, wallets.md
 */

export const RENTAL_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'PAID',
  'SHIPPING',
  'IN_USE',
  'RETURNING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
  'DISPUTING',
] as const
export type RentalStatus = (typeof RENTAL_STATUSES)[number]

export type RentalTimerKind =
  | 'OWNER_RESPONSE'
  | 'PAYMENT'
  | 'RECEIPT_CONFIRM'
  | 'RETURN_REMINDER'
  | 'OVERDUE'
  | 'SETTLEMENT'

export interface RentalOrder {
  id: string
  code: string
  toyId: string
  renterId: string
  ownerId: string
  /** YYYY-MM-DD, cả ngày nhận và ngày trả đều tính. Đơn mới chưa có cho tới khi người thuê nhận đồ; số ngày thuê nằm ở `pricing.days` */
  period?: { startDate: string; endDate: string }
  /** Hạn chủ đồ phải gửi hàng (có từ khi thanh toán); quá hạn người thuê được huỷ miễn phí */
  shipDueAt?: string
  pricing: RentalPricing
  status: RentalStatus
  timer?: { kind: RentalTimerKind; dueAt: string }
  rejectionReason?: string
  /** Có từ khi chủ đồ giao: ảnh tình trạng hai phía và thời điểm giao/nhận */
  handover?: {
    ownerPhotos: ToyImage[]
    shippedAt?: string
    /** Cách giao chủ đồ khai lúc xác nhận đã giao; đơn cũ không có */
    method?: HandoverMethod
    carrierName?: string
    trackingCode?: string
    /** Chủ đồ xác nhận lúc giao: đủ như mô tả hay thiếu gì (GB-41) */
    ownerCheck?: HandoverCheck
    renterPhotos: ToyImage[]
    receivedAt?: string
    /** Người thuê xác nhận lúc nhận (GB-41) */
    renterCheck?: HandoverCheck
    /** true khi hết hạn xác nhận và hệ thống tự chuyển sang Đang thuê */
    autoConfirmed?: boolean
  }
  /** Mốc bắt đầu tính thời gian thuê (lúc người thuê xác nhận đã nhận) */
  rentalStartedAt?: string
  /** Có từ khi người thuê gửi trả: ảnh, ghi chú và phí trả trễ server đã chốt (trừ vào cọc) */
  returnInfo?: {
    photos: ToyImage[]
    note?: string
    requestedAt: string
    lateDays: number
    lateFee: number
    /** Người thuê xác nhận lúc trả (GB-41) */
    check?: HandoverCheck
  }
  /** Chủ đồ đã báo không trả đồ: phí trả trễ tính đến lúc báo, chỉ trừ nếu người thuê có lỗi */
  notReturned?: { lateDays: number; lateFee: number }
  /** Kết quả chủ đồ kiểm tra đồ trả: GOOD → Hoàn tất, DAMAGED → Đang khiếu nại (cọc giữ nguyên) */
  /** Chủ đồ quyết toán; khiếu nại của người thuê không qua quyết toán nên chỉ có `resolution` sau phán quyết */
  settlement?: {
    result?: SettlementResult
    evidencePhotos?: ToyImage[]
    description?: string
    settledAt?: string
    /** true khi hết hạn kiểm tra mà chủ đồ chưa báo, hệ thống tự quyết toán là Tốt */
    autoSettled?: boolean
    /** Chủ đồ xác nhận lúc nhận lại đồ (GB-41); hệ thống tự quyết toán thì là đủ như mô tả */
    check?: HandoverCheck
    disputeId?: string
    /** Có khi quản trị viên đã giải quyết khiếu nại (UC19): số tiền mỗi bên nhận và lý do */
    resolution?: RentalRulingSummary
  }
  cancellation?: RentalCancellation
}

export type SettlementResult = 'GOOD' | 'DAMAGED'

/** Hồ sơ một bên của đơn (người thuê hoặc chủ đồ) */
export interface RentalParty {
  id?: string
  fullName: string
  avatar?: string
  trustScore?: number
  verified: boolean
  role?: 'renter' | 'owner'
}

/** Tóm tắt đồ chơi server gắn kèm đơn (tin đã ẩn/xoá thì không có) */
export interface RentalToySummary {
  id: string
  name: string
  slug: string
  primaryImage?: string
  dailyRate: number
  depositAmount: number
}

/** Có khi đơn bị huỷ (UC14): ai huỷ, lý do và phí huỷ người thuê bị trừ (0 khi được hoàn 100%) */
export interface RentalCancellation {
  by: 'RENTER' | 'OWNER'
  userId: string
  reason: string
  fee: number
  cancelledAt: string
}

export type DisputeRuling = 'RENTER_AT_FAULT' | 'OWNER_AT_FAULT' | 'UNDETERMINED' | 'FAIR_WEAR_AND_TEAR'

export interface RentalRulingSummary {
  ruling: DisputeRuling
  /** K: phần cọc bồi thường cho chủ đồ */
  compensationAmount: number
  /** G: phần tiền thuê hoàn cho người thuê */
  rentRefundAmount: number
  ownerAmount: number
  renterAmount: number
  platformFee: number
  adminDecision: string
  resolvedAt: string
}

/** Một mốc lịch sử đơn trong hồ sơ khiếu nại (API Admin): changedBy là id người thao tác */
export interface RentalHistoryEntry {
  oldStatus?: RentalStatus
  newStatus: RentalStatus
  changedBy: string
  notes?: string
  occurredAt: string
}

/** Một mốc trong lịch sử đơn; changedBy.isSystem khi hệ thống tự chuyển (hết hạn, tự xác nhận…) */
export interface RentalTimelineEntry {
  oldStatus?: RentalStatus | null
  newStatus: RentalStatus
  changedBy: { id: string | null; name: string; role: string; isSystem: boolean }
  notes?: string
  occurredAt: string
}

/** Một mốc lịch sử đơn trong hồ sơ khiếu nại của Admin (UC19): changedBy là id người thao tác */
export interface RentalHistoryEntry {
  oldStatus?: RentalStatus
  newStatus: RentalStatus
  changedBy: string
  notes?: string
  occurredAt: string
}

export interface RenterFinancialItems {
  rentalFee: number
  depositPaid: number
  lateFee: number
  depositRefunded: number
  totalActualCost: number
  /** Tiền thuê được trả lại: huỷ đơn đã thanh toán hoặc phán quyết khiếu nại */
  rentRefunded?: number
  /** Phí huỷ bị giữ khi huỷ đơn đã thanh toán (chuyển cho chủ đồ) */
  cancelFee?: number
  /** Bồi thường hư hỏng trừ vào cọc theo phán quyết */
  compensation?: number
  /** Tổng tiền đã hoàn vào ví (khi huỷ hoặc theo phán quyết) */
  totalRefunded?: number
  /** Voucher giảm trên tiền thuê (UC09) — nền tảng chịu, chủ đồ vẫn nhận đủ */
  voucherDiscount?: number
}

export interface OwnerFinancialItems {
  grossRentalFee: number
  platformFeeRate: number
  platformFee: number
  lateCompensation: number
  netEarnings: number
  /** Có trên đơn đã huỷ: phí huỷ chủ đồ nhận được (0 nếu không có) */
  cancelFee?: number
  /** Bồi thường hư hỏng nhận được theo phán quyết */
  compensation?: number
  /** Tiền thuê hoàn cho người thuê theo phán quyết */
  rentRefund?: number
}

interface FinancialSummary {
  status: string
  description: string
}

export interface RenterFinancialBreakdown {
  role: 'renter'
  currency: string
  /** true khi đơn chưa kết thúc: số tiền có thể còn đổi (phí trễ, quyết toán) */
  isEstimated: boolean
  settlementStatus: string
  items: RenterFinancialItems
  summary: FinancialSummary
}

export interface OwnerFinancialBreakdown {
  role: 'owner'
  currency: string
  isEstimated: boolean
  payoutStatus: string
  items: OwnerFinancialItems
  summary: FinancialSummary
}

export interface AdminFinancialBreakdown {
  role: 'admin'
  currency: string
  isEstimated: boolean
  items: RenterFinancialItems &
    OwnerFinancialItems & { escrowBalance?: number; platformRevenue?: number; voucherSubsidy?: number }
  renter?: RenterFinancialBreakdown
  owner?: OwnerFinancialBreakdown
  platformRevenue?: number
  summary: FinancialSummary
}

export type RentalFinancialBreakdown = RenterFinancialBreakdown | OwnerFinancialBreakdown | AdminFinancialBreakdown

/**
 * Chi tiết đơn (GET /rentals/:id): kèm hồ sơ hai bên, đồ chơi, lịch sử có tên người thao tác và bảng
 * chia tiền theo vai người xem. Người thuê không nhận phí nền tảng trong pricing.
 */
export interface RentalOrderDetail extends RentalOrder {
  renter?: RentalParty
  owner?: RentalParty
  toy?: RentalToySummary
  timeline?: RentalTimelineEntry[]
  financialBreakdown?: RentalFinancialBreakdown
  /** Nơi và người nhận đồ; server chỉ gửi cho người được xem khi đơn đang diễn ra */
  delivery?: RentalDelivery
  /** Hạn người thuê khiếu nại (UC17), có từ lúc nhận đồ */
  complaintDueAt?: string
  /** Từ lúc này chủ đồ được báo người thuê không trả đồ (chỉ có khi đơn Đang thuê) */
  notReturnedFrom?: string
}

export interface RentalDelivery {
  recipientName: string
  phone: string
  province: string
  ward: string
  street: string
}

/** Vai người xem trên danh sách; `all` chỉ dành cho quản trị viên */
export type RentalRole = 'owner' | 'renter'
export type RentalListRole = RentalRole | 'all'

/** Nhóm trạng thái server hiểu (STATUS_GROUP_MAP) */
export const RENTAL_GROUPS = ['all', 'pending', 'active', 'completed', 'cancelled', 'disputed'] as const
export type RentalGroup = (typeof RENTAL_GROUPS)[number]

/** Một dòng của GET /rentals: không có toyId mà có sẵn tóm tắt đồ chơi và bên còn lại */
export interface RentalOrderItem {
  id: string
  code: string
  role: 'renter' | 'owner' | 'admin'
  status: RentalStatus
  period?: { startDate: string; endDate: string }
  pricing: Pick<RentalPricing, 'days' | 'dailyRate' | 'rentalFee' | 'depositAmount' | 'totalPayable'> &
    Partial<Pick<RentalPricing, 'platformFee' | 'platformFeeRate' | 'voucher'>>
  toy?: RentalToySummary
  counterpart?: RentalParty
  /** Chỉ có khi quản trị viên xem đơn mình không tham gia */
  renter?: RentalParty
  owner?: RentalParty
  timer?: { kind: RentalTimerKind; dueAt: string }
  createdAt: string
}

export interface RentalListFilters {
  group: RentalGroup
  page: number
}

interface RentalListPage {
  items: RentalOrderItem[]
  total: number
  page: number
  limit: number
}

export const RENTAL_REQUESTS_PAGE_SIZE = 10

export const rentalKeys = {
  all: ['rentals'] as const,
  list: (role: RentalListRole, filters: RentalListFilters) => ['rentals', role, filters] as const,
  detail: (orderId: string) => ['rentals', 'detail', orderId] as const,
  dispute: (orderId: string) => ['rentals', 'dispute', orderId] as const,
  damageAssessment: (orderId: string) => ['rentals', 'damage-assessment', orderId] as const,
  vouchers: (orderId: string) => ['rentals', 'vouchers', orderId] as const,
}

/** UC17: lý do người thuê khiếu nại khi nhận đồ (chủ đồ khiếu nại qua quyết toán Hư hỏng) */
export const COMPLAINT_REASONS = ['DAMAGED_ON_RECEIPT', 'MISSING_PARTS', 'NOT_AS_DESCRIBED', 'OTHER'] as const
export type ComplaintReason = (typeof COMPLAINT_REASONS)[number]
export const COMPLAINT_DESCRIPTION_MIN = 10
/** Lý do "Thiếu bộ phận" bắt buộc liệt kê các bộ phận thiếu, mỗi dòng một bộ phận (giống server) */
export const MISSING_PARTS_MAX_ITEMS = 10
export const MISSING_PART_MAX_LENGTH = 60
export const COMPLAINT_DESCRIPTION_MAX = 1000
export const RESPONSE_MESSAGE_MIN = 10
export const RESPONSE_MESSAGE_MAX = 1000
/** Mặc định của server (renterComplaintHours); server vẫn là nơi kiểm tra hạn cuối cùng */
export const RENTER_COMPLAINT_HOURS = 24

export type DisputeStatus = 'open' | 'under_review' | 'resolved' | 'closed'

/** Khiếu nại của đơn như hai bên thấy (GET /rentals/:id/dispute) */
export interface RentalDispute {
  id: string
  code: string
  status: DisputeStatus
  /** ComplaintReason, DAMAGED_ON_RETURN khi chủ đồ quyết toán Hư hỏng, hoặc NOT_RETURNED */
  reason: string
  description: string
  claimant: 'owner' | 'renter'
  viewerRole: 'claimant' | 'respondent'
  evidencePhotos: ToyImage[]
  /** Bộ phận người thuê khai báo bị thiếu (lý do MISSING_PARTS) */
  missingParts?: string[]
  openedAt: string
  replyDueAt: string
  /** Người xem là bên bị khiếu nại, chưa phản hồi và còn hạn */
  canRespond: boolean
  response?: { message: string; photos: ToyImage[]; respondedAt: string }
  resolvedAt?: string
}

export const rentalDisputeQuery = (orderId: string) =>
  queryOptions({
    queryKey: rentalKeys.dispute(orderId),
    queryFn: () => apiGet<RentalDispute>(`/rentals/${orderId}/dispute`),
    staleTime: 15_000,
    retry: false,
  })

export const rentalListQuery = (role: RentalListRole, filters: RentalListFilters) =>
  queryOptions({
    queryKey: rentalKeys.list(role, filters),
    queryFn: () =>
      apiGet<RentalListPage>('/rentals', {
        role,
        group: filters.group === 'all' ? undefined : filters.group,
        page: filters.page,
        limit: RENTAL_REQUESTS_PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
  })

export const rentalDetailQuery = (orderId: string) =>
  queryOptions({
    queryKey: rentalKeys.detail(orderId),
    queryFn: () => apiGet<RentalOrderDetail>(`/rentals/${orderId}`),
    staleTime: 15_000,
    retry: false,
  })

/** Chấp nhận / từ chối: sau đó tải lại đơn, lịch sử, danh sách và lịch trống của món đồ */
export const useOwnerRentalDecision = (orderId: string, toyId: string | undefined) => {
  const invalidate = [rentalKeys.all, ...(toyId ? [['toy-availability', toyId]] : [])]

  const accept = useApiMutation({
    mutationFn: () => apiPost<RentalOrder>(`/rentals/${orderId}/accept`),
    successMessage: 'Đã chấp nhận yêu cầu thuê. Người thuê có thời hạn để thanh toán.',
    invalidate,
    invalidateOnConflict: true,
  })

  const reject = useApiMutation({
    mutationFn: (reason: string) => apiPost<RentalOrder>(`/rentals/${orderId}/reject`, { reason }),
    successMessage: 'Đã từ chối yêu cầu thuê. Người khác có thể thuê món đồ này.',
    invalidate,
    invalidateOnConflict: true,
  })

  return { accept, reject }
}

/** Server báo lỗi ảnh bằng tiếng Anh (vd. "Image content does not match PNG file signature."): dịch theo mã lỗi */
const PHOTO_ERROR_MESSAGES: Record<string, string> = {
  INVALID_IMAGE_FORMAT: 'Ảnh bị hỏng hoặc không phải ảnh JPG, PNG, WebP thật. Vui lòng chụp hoặc chọn ảnh khác.',
  CLOUDINARY_NOT_CONFIGURED: 'Máy chủ lưu ảnh chưa sẵn sàng. Vui lòng thử lại sau.',
}

/** Lỗi multer (INVALID_IMAGE_UPLOAD kèm details.code) */
const UPLOAD_LIMIT_MESSAGES: Record<string, string> = {
  LIMIT_FILE_SIZE: 'Mỗi ảnh tối đa 5 MB. Vui lòng chọn ảnh nhỏ hơn.',
  LIMIT_FILE_COUNT: 'Chỉ được gửi tối đa 10 ảnh.',
  LIMIT_UNEXPECTED_FILE: 'Chỉ được gửi tối đa 10 ảnh.',
}

/** Câu chữ có dấu tiếng Việt (câu của server bằng tiếng Anh chỉ có ký tự ASCII) */
const isVietnamese = (text: string) => /[^ -~]/.test(text)

/** Câu tiếng Việt cho lỗi ảnh server trả về; null khi không phải lỗi ảnh hoặc server đã ghi tiếng Việt */
export function rentalPhotoErrorMessage(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  if (PHOTO_ERROR_MESSAGES[error.code]) return PHOTO_ERROR_MESSAGES[error.code]
  if (error.code !== 'INVALID_IMAGE_UPLOAD') return null
  const multerCode = (error.details as { code?: string } | undefined)?.code
  if (multerCode && UPLOAD_LIMIT_MESSAGES[multerCode]) return UPLOAD_LIMIT_MESSAGES[multerCode]
  // Số ảnh thiếu/thừa do dịch vụ thuê đồ báo đã là tiếng Việt; lỗi đọc form của multer (vd. "Unexpected end of form") thì không
  return isVietnamese(error.message) ? null : 'Không tải được ảnh lên. Vui lòng chọn lại ảnh rồi thử lại.'
}

/** onError cho các bước gửi ảnh: lỗi ảnh hiện bằng tiếng Việt, lỗi khác để useApiMutation báo như cũ */
const usePhotoErrorHandler = () => {
  const { message } = App.useApp()
  return (error: unknown) => {
    const text = rentalPhotoErrorMessage(error)
    if (!text) return false
    message.error(text)
    return true
  }
}

/** Kiểm tra lúc bàn giao (GB-41, GB-42): đủ như mô tả, hoặc thiếu kèm ghi chú thiếu gì */
export interface HandoverCheck {
  complete: boolean
  missingNote?: string
  /** Tên các bộ phận thiếu: chủ đồ khai khi nhận lại đồ (GB-42) */
  missingParts?: string[]
}
/** Ghi chú thiếu chi tiết: 3–300 ký tự như server */
export const HANDOVER_MISSING_NOTE_MIN = 3
export const HANDOVER_MISSING_NOTE_MAX = 300

const appendCheck = (form: FormData, check?: HandoverCheck) => {
  if (!check) return
  form.append('complete', String(check.complete))
  if (!check.complete && check.missingNote) form.append('missingNote', check.missingNote.trim())
  if (!check.complete) check.missingParts?.forEach((part) => form.append('missingParts', part))
}

/** Cách giao đồ hai bên đã thống nhất trong chat; giống các giá trị của đơn mua */
export type HandoverMethod = 'DELIVERY' | 'LOCAL_PICKUP'
export interface HandoverMethodInput {
  method: HandoverMethod
  carrierName: string
  trackingCode: string
}
export const CARRIER_NAME_MAX = 100
export const TRACKING_CODE_MAX = 50

const appendMethod = (form: FormData, how?: HandoverMethodInput) => {
  if (!how) return
  form.append('method', how.method)
  if (how.method === 'LOCAL_PICKUP') return
  if (how.carrierName.trim()) form.append('carrierName', how.carrierName.trim())
  if (how.trackingCode.trim()) form.append('trackingCode', how.trackingCode.trim())
}

/** Người thuê chọn địa chỉ nhận đồ trong sổ địa chỉ, cho riêng đơn này (trước khi chủ đồ giao) */
export const useRentalDelivery = (orderId: string, onSuccess?: () => void) =>
  useApiMutation({
    mutationFn: (addressId: string) => apiPatch<RentalOrder>(`/rentals/${orderId}/delivery`, { addressId }),
    successMessage: 'Đã cập nhật địa chỉ nhận đồ.',
    invalidate: [rentalKeys.all],
    invalidateOnConflict: true,
    onSuccess,
  })

/** Bước bàn giao: chủ đồ gửi (PAID → SHIPPING) hoặc người thuê nhận (SHIPPING → IN_USE) */
export type HandoverStep = 'ship' | 'receive'

const HANDOVER_SUCCESS: Record<HandoverStep, string> = {
  ship: 'Đã xác nhận giao đồ chơi. Người thuê sẽ được báo để kiểm tra và xác nhận.',
  receive: 'Đã xác nhận nhận đồ chơi. Thời gian thuê bắt đầu tính từ bây giờ.',
}

/** Gửi ảnh tình trạng (multipart, trường `photos`, 1–10 ảnh) kèm xác nhận giao/nhận */
export const useRentalHandover = (orderId: string, step: HandoverStep, onSuccess?: () => void) => {
  const onError = usePhotoErrorHandler()
  return useApiMutation({
    mutationFn: async ({ photos, check, how }: { photos: File[]; check?: HandoverCheck; how?: HandoverMethodInput }) => {
      const form = new FormData()
      await appendPhotos(form, 'photos', photos)
      appendCheck(form, check)
      appendMethod(form, how)
      return apiPostForm<RentalOrder>(`/rentals/${orderId}/${step}`, form)
    },
    successMessage: HANDOVER_SUCCESS[step],
    invalidate: [rentalKeys.all],
    invalidateOnConflict: true,
    onSuccess,
    onError,
  })
}

/** Ghi chú khi trả đồ: không bắt buộc, tối đa 500 ký tự như server */
export const RETURN_NOTE_MAX = 500

/** Người thuê gửi trả (IN_USE → RETURNING): 1–10 ảnh tình trạng + ghi chú; server tính phí trả trễ */
export const useRentalReturn = (orderId: string) => {
  const onError = usePhotoErrorHandler()
  return useApiMutation({
    mutationFn: async ({ photos, note, check }: { photos: File[]; note: string; check?: HandoverCheck }) => {
      const form = new FormData()
      await appendPhotos(form, 'photos', photos)
      if (note.trim()) form.append('note', note.trim())
      appendCheck(form, check)
      return apiPostForm<RentalOrder>(`/rentals/${orderId}/return`, form)
    },
    successMessage: 'Đã gửi yêu cầu trả đồ. Chủ đồ sẽ kiểm tra tình trạng rồi quyết toán tiền cọc.',
    invalidate: [rentalKeys.all],
    invalidateOnConflict: true,
    onError,
  })
}

/** Mô tả hư hỏng: 10–1000 ký tự như server */
export const DAMAGE_DESCRIPTION_MIN = 10
export const DAMAGE_DESCRIPTION_MAX = 1000

export type DamageAssessmentCategory =
  | 'CRACK'
  | 'BROKEN'
  | 'SCRATCH'
  | 'DENT'
  | 'STAIN'
  | 'MISSING_PART'
  | 'DEFORMATION'
  | 'OTHER'

export interface DamageAssessmentFinding {
  category: DamageAssessmentCategory
  severity: 'LOW' | 'MEDIUM' | 'HIGH'
  description: string
  deliveryPhotoIndexes: number[]
  returnPhotoIndexes: number[]
}

export type DamageAssessmentManualReason =
  | 'FEATURE_DISABLED'
  | 'MISSING_PHOTOS'
  | 'IMAGE_DOWNLOAD_FAILED'
  | 'LOW_CONFIDENCE'
  | 'POOR_IMAGE_QUALITY'
  | 'NOT_SAME_TOY'
  | 'NOT_COMPARABLE'
  | 'GEMINI_ERROR'
  | 'INVALID_RESPONSE'

export type RentalDamageAssessment =
  | {
      status: 'COMPLETED'
      assessment: 'NO_VISIBLE_DAMAGE' | 'POSSIBLE_DAMAGE'
      confidence: number
      summary: string
      findings: DamageAssessmentFinding[]
      disclaimer: string
      cached: boolean
    }
  | {
      status: 'NEEDS_MANUAL_REVIEW'
      message: 'cần kiểm tra bằng mắt'
      reason?: DamageAssessmentManualReason
      confidence?: number
      threshold?: number
      attempts?: number
      maxAttempts?: number
      attemptsExhausted?: boolean
      cached: boolean
    }

/** Lấy kết quả đối chiếu AI đã lưu gần nhất của đơn thuê để không mất khi tải lại trang. */
export const useLatestRentalDamageAssessment = (orderId: string) =>
  useQuery({
    queryKey: rentalKeys.damageAssessment(orderId),
    queryFn: () => apiGet<RentalDamageAssessment | null>(`/rentals/${orderId}/damage-assessment`),
    enabled: Boolean(orderId),
    staleTime: 15_000,
    retry: false,
  })

/** UC12: AI chỉ gợi ý từ ảnh giao/nhận/trả; không tự thay đổi lựa chọn quyết toán. */
export const useRentalDamageAssessment = (orderId: string) =>
  useApiMutation({
    mutationFn: () => apiPost<RentalDamageAssessment>(`/rentals/${orderId}/damage-assessment`),
    invalidate: [rentalKeys.damageAssessment(orderId)],
  })

/** Quyết toán kèm câu trả lời đủ/thiếu của chủ đồ (GB-41); báo thiếu chỉ đi cùng DAMAGED (GB-42) */
export type SettleInput =
  | { result: 'GOOD'; check?: HandoverCheck }
  | { result: 'DAMAGED'; photos: File[]; description: string; check?: HandoverCheck }

const SETTLE_SUCCESS: Record<SettlementResult, string> = {
  GOOD: 'Đã quyết toán. Tiền thuê đã vào ví của bạn, tiền cọc được hoàn cho người thuê.',
  DAMAGED: 'Đã báo hư hỏng và mở khiếu nại. Tiền cọc được giữ nguyên cho đến khi ToyFlow giải quyết.',
}

/**
 * Chủ đồ quyết toán đơn đang trả (RETURNING): GOOD gửi JSON; DAMAGED gửi multipart với 1–10 ảnh bằng
 * chứng (`photos`) và mô tả. Sau đó tải lại đơn và ví (tiền thuê vừa vào ví khi GOOD).
 */
/**
 * UC17: người thuê báo đồ có vấn đề trong 24 giờ sau khi nhận (multipart: reason, description, 1–10 ảnh).
 * Đơn chuyển sang Đang khiếu nại; tải lại đơn và khiếu nại.
 */
export const useOpenRentalComplaint = (orderId: string) => {
  const onError = usePhotoErrorHandler()
  return useApiMutation({
    mutationFn: async ({
      reason,
      description,
      missingParts = [],
      photos,
    }: {
      reason: ComplaintReason
      description: string
      missingParts?: string[]
      photos: File[]
    }) => {
      const form = new FormData()
      form.append('reason', reason)
      form.append('description', description.trim())
      if (reason === 'MISSING_PARTS') missingParts.forEach((part) => form.append('missingParts', part))
      await appendPhotos(form, 'photos', photos)
      return apiPostForm<RentalOrder>(`/rentals/${orderId}/complaints`, form)
    },
    successMessage: 'Đã gửi khiếu nại. Chủ đồ có 72 giờ để phản hồi, sau đó quản trị viên ToyFlow quyết định.',
    invalidate: [rentalKeys.all],
    invalidateOnConflict: true,
    onError,
  })
}

/** Chủ đồ báo người thuê quá hạn không trả đồ: mở khiếu nại, đơn sang Đang khiếu nại */
export const useReportNotReturned = (orderId: string) =>
  useApiMutation({
    mutationFn: (description: string) =>
      apiPost<RentalOrder>(`/rentals/${orderId}/not-returned`, { description }),
    successMessage: 'Đã báo không trả đồ. Người thuê có 72 giờ để phản hồi, sau đó quản trị viên ToyFlow quyết định.',
    invalidate: [rentalKeys.all],
    invalidateOnConflict: true,
  })

/** UC18: bên bị khiếu nại phản hồi một lần (multipart: message, 0–10 ảnh) */
export const useRespondRentalDispute = (orderId: string) => {
  const onError = usePhotoErrorHandler()
  return useApiMutation({
    mutationFn: async ({ message, photos }: { message: string; photos: File[] }) => {
      const form = new FormData()
      form.append('message', message.trim())
      await appendPhotos(form, 'photos', photos)
      return apiPostForm<RentalDispute>(`/rentals/${orderId}/dispute/response`, form)
    },
    successMessage: 'Đã gửi phản hồi. Quản trị viên ToyFlow sẽ xem xét hồ sơ của cả hai bên.',
    invalidate: [rentalKeys.all],
    invalidateOnConflict: true,
    onError,
  })
}

export const useRentalSettle = (orderId: string) => {
  const onError = usePhotoErrorHandler()
  return useApiMutation({
    mutationFn: async (input: SettleInput) => {
      if (input.result === 'GOOD')
        return apiPost<RentalOrder>(`/rentals/${orderId}/settle`, {
          result: 'GOOD',
          ...(input.check ? { complete: input.check.complete } : {}),
        })
      const form = new FormData()
      form.append('result', 'DAMAGED')
      form.append('description', input.description.trim())
      appendCheck(form, input.check)
      await appendPhotos(form, 'photos', input.photos)
      return apiPostForm<RentalOrder>(`/rentals/${orderId}/settle`, form)
    },
    successMessage: (_data, input) => SETTLE_SUCCESS[input.result],
    invalidate: [rentalKeys.all, walletKeys.me],
    invalidateOnConflict: true,
    onError,
  })
}

/**
 * Huỷ đơn (POST /:id/cancel, lý do 5–500 ký tự). Sau đó tải lại đơn, ví (tiền hoàn) và lịch trống của
 * món đồ, vì đơn huỷ nhả các ngày đã giữ.
 */
export const useRentalCancel = (orderId: string, toyId: string | undefined, onSuccess?: () => void) =>
  useApiMutation({
    mutationFn: (reason: string) => apiPost<RentalOrder>(`/rentals/${orderId}/cancel`, { reason }),
    successMessage: (order) => {
      const fee = order.cancellation?.fee ?? 0
      const refund = order.pricing.totalPayable - fee
      return order.status === 'CANCELLED' && fee > 0
        ? `Đã huỷ đơn. Hoàn ${refund.toLocaleString('vi-VN')} ₫ về ví người thuê, phí huỷ ${fee.toLocaleString('vi-VN')} ₫.`
        : 'Đã huỷ đơn. Người khác có thể thuê món đồ này.'
    },
    invalidate: [rentalKeys.all, walletKeys.me, ...(toyId ? [['toy-availability', toyId]] : [])],
    invalidateOnConflict: true,
    onSuccess,
  })

/** Số dư ví của người đang đăng nhập (GET /wallets/me) — dùng chung với màn hình Ví */
export { myWalletQuery, walletKeys }
export type { WalletSummary } from '../wallet/wallet-api'

/** details của lỗi 409 INSUFFICIENT_BALANCE khi thanh toán */
export interface InsufficientBalance {
  required: number
  balance: number
  shortfall: number
}

/** Kết quả POST /rentals/:id/voucher-preview: giá sau khi nhập mã, chưa trừ lượt voucher */
export interface RentalVoucherPreview {
  code: string
  rentalFee: number
  discountAmount: number
  rentalFeeAfterDiscount: number
  depositAmount: number
  totalPayable: number
}

/** Voucher người thuê chọn được cho đơn (GET /rentals/:id/vouchers); giảm nhiều nhất lên trước */
export interface RentalVoucherOption {
  code: string
  discountType: 'percentage' | 'fixed'
  discountValue: number
  maxDiscount?: number
  minOrderValue: number
  remaining: number
  validTo: string
  /** false khi đơn chưa đạt điều kiện (vd. tiền thuê tối thiểu); `reason` nói vì sao */
  usable: boolean
  /** Số tiền giảm trên tiền thuê của chính đơn này */
  discountAmount: number
  reason?: string
}

export const rentalVoucherOptionsQuery = (orderId: string) =>
  queryOptions({
    queryKey: rentalKeys.vouchers(orderId),
    queryFn: () => apiGet<RentalVoucherOption[]>(`/rentals/${orderId}/vouchers`),
    staleTime: 30_000,
  })

/** Mã lỗi voucher server trả về: khung thanh toán hiện ngay dưới ô nhập mã thay vì toast */
export const VOUCHER_ERROR_CODES = [
  'VOUCHER_NOT_FOUND',
  'VOUCHER_USED_UP',
  'VOUCHER_DISABLED',
  'VOUCHER_NOT_STARTED',
  'VOUCHER_EXPIRED',
  'MIN_ORDER_VALUE_NOT_MET',
  'VALIDATION_ERROR',
] as const

export const isVoucherError = (error: unknown): error is ApiError =>
  error instanceof ApiError && (VOUCHER_ERROR_CODES as readonly string[]).includes(error.code)

/** UC09: xem trước số tiền sau khi nhập voucher; lỗi do khung thanh toán tự hiển thị */
export const useRentalVoucherPreview = (orderId: string, onVoucherError: (error: ApiError) => void) =>
  useApiMutation({
    mutationFn: (voucherCode: string) =>
      apiPost<RentalVoucherPreview>(`/rentals/${orderId}/voucher-preview`, { voucherCode }),
    onError: (error) => {
      if (isVoucherError(error)) {
        onVoucherError(error)
        return true
      }
      return false
    },
  })

/**
 * Người thuê trả tiền thuê + cọc từ ví vào ký quỹ (POST /rentals/:id/pay), có thể kèm mã voucher (UC09).
 * Ví không đủ tiền thì không báo lỗi chung mà trả số tiền còn thiếu để khung thanh toán gợi ý nạp ví;
 * voucher vừa hết lượt hay hết hạn thì báo ngay dưới ô nhập mã.
 */
export const useRentalPayment = (
  orderId: string,
  onInsufficient: (details: InsufficientBalance) => void,
  onVoucherError: (error: ApiError) => void = () => {},
) =>
  useApiMutation({
    mutationFn: (voucherCode?: string) =>
      apiPost<RentalOrder>(`/rentals/${orderId}/pay`, voucherCode ? { voucherCode } : {}),
    successMessage: 'Đã thanh toán. Tiền thuê và tiền cọc đang được giữ trong ví ký quỹ ToyFlow.',
    invalidate: [rentalKeys.all, walletKeys.me],
    invalidateOnConflict: true,
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'INSUFFICIENT_BALANCE') {
        onInsufficient(error.details as InsufficientBalance)
        return true
      }
      if (isVoucherError(error)) {
        onVoucherError(error)
        return true
      }
      return false
    },
  })
