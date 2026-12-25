import { describe, expect, it } from 'vitest'

import { emptyOrganizationForm, organizationFormSchema, toInput } from './schemas'

const values = (contactPhone: string, description = '') => ({
  ...emptyOrganizationForm,
  name: 'Mái ấm Hoa Hồng',
  address: '123 Lê Văn Sỹ',
  contactInfo: '024 3826 1234',
  verificationNote: 'Đã xem giấy phép.',
  description,
  ageGroups: ['3-6'],
  categoryIds: ['c1'],
  receivingPoint: {
    province: 'Hà Nội',
    ward: 'Phường Hoàn Kiếm',
    street: '12 Hàng Bài',
    openingHours: '8:00 – 17:00',
    contactName: 'Nguyễn Thị Lan',
    contactPhone,
    acceptsDropOff: true,
    acceptsParcel: false,
  },
})

describe('organizationFormSchema: contact phone (DEF-ST-30)', () => {
  it.each([
    '0912000777',
    '0912 000 777',
    '0912.000.777',
    '0912-000-777',
    '84912000777',
    '84 912 000 777',
    '+84912000777',
    '+84 912 000 777',
    ' (+84) 912.000.777 ',
  ])('takes %j and sends 0912000777', (phone) => {
    const parsed = organizationFormSchema.parse(values(phone))
    expect(toInput(parsed).receivingPoint.contactPhone).toBe('0912000777')
  })

  it.each(['', '091200077', '09120007777', '0212000777', '1912000777', '+85912000777', '0912 000 77a'])(
    'refuses %j',
    (phone) => {
      const result = organizationFormSchema.safeParse(values(phone))
      expect(result.error?.issues[0]?.message).toBe('Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.')
    },
  )
})

describe('organization description (DEF-IT-22)', () => {
  it('is optional, trimmed and at most 500 characters', () => {
    const parse = (text: string) => organizationFormSchema.safeParse(values('0912000777', text))
    expect(toInput(parse('').data!)).not.toHaveProperty('description')
    expect(toInput(parse('  Nuôi dưỡng 40 trẻ.  ').data!).description).toBe('Nuôi dưỡng 40 trẻ.')
    expect(parse('a'.repeat(500)).success).toBe(true)
    expect(parse('a'.repeat(501)).success).toBe(false)
  })

  it('sends an empty text to remove a saved description', () => {
    expect(toInput(organizationFormSchema.parse(values('0912000777')), 'Mô tả cũ').description).toBe('')
  })
})
