import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { conditionStatusQuery, conditionSuggestionQuery } from '../toy-condition-api'

interface ConditionSuggestionProps {
  /** Ảnh chính vừa chọn (chưa tải lên) */
  photo: { key: string; file: File }
  value: string
  onApply: (condition: string) => void
}

/** Gợi ý tình trạng từ ảnh chính. AI không tự điền: người đăng bấm dùng hoặc tự chọn ô khác. */
export function ConditionSuggestion({ photo, value, onApply }: ConditionSuggestionProps) {
  const status = useQuery(conditionStatusQuery)
  const enabled = status.data?.enabled === true
  const { data, isError, isFetching } = useQuery({ ...conditionSuggestionQuery(photo), enabled })
  if (!enabled) return null

  let content: ReactNode
  if (isFetching) content = 'AI đang xem ảnh chính để gợi ý tình trạng...'
  else if (isError) content = 'AI chưa gợi ý được. Vui lòng tự chọn tình trạng.'
  else if (!data) return null
  else {
    const percent = `${Math.floor(data.confidence * 100)}%`
    const { suggestedCondition } = data
    if (suggestedCondition) {
      content = (
        <>
          <span>
            AI gợi ý: <strong>{suggestedCondition}</strong> (độ tin cậy {percent}). Bạn vẫn có thể chọn khác.
          </span>
          {value !== suggestedCondition && (
            <button type="button" className="condition-ai__apply" onClick={() => onApply(suggestedCondition)}>
              Dùng gợi ý
            </button>
          )}
        </>
      )
    } else if (data.imageProblem) {
      content = `Ảnh chính quá ${data.imageProblem === 'dark' ? 'tối' : 'mờ'} nên AI không gợi ý được. Vui lòng chọn ảnh rõ hơn hoặc tự chọn tình trạng.`
    } else if (data.label === 'hong') {
      content = 'AI thấy ảnh có thể có dấu hiệu hỏng hoặc thiếu bộ phận. Vui lòng kiểm tra lại đồ chơi và tự chọn tình trạng.'
    } else {
      content = `AI chưa đủ chắc chắn (${percent}). Vui lòng tự chọn tình trạng.`
    }
  }

  return (
    <div className="condition-ai" role="status">
      <Sparkles aria-hidden />
      {content}
    </div>
  )
}
