import dayjs from 'dayjs'
import { inVietnam } from '../../utils/dayjs'
import { useEffect, useState } from 'react'
import {
  RENTER_COMPLAINT_HOURS,
  type DisputeStatus,
  type HandoverMethod,
  type RentalGroup,
  type RentalOrder,
  type RentalRole,
  type RentalStatus,
} from './rental-orders-api'

/** Nhãn và tông màu trạng thái đơn thuê; tông map sang class .rental-status--{tone} */
export const RENTAL_STATUS_META: Record<RentalStatus, { label: string; tone: 'wait' | 'go' | 'done' | 'stop' | 'alert' }> = {
  PENDING: { label: 'Chờ duyệt', tone: 'wait' },
  ACCEPTED: { label: 'Chờ thanh toán', tone: 'go' },
  PAID: { label: 'Đã thanh toán', tone: 'go' },
  SHIPPING: { label: 'Đang giao', tone: 'go' },
  IN_USE: { label: 'Đang thuê', tone: 'go' },
  RETURNING: { label: 'Đang trả đồ', tone: 'go' },
  COMPLETED: { label: 'Hoàn tất', tone: 'done' },
  REJECTED: { label: 'Đã từ chối', tone: 'stop' },
  CANCELLED: { label: 'Đã huỷ', tone: 'stop' },
  EXPIRED: { label: 'Quá hạn', tone: 'stop' },
  DISPUTING: { label: 'Đang khiếu nại', tone: 'alert' },
}

/** Nhãn bộ lọc theo nhóm trạng thái; nhóm gom nhiều trạng thái ở server (vd. Đang diễn ra = ACCEPTED…RETURNING) */
export const RENTAL_GROUP_LABELS: Record<RentalGroup, string> = {
  all: 'Tất cả',
  pending: 'Chờ duyệt',
  active: 'Đang diễn ra',
  completed: 'Hoàn tất',
  cancelled: 'Đã huỷ',
  disputed: 'Tranh chấp',
}
/** Bộ lọc của chủ đồ: các bước cần chú ý trước, sau đó là kết cục */
export const OWNER_STATUS_FILTERS: readonly RentalStatus[] = [
  'PENDING',
  'ACCEPTED',
  'PAID',
  'SHIPPING',
  'IN_USE',
  'RETURNING',
  'DISPUTING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
]

/** Bộ lọc của người thuê: việc cần làm (thanh toán, nhận đồ) trước, kết cục sau */
export const RENTER_STATUS_FILTERS: readonly RentalStatus[] = [
  'PENDING',
  'ACCEPTED',
  'PAID',
  'SHIPPING',
  'IN_USE',
  'RETURNING',
  'DISPUTING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
]

/** Lý do từ chối gợi ý — chủ đồ vẫn sửa được (5–500 ký tự như server) */
export const OWNER_REJECT_REASON_PRESETS = [
  'Đồ chơi đang cần sửa chữa, chưa cho thuê được.',
  'Mình không sắp xếp được thời gian giao nhận trong những ngày này.',
  'Mình cần dùng đồ chơi trong khoảng thời gian này.',
  'Điểm tin cậy của người thuê chưa phù hợp với món đồ này.',
] as const

const dayMonth = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })
const dayMonthYear = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })
const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'short', timeZone: 'Asia/Ho_Chi_Minh' })
const dateTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

export const formatDayMonth = (date: string) => dayMonth.format(dayjs(date).toDate())
export const formatFullDate = (date: string) => dayMonthYear.format(dayjs(date).toDate())
export const formatWeekday = (date: string) => weekday.format(dayjs(date).toDate())
export const formatDateTime = (date: string) => dateTime.format(new Date(date))

/** Số ngày thuê tính cả ngày nhận và ngày trả */
export const rentalDays = (period: { startDate: string; endDate: string }) =>
  dayjs(period.endDate).diff(dayjs(period.startDate), 'day') + 1

/** Ngày trả của đơn mới nhận hôm nay: ngày nhận là ngày 1, theo lịch Việt Nam (YYYY-MM-DD) */
export const endDateIfReceivedToday = (days: number, now: number = Date.now()) =>
  inVietnam(new Date(now)).add(days - 1, 'day').format('YYYY-MM-DD')

/** "còn 5 giờ 12 phút" / "còn 2 ngày 3 giờ"; null khi đã quá hạn */
export const formatRemaining = (dueAt: string, now: number): string | null => {
  const ms = new Date(dueAt).getTime() - now
  if (ms <= 0) return null
  const minutes = Math.floor(ms / 60_000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return `còn ${days} ngày ${hours} giờ`
  if (hours > 0) return `còn ${hours} giờ ${mins} phút`
  return `còn ${Math.max(mins, 1)} phút`
}

/** Hạn trả là hết ngày endDate: "còn 3 ngày" / "trả trong hôm nay" / "trễ 2 ngày" */
export const describeReturnDue = (endDate: string, now: number): { text: string; late: boolean; today: boolean } => {
  const daysLeft = dayjs(endDate).startOf('day').diff(dayjs(now).startOf('day'), 'day')
  if (daysLeft > 0) return { text: `còn ${daysLeft} ngày`, late: false, today: false }
  if (daysLeft === 0) return { text: 'trả trong hôm nay', late: false, today: true }
  return { text: `trễ ${-daysLeft} ngày`, late: true, today: false }
}

const DAY_MS = 86_400_000

/**
 * Phí trả trễ tạm tính nếu gửi trả lúc `now`, theo cách server chốt: hạn là 00:00 (giờ VN) sau ngày trả,
 * mỗi ngày trễ (làm tròn lên) tính bằng một ngày thuê, tối đa bằng tiền cọc. Con số cuối do server tính.
 */
export const estimateLateFee = (order: Pick<RentalOrder, 'period' | 'pricing'>, now: number) => {
  if (!order.period) return { lateDays: 0, lateFee: 0 }
  const dueAt = Date.parse(`${order.period.endDate}T00:00:00+07:00`) + DAY_MS
  const lateDays = now > dueAt ? Math.ceil((now - dueAt) / DAY_MS) : 0
  const lateFee = Math.min(lateDays * order.pricing.dailyRate, order.pricing.depositAmount)
  return { lateDays, lateFee }
}

/** Bảy bước của một đơn thuê (R03 III.4.1.2 (1)); trạng thái chỉ đi tới */
export const RENTAL_STEPS = ['PENDING', 'ACCEPTED', 'PAID', 'SHIPPING', 'IN_USE', 'RETURNING', 'COMPLETED'] as const satisfies readonly RentalStatus[]

/** Hệ thống tự chuyển trạng thái khi hết hạn (note "system:<timer>" ở server) */
const SYSTEM_NOTES: Record<string, string> = {
  OWNER_RESPONSE: 'Chủ đồ không phản hồi trong thời hạn.',
  PAYMENT: 'Người thuê không thanh toán trong thời hạn.',
  RECEIPT_CONFIRM: 'Người thuê không xác nhận trong thời hạn nên hệ thống tự xác nhận đã nhận đồ.',
  SETTLEMENT: 'Chủ đồ không kiểm tra trong thời hạn nên đơn được quyết toán là còn tốt.',
}

/** Ghi chú lịch sử cho người đọc: đổi mã nội bộ của server ("cancel:RENTER: …", "system:PAYMENT") thành câu tiếng Việt */
export const historyNoteText = (note: string | undefined): string | undefined => {
  if (!note) return undefined
  const cancel = /^cancel:(?:RENTER|OWNER):\s*([\s\S]*)$/.exec(note)
  if (cancel) return cancel[1] ? `Lý do huỷ: ${cancel[1]}` : undefined
  const system = /^system:(\w+)/.exec(note)
  return system ? SYSTEM_NOTES[system[1]] : note
}

/** "Giao tận nơi, GHN, mã vận đơn GHN123" / "Người thuê đến lấy" */
export const handoverMethodText = (how: { method?: HandoverMethod; carrierName?: string; trackingCode?: string }) => {
  if (how.method === 'LOCAL_PICKUP') return 'Người thuê đến lấy'
  const carrier = how.carrierName?.trim()
  const tracking = how.trackingCode?.trim()
  return ['Giao tận nơi', carrier, tracking && `mã vận đơn ${tracking}`].filter(Boolean).join(', ')
}

/** Tỷ lệ phí huỷ mặc định của server (cấu hình được): % tiền thuê khi người thuê huỷ đơn đã thanh toán */
export const DEFAULT_CANCEL_FEE_RATE = 0.2

/** Lý do huỷ gợi ý theo vai trò; người dùng vẫn sửa được (5–500 ký tự như server) */
export const CANCEL_REASON_PRESETS: Record<RentalRole, readonly string[]> = {
  renter: [
    'Gia đình đổi kế hoạch, không còn cần thuê nữa.',
    'Mình đã tìm được món đồ chơi khác phù hợp hơn.',
    'Chủ đồ chưa giao đúng hẹn.',
  ],
  owner: [
    'Đồ chơi bị hỏng, chưa thể cho thuê.',
    'Mình không sắp xếp được việc giao đồ trong những ngày này.',
    'Mình cần dùng đồ chơi trong khoảng thời gian này.',
  ],
}

export type CancelPreview =
  | { allowed: true; paid: boolean; fee: number; refund: number; feeWaived: boolean }
  | { allowed: false; reason: 'shipped' | 'use-reject' | 'closed' }

/**
 * Hệ quả nếu huỷ lúc `now`, theo chính sách huỷ của server: chờ duyệt/chờ thanh toán thì chưa có tiền;
 * đã thanh toán thì chủ đồ huỷ hoàn 100%, người thuê huỷ mất phí (miễn khi tới ngày nhận mà chưa được giao);
 * từ lúc giao trở đi thì không huỷ được. Phí cuối cùng do server chốt.
 */
export const previewCancel = (order: RentalOrder, role: RentalRole, now: number): CancelPreview => {
  switch (order.status) {
    case 'PENDING':
      return role === 'owner'
        ? { allowed: false, reason: 'use-reject' }
        : { allowed: true, paid: false, fee: 0, refund: 0, feeWaived: false }
    case 'ACCEPTED':
      return { allowed: true, paid: false, fee: 0, refund: 0, feeWaived: false }
    case 'PAID': {
      const total = order.pricing.totalPayable
      if (role === 'owner') return { allowed: true, paid: true, fee: 0, refund: total, feeWaived: false }
      // Đơn mới chưa có kỳ thuê: quá hạn gửi hàng thì được huỷ miễn phí; đơn cũ tính theo ngày bắt đầu
      const rentalStarted = order.period
        ? now >= Date.parse(`${order.period.startDate}T00:00:00+07:00`)
        : Boolean(order.shipDueAt) && now >= Date.parse(order.shipDueAt as string)
      const fee = rentalStarted ? 0 : Math.min(Math.round(DEFAULT_CANCEL_FEE_RATE * order.pricing.rentalFee), total)
      return { allowed: true, paid: true, fee, refund: total - fee, feeWaived: rentalStarted }
    }
    case 'SHIPPING':
    case 'IN_USE':
    case 'RETURNING':
    case 'DISPUTING':
      return { allowed: false, reason: 'shipped' }
    default:
      return { allowed: false, reason: 'closed' }
  }
}

/** Thời điểm hiện tại, cập nhật định kỳ để đếm ngược hạn phản hồi/thanh toán */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

/** Lý do khiếu nại: của người thuê khi nhận đồ (UC17) và của chủ đồ khi quyết toán Hư hỏng */
export const COMPLAINT_REASON_META: Record<string, { label: string; hint?: string }> = {
  DAMAGED_ON_RECEIPT: { label: 'Hư hỏng khi nhận', hint: 'Nứt, gãy, không hoạt động ngay khi mở ra' },
  MISSING_PARTS: { label: 'Thiếu bộ phận', hint: 'Thiếu chi tiết, phụ kiện so với ảnh và mô tả' },
  NOT_AS_DESCRIBED: { label: 'Không đúng mô tả', hint: 'Khác mẫu, khác tình trạng chủ đồ đã ghi' },
  OTHER: { label: 'Vấn đề khác', hint: 'Mô tả cụ thể ở bên dưới' },
  DAMAGED_ON_RETURN: { label: 'Hư hỏng khi trả' },
  NOT_RETURNED: { label: 'Không trả đồ' },
}

export const complaintReasonLabel = (reason: string) => COMPLAINT_REASON_META[reason]?.label ?? reason

/** Trạng thái khiếu nại; tông dùng chung class .rental-status--{tone} */
export const DISPUTE_STATUS_META: Record<DisputeStatus, { label: string; tone: 'wait' | 'go' | 'done' | 'stop' | 'alert' }> = {
  open: { label: 'Chờ phản hồi', tone: 'alert' },
  under_review: { label: 'Quản trị viên đang xem xét', tone: 'wait' },
  resolved: { label: 'Đã có phán quyết', tone: 'done' },
  closed: { label: 'Đã đóng', tone: 'stop' },
}

/** Hạn người thuê khiếu nại: 24 giờ kể từ lúc nhận đồ; null khi chưa nhận */
export const renterComplaintDueAt = (rentalStartedAt: string | undefined): string | null =>
  rentalStartedAt
    ? new Date(new Date(rentalStartedAt).getTime() + RENTER_COMPLAINT_HOURS * 3_600_000).toISOString()
    : null
