import { describe, expect, it } from 'vitest'

import { normalizeVietnamPhone, toDomesticPhone } from './phone'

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

describe('toDomesticPhone', () => {
  it('gives the 0... form the server stores and leaves other text as typed', () => {
    expect(toDomesticPhone('+84 912 345 678')).toBe('0912345678')
    expect(toDomesticPhone('84912345678')).toBe('0912345678')
    expect(toDomesticPhone('abc')).toBe('abc')
  })
})
