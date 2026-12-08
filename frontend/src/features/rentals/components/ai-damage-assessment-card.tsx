import { Bot, CheckCircle2, RotateCcw, Search, TriangleAlert } from 'lucide-react'
import { useRentalDamageAssessment, type DamageAssessmentFinding } from '../rental-orders-api'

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

export function AiDamageAssessmentCard({ orderId }: { orderId: string }) {
  const assessment = useRentalDamageAssessment(orderId)
  const result = assessment.data
  const needsManualReview = assessment.isError || result?.status === 'NEEDS_MANUAL_REVIEW'

  return (
    <section className="ai-damage-card" aria-labelledby="ai-damage-title">
      <div className="ai-damage-card__heading">
        <Bot aria-hidden />
        <div>
          <h3 id="ai-damage-title">AI đối chiếu ảnh giao và ảnh trả</h3>
          <p>Gemini chỉ đưa ra gợi ý để hỗ trợ bạn kiểm tra trực tiếp.</p>
        </div>
      </div>

      {!result && !assessment.isError && (
        <button
          type="button"
          className="rental-btn ai-damage-card__button"
          disabled={assessment.isPending}
          onClick={() => assessment.mutate()}
        >
          <Search aria-hidden />
          {assessment.isPending ? 'Đang đối chiếu ảnh…' : 'Phân tích ảnh bằng AI'}
        </button>
      )}

      {needsManualReview && (
        <div className="ai-damage-card__manual-wrap">
          <p className="ai-damage-card__manual" role="status">cần kiểm tra bằng mắt</p>
          <button
            type="button"
            className="rental-btn ai-damage-card__retry"
            disabled={assessment.isPending}
            onClick={() => assessment.mutate()}
          >
            <RotateCcw aria-hidden />
            {assessment.isPending ? 'Đang thử lại…' : 'Thử lại'}
          </button>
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
          <small className="ai-damage-card__disclaimer">{result.disclaimer}</small>
        </div>
      )}
    </section>
  )
}
