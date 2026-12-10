const vndFormatter = new Intl.NumberFormat('vi-VN')

/** 45000 → "45.000 ₫" */
export function formatVnd(amount: number): string {
  return `${vndFormatter.format(amount)} ₫`
}

/** Dùng cho InputNumber: hiển thị dấu chấm phân cách hàng nghìn kiểu Việt Nam */
export const vndInputFormatter = (value: number | string | undefined) =>
  value === undefined || value === '' ? '' : vndFormatter.format(Number(value))

export const vndInputParser = (value: string | undefined) => Number((value ?? '').replace(/\D/g, ''))

export interface VndAmountInput {
  /** Số tiền đọc được; undefined khi ô trống hoặc nhập sai dạng */
  amount: number | undefined
  /** Lỗi dạng nhập (âm, số mũ, chữ cái…): báo ngay, không tự sửa thành số khác */
  formatError?: string
}

/** Khoảng trắng (\s gồm cả khoảng trắng không ngắt dòng) và đơn vị tiền ở cuối: "50.000 ₫", "50000 VND", "50 000đ" */
const SPACES = /\s+/g
const CURRENCY_SUFFIX = /(₫|đ|vnđ|vnd)$/i

/**
 * DEF-ST-16: đọc ô số tiền (nạp, rút). Chỉ nhận chữ số 0–9; dấu chấm là phân cách hàng nghìn (cách các ô hiển thị số tiền)
 * và được bỏ qua. Không tự sửa dạng sai thành số khác: "1e5" trước đây thành 15, "-50000" thành 50.000.
 */
export function parseVndAmountInput(raw: string): VndAmountInput {
  const text = raw.replace(SPACES, '').replace(CURRENCY_SUFFIX, '')
  if (text === '') return { amount: undefined }
  if (/[-−–]/.test(text)) return { amount: undefined, formatError: 'Số tiền không được âm. Chỉ nhập chữ số 0–9.' }
  if (/\d[eE]|[eE]\d/.test(text)) {
    return { amount: undefined, formatError: 'Không nhập dạng số mũ (như 1e5). Hãy gõ đủ chữ số, ví dụ 100000.' }
  }
  if (text.includes(',')) {
    return { amount: undefined, formatError: 'Số tiền là số nguyên, không có dấu phẩy. Ví dụ: 100000 hoặc 100.000.' }
  }
  const digits = text.replace(/\./g, '')
  if (!/^\d+$/.test(digits)) return { amount: undefined, formatError: 'Chỉ nhập chữ số 0–9.' }
  return { amount: Number(digits) }
}
