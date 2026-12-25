import { Check, ShieldAlert } from 'lucide-react'
import { RENTAL_STATUS_META, RENTAL_STEPS } from '../rental-display'
import type { RentalStatus } from '../rental-orders-api'

const ENDED: readonly RentalStatus[] = ['REJECTED', 'CANCELLED', 'EXPIRED']

/**
 * Thanh tiến trình bảy bước của đơn thuê (R03 III.4.1.2 (1)). Đơn đang khiếu nại hiện nhãn cảnh báo thay
 * cho thanh; đơn bị từ chối, huỷ hay quá hạn đã dừng giữa chừng nên chỉ còn nhãn trạng thái ở đầu trang.
 */
export function RentalProgress({ status }: { status: RentalStatus }) {
  if (ENDED.includes(status)) return null
  if (status === 'DISPUTING') {
    return (
      <p className="rental-progress__dispute" role="status">
        <ShieldAlert aria-hidden /> Đơn đang khiếu nại, các bước tạm dừng cho đến khi có phán quyết.
      </p>
    )
  }
  const reached = RENTAL_STEPS.findIndex((step) => step === status)

  return (
    <ol className="rental-progress" aria-label="Tiến trình đơn thuê">
      {RENTAL_STEPS.map((step, index) => {
        const done = index < reached || status === 'COMPLETED'
        return (
          <li
            key={step}
            className={`${done ? 'is-done' : ''} ${index === reached ? 'is-current' : ''}`.trim() || undefined}
            aria-current={index === reached ? 'step' : undefined}
          >
            <span aria-hidden="true">{done ? <Check /> : index + 1}</span>
            {RENTAL_STATUS_META[step].label}
            {done && <span className="sr-only"> (đã xong)</span>}
          </li>
        )
      })}
    </ol>
  )
}
