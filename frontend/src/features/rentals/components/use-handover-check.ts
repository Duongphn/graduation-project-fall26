import { useState } from 'react'
import { HANDOVER_MISSING_NOTE_MIN, type HandoverCheck } from '../rental-orders-api'

/** Trạng thái câu hỏi "Đủ như mô tả / Có thiếu chi tiết" của một lần bàn giao (GB-41, GB-42) */
export function useHandoverCheck() {
  const [complete, setComplete] = useState<boolean | null>(null)
  const [missingNote, setMissingNote] = useState('')
  const [touched, setTouched] = useState(false)

  const noteLength = missingNote.trim().length
  const error =
    complete === null
      ? 'Vui lòng chọn đồ chơi đủ như mô tả hay có thiếu chi tiết.'
      : complete === false && noteLength < HANDOVER_MISSING_NOTE_MIN
        ? `Ghi rõ thiếu chi tiết gì, ít nhất ${HANDOVER_MISSING_NOTE_MIN} ký tự.`
        : null

  /** Đánh dấu đã thử gửi; trả về kết quả hợp lệ, hoặc null để form dừng lại */
  const validate = (): HandoverCheck | null => {
    setTouched(true)
    if (error || complete === null) return null
    return complete ? { complete: true } : { complete: false, missingNote: missingNote.trim() }
  }

  return { complete, setComplete, missingNote, setMissingNote, error: touched ? error : null, validate }
}

/** Câu thêm vào hộp xác nhận, để người bấm thấy lại điều mình đã khai */
export const handoverCheckSummary = (check: HandoverCheck) =>
  check.complete ? 'Bạn xác nhận đồ chơi đủ như mô tả.' : `Bạn báo thiếu chi tiết: ${check.missingNote}.`
