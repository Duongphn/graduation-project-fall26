import { queryOptions } from '@tanstack/react-query'
import { apiGet, apiPostForm } from '../../services/http'

export interface ConditionSuggestionResult {
  label: 'moi' | 'tot' | 'tray_xuoc' | 'hong'
  /** 0 đến 1 */
  confidence: number
  /** Một giá trị của CONDITION_OPTIONS; null: AI chưa đủ chắc hoặc thấy dấu hiệu hỏng */
  suggestedCondition: string | null
  needsManualCheck: boolean
  /** Ảnh quá tối hoặc quá mờ nên AI không gợi ý */
  imageProblem: 'dark' | 'blurry' | null
}

/** Hỏi trước khi gửi ảnh: máy chủ tắt tính năng thì form không tải ảnh lên vô ích */
export const conditionStatusQuery = queryOptions({
  queryKey: ['toy-condition', 'status'],
  queryFn: () => apiGet<{ enabled: boolean }>('/ai/toy-condition'),
  staleTime: 5 * 60_000,
  retry: false,
})

export const conditionSuggestionQuery = (photo: { key: string; file: File }) =>
  queryOptions({
    queryKey: ['toy-condition', 'photo', photo.key],
    queryFn: () => {
      const form = new FormData()
      form.append('image', photo.file)
      return apiPostForm<ConditionSuggestionResult>('/ai/toy-condition', form)
    },
    // Cùng một ảnh thì kết quả không đổi
    staleTime: Infinity,
    retry: false,
  })
