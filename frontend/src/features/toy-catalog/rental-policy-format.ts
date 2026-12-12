/** 24 → "24 giờ", 0.5 → "30 phút" (staging rút ngắn thời hạn xuống dưới 1 giờ để thử job hẹn giờ) */
export function formatHours(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} phút`
  return `${Number(hours.toFixed(2)).toLocaleString('vi-VN')} giờ`
}

/** 0.2 → "20%" */
export const formatPercent = (fraction: number) => `${Number((fraction * 100).toFixed(2)).toLocaleString('vi-VN')}%`
