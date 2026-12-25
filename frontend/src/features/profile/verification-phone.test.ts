import { describe, expect, it } from 'vitest'
import { verificationSchema } from './profile-schema'

const phone = verificationSchema.shape.phone

describe('số điện thoại ở form xác minh danh tính', () => {
  it.each(['0912345678', ' 0912345678 ', '0912 345 678', '0912.345.678', '0912-345-678', '84912345678', '+84912345678', '+84 912 345 678'])(
    'nhận "%s" và gửi đi dạng 0912345678',
    (typed) => {
      expect(phone.parse(typed)).toBe('0912345678')
    },
  )

  it.each(['', 'abc', '0212345678', '091234567', '09123456789', '+1 912 345 678'])('từ chối "%s"', (typed) => {
    expect(phone.safeParse(typed).success).toBe(false)
  })
})
