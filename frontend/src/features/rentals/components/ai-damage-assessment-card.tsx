import { useState } from 'react'
import { Bot, CheckCircle2, RotateCcw, Search, TriangleAlert } from 'lucide-react'
import {
  useLatestRentalDamageAssessment,
  useRentalDamageAssessment,
  type DamageAssessmentFinding,
  type DamageAssessmentManualReason,
} from '../rental-orders-api'
import './ai-damage-assessment-card.css'

const CATEGORY_LABELS: Record<DamageAssessmentFinding['category'], string> = {
  CRACK: 'Nứt',
  BROKEN: 'Gãy/vỡ',
  SCRATCH: 'Trầy xước',
  DENT: 'Móp',
  STAIN: 'Vết bẩn',
  MISSING_PART: 'Thiếu bộ phận',
  DEFORMATION: 'Biến dạng',
  OTHER: 'Khác',
}

const SEVERITY_LABELS: Record<DamageAssessmentFinding['severity'], string> = {
  LOW: 'Nhẹ',
  MEDIUM: 'Vừa',
  HIGH: 'Nặng',
}

const PERMANENT_MANUAL_REASONS = new Set<DamageAssessmentManualReason>([
  'MISSING_PHOTOS',
  'LOW_CONFIDENCE',
  'POOR_IMAGE_QUALITY',
  'NOT_SAME_TOY',
  'NOT_COMPARABLE',
])

const DEFAULT_MAX_RETRIES = 3

/** Vì sao chưa có gợi ý. Lỗi dịch vụ AI nói riêng, không gọi là "chưa đủ tin cậy" (DEF-ST-98). */
const SERVICE_DOWN_TEXT = 'Dịch vụ AI đang gián đoạn nên chưa có gợi ý cho đơn này.'
const MANUAL_REASON_TEXT: Record<DamageAssessmentManualReason, string> = {
  FEATURE_DISABLED: 'Tính năng đối chiếu ảnh bằng AI đang tạm tắt.',
  MISSING_PHOTOS: 'Chưa đủ ảnh giao và ảnh trả để AI đối chiếu.',
  IMAGE_DOWNLOAD_FAILED: SERVICE_DOWN_TEXT,
  GEMINI_ERROR: SERVICE_DOWN_TEXT,
  INVALID_RESPONSE: SERVICE_DOWN_TEXT,
  LOW_CONFIDENCE: 'AI chưa đủ tin cậy để gợi ý.',
  POOR_IMAGE_QUALITY: 'Ảnh tối, mờ hoặc không đủ rõ nên AI không kết luận được.',
  NOT_SAME_TOY: 'AI không chắc ảnh giao và ảnh trả chụp cùng một món đồ chơi.',
  NOT_COMPARABLE: 'Ảnh giao và ảnh trả chụp khác góc nên AI không so sánh được.',
}

/** Chủ đồ kiểm tra món đồ tại chỗ; quản trị viên chỉ có ảnh và lời khai (R03 III.4, UC19). */
const AUDIENCE_TEXT = {
  owner: {
    intro: 'Gemini chỉ đưa ra gợi ý để hỗ trợ bạn kiểm tra trực tiếp.',
    advice: 'Hãy kiểm tra đồ chơi trực tiếp; nếu thấy hư hỏng, chọn "Hư hỏng" để quản trị viên ToyFlow xem xét.',
  },
  admin: {
    intro: 'Gemini chỉ đưa ra gợi ý, không quyết định thay quản trị viên.',
    advice: 'Quản trị viên tự đối chiếu ảnh giao và ảnh trả, cùng lời khai của hai bên.',
  },
} as const

const percent = (fraction: number) => `${Math.round(fraction * 100)}%`

/** "Độ tin cậy 72% (dưới ngưỡng 80%)"; kết quả cũ chưa lưu độ tin cậy thì chỉ nêu ngưỡng. */
function confidenceNote(confidence: number | undefined, threshold: number | undefined): string | undefined {
  if (threshold === undefined) return undefined
  if (confidence === undefined) return `AI chỉ đưa ra gợi ý khi độ tin cậy từ ${percent(threshold)} trở lên.`
  return `Độ tin cậy ${percent(confidence)} (${confidence < threshold ? 'dưới ngưỡng' : 'ngưỡng'} ${percent(threshold)})`
}

interface AiDamageAssessmentCardProps {
  orderId: string
  readOnly?: boolean
  /** Trang khiếu nại của Admin dùng 'admin': lời khuyên dành cho quản trị viên */
  audience?: keyof typeof AUDIENCE_TEXT
}

export function AiDamageAssessmentCard({
  orderId,
  readOnly = false,
  audience = readOnly ? 'admin' : 'owner',
}: AiDamageAssessmentCardProps) {
  const latest = useLatestRentalDamageAssessment(orderId)
  const assessment = useRentalDamageAssessment(orderId)
  const [localErrorAttempts, setLocalErrorAttempts] = useState(0)

  const result = assessment.data ?? latest.data ?? undefined
  const needsManualReview = assessment.isError || result?.status === 'NEEDS_MANUAL_REVIEW'
  const isPermanentManual =
    result?.status === 'NEEDS_MANUAL_REVIEW' &&
    result.reason != null &&
    PERMANENT_MANUAL_REASONS.has(result.reason)
  const attemptsExhausted =
    (result?.status === 'NEEDS_MANUAL_REVIEW' && Boolean(result.attemptsExhausted)) ||
    localErrorAttempts >= DEFAULT_MAX_RETRIES
  const text = AUDIENCE_TEXT[audience]
  // Yêu cầu vừa lỗi thì nói theo lỗi đó, không theo kết quả đã lưu trước đó
  const manualResult = !assessment.isError && result?.status === 'NEEDS_MANUAL_REVIEW' ? result : undefined
  const manualReasonText = manualResult?.reason ? MANUAL_REASON_TEXT[manualResult.reason] : SERVICE_DOWN_TEXT
  const manualConfidence = confidenceNote(manualResult?.confidence, manualResult?.threshold)
  const canRetry = !readOnly && needsManualReview && !isPermanentManual && !attemptsExhausted

  const handleAnalyze = () => {
    if (assessment.isPending) return
    if (assessment.isError) {
      setLocalErrorAttempts((prev) => prev + 1)
    }
    assessment.mutate()
  }

  return (
    <section className="ai-damage-card" aria-labelledby="ai-damage-title">
      <div className="ai-damage-card__heading">
        <Bot aria-hidden />
        <div>
          <h3 id="ai-damage-title">AI đối chiếu ảnh giao và ảnh trả</h3>
          <p>{text.intro}</p>
        </div>
      </div>

      {!result && !assessment.isError && !readOnly && (
        <button
          type="button"
          className="rental-btn ai-damage-card__button"
          disabled={assessment.isPending || latest.isLoading}
          onClick={handleAnalyze}
        >
          <Search aria-hidden />
          {assessment.isPending
            ? 'Đang đối chiếu ảnh…'
            : latest.isLoading
              ? 'Đang tải kết quả…'
              : 'Phân tích ảnh bằng AI'}
        </button>
      )}

      {!result && !assessment.isError && readOnly && !latest.isLoading && (
        <p className="ai-damage-card__limit-note">Chưa có kết quả đối chiếu AI cho đơn này.</p>
      )}

      {needsManualReview && (
        <div className="ai-damage-card__manual-wrap">
          <p className="ai-damage-card__manual" role="status">cần kiểm tra bằng mắt</p>
          {/* SRS: kết quả AI không đủ tin cậy (dưới ngưỡng) thì khuyên để quản trị viên xem xét */}
          <p className="ai-damage-card__admin-note">
            {manualReasonText} {text.advice}
          </p>
          {manualConfidence && <p className="ai-damage-card__confidence-note">{manualConfidence}</p>}
          {canRetry && (
            <button
              type="button"
              className="rental-btn ai-damage-card__retry"
              disabled={assessment.isPending}
              onClick={handleAnalyze}
            >
              <RotateCcw aria-hidden />
              {assessment.isPending ? 'Đang thử lại…' : 'Thử lại'}
            </button>
          )}
          {attemptsExhausted && !isPermanentManual && (
            <p className="ai-damage-card__limit-note">Đã hết lượt thử lại AI cho đơn này.</p>
          )}
        </div>
      )}

      {result?.status === 'COMPLETED' && (
        <div className={`ai-damage-card__result is-${result.assessment === 'POSSIBLE_DAMAGE' ? 'warning' : 'clear'}`}>
          <div className="ai-damage-card__verdict">
            {result.assessment === 'POSSIBLE_DAMAGE' ? <TriangleAlert aria-hidden /> : <CheckCircle2 aria-hidden />}
            <div>
              <strong>
                {result.assessment === 'POSSIBLE_DAMAGE' ? 'Có dấu hiệu hư hỏng cần kiểm tra' : 'Chưa thấy hư hỏng rõ ràng'}
              </strong>
              <span>Độ tin cậy {Math.round(result.confidence * 100)}%</span>
            </div>
          </div>
          {result.summary && <p>{result.summary}</p>}
          {result.findings.length > 0 && (
            <ul className="ai-damage-card__findings">
              {result.findings.map((finding, index) => (
                <li key={`${finding.category}-${index}`}>
                  <strong>{CATEGORY_LABELS[finding.category]} · {SEVERITY_LABELS[finding.severity]}</strong>
                  <span>{finding.description}</span>
                  <small>
                    Ảnh giao: {finding.deliveryPhotoIndexes.join(', ')} · Ảnh trả: {finding.returnPhotoIndexes.join(', ')}
                  </small>
                </li>
              ))}
            </ul>
          )}
          <small className="ai-damage-card__disclaimer">
            {/* Lời nhắc của máy chủ viết cho chủ đồ ("kiểm tra trực tiếp trước khi quyết toán") */}
            {audience === 'admin' ? `Kết quả AI chỉ mang tính gợi ý. ${text.advice}` : result.disclaimer}
          </small>
        </div>
      )}
    </section>
  )
}
