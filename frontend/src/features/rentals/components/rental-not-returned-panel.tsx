import { PackageX } from 'lucide-react'
import { useState } from 'react'

import { ReasonModal } from '../../../components/common'
import { formatVnd } from '../../toy-listings/format-vnd'
import { formatDateTime } from '../rental-display'
import { useReportNotReturned, type RentalOrderDetail } from '../rental-orders-api'

/**
 * Người thuê quá hạn lâu mà không trả đồ: chủ đồ mở khiếu nại để quản trị viên phán quyết tiền cọc.
 * Trước mốc `notReturnedFrom` (server tính) chỉ cho biết khi nào báo được.
 */
export function RentalNotReturnedPanel({ order, now }: { order: RentalOrderDetail; now: number }) {
  const [open, setOpen] = useState(false)
  const report = useReportNotReturned(order.id)
  if (!order.notReturnedFrom) return null

  if (now < Date.parse(order.notReturnedFrom)) {
    return (
      <p className="rental-decision__text">
        Nếu đến {formatDateTime(order.notReturnedFrom)} người thuê vẫn chưa gửi trả, bạn có thể báo không trả đồ tại đây.
      </p>
    )
  }

  return (
    <>
      <button type="button" className="rental-btn rental-btn--danger" onClick={() => setOpen(true)}>
        <PackageX aria-hidden /> Báo không trả đồ
      </button>
      <ReasonModal
        open={open}
        title="Báo người thuê không trả đồ?"
        okText="Gửi khiếu nại"
        label="Bạn đã liên hệ người thuê như thế nào"
        placeholder="VD: Đã nhắn và gọi 3 lần từ ngày 04/11 nhưng người thuê không trả lời."
        loading={report.isPending}
        onCancel={() => setOpen(false)}
        onSubmit={(description) => report.mutate(description, { onSuccess: () => setOpen(false) })}
      >
        <p className="mb-3">
          Đơn chuyển sang Đang khiếu nại, người thuê không gửi trả qua đơn được nữa. Họ có 72 giờ để phản hồi, sau đó
          quản trị viên quyết định. Nếu người thuê có lỗi, bạn nhận tiền thuê và tối đa {formatVnd(order.pricing.depositAmount)}{' '}
          từ tiền cọc.
        </p>
      </ReasonModal>
    </>
  )
}
