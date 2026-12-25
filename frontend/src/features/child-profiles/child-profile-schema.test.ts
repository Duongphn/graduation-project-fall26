import { describe, expect, it } from 'vitest'

import { nextBudgetText, parseBudget } from './child-profile-schema'

/** Gõ từng ký tự như trên bàn phím */
const type = (text: string, start = '') => [...text].reduce((value, char) => nextBudgetText(value, value + char), start)

// DEF-ST-120
describe('ngân sách tối đa của bé', () => {
  it.each([
    ['1250000', 1_250_000],
    ['1.250.000', 1_250_000],
    ['1,250,000', 1_250_000],
    ['1 250 000', 1_250_000],
    [' 50.000 ', 50_000],
  ])('đọc %j thành %d', (text, amount) => {
    expect(parseBudget(text)).toBe(amount)
  })

  it.each(['12.5.0', '12.50', '1.2500', '1.250,000', '.500', '500.', '1..000', '1.000,00', '-5000'])(
    'không đoán số từ %j',
    (text) => {
      expect(parseBudget(text)).toBeUndefined()
    },
  )

  it('gõ chữ số thì tự chèn dấu chấm, xoá chữ số thì chèn lại', () => {
    expect(type('1250000')).toBe('1.250.000')
    expect(nextBudgetText('12.345', '12.34')).toBe('1.234')
    expect(nextBudgetText('12.345', '2.345')).toBe('2.345')
    expect(nextBudgetText('12.345', '')).toBe('')
  })

  it('tự gõ dấu ngăn cách đúng chỗ thì nhận, sai chỗ thì giữ nguyên để báo lỗi', () => {
    expect(type('1.250.000')).toBe('1.250.000')
    expect(type('100 000')).toBe('100.000')
    expect(type('12.5.0')).toBe('12.5.0')
    expect(type('12.5.00')).toBe('12.5.00')
  })

  it('dán số tiền: đúng dạng thì định dạng lại, sai dạng thì giữ nguyên', () => {
    expect(nextBudgetText('', '100.000 ₫', true)).toBe('100.000')
    expect(nextBudgetText('', '100000đ', true)).toBe('100.000')
    expect(nextBudgetText('100.000', '12.50', true)).toBe('12.50')
  })
})
