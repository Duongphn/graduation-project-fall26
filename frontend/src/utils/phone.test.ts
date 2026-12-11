import { describe, expect, it } from 'vitest'

import { DOMESTIC_MOBILE_PATTERN, normalizeVietnamPhone, toDomesticPhone } from './phone'

// Mirrors server/tests/foundation/utils.test.ts (normalizeVietnamPhone): both sides must agree.
describe('normalizeVietnamPhone', () => {
  it.each([
    ['0912345678', '+84912345678'],
    ['0912 345 678', '+84912345678'],
    ['84912345678', '+84912345678'],
    ['+84912345678', '+84912345678'],
    ['+84 912 345 678', '+84912345678'],
    ['(+84) 912.345-678', '+84912345678'],
    ['0312345678', '+84312345678'],
  ])('%j -> %s', (value, expected) => {
    expect(normalizeVietnamPhone(value)).toBe(expected)
  })

  it.each(['01234567890', '0012345678', '+840912345678', '091234567', '+85912345678', '0912a45678', ''])(
    'refuses %j',
    (value) => {
      expect(normalizeVietnamPhone(value)).toBeUndefined()
    },
  )
})

// NEW-02: the address book must only keep numbers that Buy now accepts.
describe('DOMESTIC_MOBILE_PATTERN', () => {
  it.each(['0912345678', '0312345678', '0587654321', '0701234567', '0891234567'])('accepts %j', (value) => {
    expect(DOMESTIC_MOBILE_PATTERN.test(value)).toBe(true)
    expect(normalizeVietnamPhone(value)).toBeDefined()
  })

  it.each(['0212345678', '0123456789', '0412345678', '+84912345678', '091234567', ''])('refuses %j', (value) => {
    expect(DOMESTIC_MOBILE_PATTERN.test(value)).toBe(false)
  })
})

describe('toDomesticPhone', () => {
  it('gives the 0... form the server stores and leaves other text as typed', () => {
    expect(toDomesticPhone('+84 912 345 678')).toBe('0912345678')
    expect(toDomesticPhone('84912345678')).toBe('0912345678')
    expect(toDomesticPhone('abc')).toBe('abc')
  })
})
