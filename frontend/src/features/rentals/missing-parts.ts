import { MISSING_PART_MAX_LENGTH, MISSING_PARTS_MAX_ITEMS } from './rental-orders-api'

/** Mỗi dòng một bộ phận; bỏ dòng trống và dòng trùng (không phân biệt hoa thường), như server */
export const parseMissingParts = (text: string): string[] => {
  const seen = new Set<string>()
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      const key = line.toLowerCase()
      if (!line || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

/** Lỗi của danh sách bộ phận thiếu (1–10 bộ phận, mỗi bộ phận tối đa 60 ký tự), hoặc null */
export const missingPartsErrorOf = (parts: string[]): string | null => {
  if (parts.length === 0) return 'Liệt kê ít nhất một bộ phận bị thiếu.'
  if (parts.length > MISSING_PARTS_MAX_ITEMS) return `Chỉ liệt kê tối đa ${MISSING_PARTS_MAX_ITEMS} bộ phận.`
  if (parts.some((part) => part.length > MISSING_PART_MAX_LENGTH))
    return `Mỗi bộ phận tối đa ${MISSING_PART_MAX_LENGTH} ký tự.`
  return null
}
