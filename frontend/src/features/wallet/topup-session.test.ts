import { afterEach, describe, expect, it } from 'vitest'

import {
  clearTopupReturn,
  isSafeReturnPath,
  parseTopupInput,
  parseTopupRequest,
  readTopupReturn,
  rememberTopupReturn,
  suggestedTopupAmount,
  topupAmountError,
  walletTopupLink,
} from './topup-session'

describe('top-up helpers', () => {
  afterEach(() => sessionStorage.clear())

  it('only accepts in-app return paths', () => {
    expect(isSafeReturnPath('/rentals/mine/123')).toBe(true)
    expect(isSafeReturnPath('//evil.com')).toBe(false)
    expect(isSafeReturnPath('https://evil.com')).toBe(false)
    expect(isSafeReturnPath('/\\evil.com')).toBe(false)
    expect(isSafeReturnPath(null)).toBe(false)
  })

  it('remembers and clears the page to come back to', () => {
    rememberTopupReturn('/rentals/mine/1')
    expect(readTopupReturn()).toBe('/rentals/mine/1')
    clearTopupReturn()
    expect(readTopupReturn()).toBeUndefined()

    rememberTopupReturn('//evil.com')
    expect(readTopupReturn()).toBeUndefined()
  })

  it('suggests the shortfall rounded up to a thousand, within the limits', () => {
    expect(suggestedTopupAmount(123_456)).toBe(124_000)
    expect(suggestedTopupAmount(3_000)).toBe(10_000)
    expect(suggestedTopupAmount(150_000_000)).toBe(100_000_000)
  })

  it('builds and reads the wallet link that opens the top-up dialog', () => {
    const link = walletTopupLink('/wallet', 124_000, '/rentals/mine/1')
    expect(link).toBe('/wallet?topup=124000&returnTo=%2Frentals%2Fmine%2F1')

    const params = new URLSearchParams(link.split('?')[1])
    expect(parseTopupRequest(params)).toEqual({ amount: 124_000, returnTo: '/rentals/mine/1' })
    expect(parseTopupRequest(new URLSearchParams('topup=5&returnTo=//x'))).toEqual({
      amount: undefined,
      returnTo: undefined,
    })
    expect(parseTopupRequest(new URLSearchParams('type=rental'))).toBeUndefined()
  })

  it('validates the amount against the limits', () => {
    expect(topupAmountError(undefined)).toMatch(/nhập số tiền/)
    expect(topupAmountError(9_999)).toMatch(/tối thiểu/)
    expect(topupAmountError(100_000_001)).toMatch(/tối đa/)
    expect(topupAmountError(200_000)).toBeUndefined()
  })
})

// DEF-ST-16: mọi cách người dùng có thể gõ vào ô số tiền nạp
describe('parseTopupInput (DEF-ST-16)', () => {
  it.each([
    ['50000', 50_000],
    ['50.000', 50_000],
    ['5.0000', 50_000],
    [' 50 000 ', 50_000],
    ['50\u00a0000', 50_000],
    ['50000₫', 50_000],
    ['50.000 ₫', 50_000],
    ['50000đ', 50_000],
    ['50000 VND', 50_000],
    ['50000vnđ', 50_000],
    ['000010000', 10_000],
    ['10000', 10_000],
    ['100000000', 100_000_000],
    ['100.000.000', 100_000_000],
    ['9999', 9_999],
    ['100000001', 100_000_001],
  ])('nhận "%s" là %i', (typed, amount) => {
    expect(parseTopupInput(typed)).toEqual({ amount })
  })

  it.each(['', '   ', '₫'])('ô trống "%s": chưa có số, không báo lỗi dạng', (typed) => {
    expect(parseTopupInput(typed)).toEqual({ amount: undefined })
  })

  it.each([
    ['1e5', /số mũ/],
    ['1E5', /số mũ/],
    ['1e+5', /số mũ/],
    ['2.5e4', /số mũ/],
    ['-50000', /không được âm/],
    ['-1', /không được âm/],
    ['−50000', /không được âm/],
    ['50000-', /không được âm/],
    ['100,000', /dấu phẩy/],
    ['10000,5', /dấu phẩy/],
    ['+50000', /Chỉ nhập chữ số/],
    ['abc', /Chỉ nhập chữ số/],
    ['5O000', /Chỉ nhập chữ số/],
    ['50k', /Chỉ nhập chữ số/],
    ['１００００', /Chỉ nhập chữ số/],
    ['...', /Chỉ nhập chữ số/],
  ])('từ chối "%s" (không tự đổi thành số khác)', (typed, message) => {
    const parsed = parseTopupInput(typed)
    expect(parsed.amount).toBeUndefined()
    expect(parsed.formatError).toMatch(message)
  })

  it('giới hạn 10.000 – 100.000.000 vẫn do topupAmountError kiểm', () => {
    expect(topupAmountError(parseTopupInput('9.999').amount)).toMatch(/tối thiểu là 10\.000/)
    expect(topupAmountError(parseTopupInput('10.000').amount)).toBeUndefined()
    expect(topupAmountError(parseTopupInput('100.000.000').amount)).toBeUndefined()
    expect(topupAmountError(parseTopupInput('100.000.001').amount)).toMatch(/tối đa/)
  })
})

describe('bộ đọc số tiền dùng chung', () => {
  it('ô nạp và ô rút cùng dùng parseVndAmountInput', async () => {
    const { parseVndAmountInput } = await import('../toy-listings/format-vnd')
    expect(parseTopupInput).toBe(parseVndAmountInput)
  })
})
