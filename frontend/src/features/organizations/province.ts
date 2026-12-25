import { withoutTones } from '../../utils/text'

/**
 * GB-52: tên tỉnh để so sánh, bỏ dấu, hoa/thường và chữ "Tỉnh", "TP.", "Thành phố" ở đầu (như
 * provinceNamePattern của máy chủ): "Tỉnh Lào Cai" và "lao cai" là một.
 */
export const provinceKey = (province: string): string => {
  const typed = withoutTones(province)
  return typed.replace(/^(?:tp\.?|thanh pho|tinh)\s*/, '') || typed
}

/** Mỗi tỉnh một lựa chọn (cách viết gặp đầu tiên), xếp theo tên */
export const distinctProvinces = (provinces: readonly string[]): string[] => {
  const byKey = new Map<string, string>()
  for (const province of provinces) {
    const key = provinceKey(province)
    if (!byKey.has(key)) byKey.set(key, province)
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'vi'))
}
