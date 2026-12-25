import { describe, expect, it } from 'vitest'

import { distinctProvinces, provinceKey } from './province'

// DEF-ST-81: the receiving point's province is free text in the Admin form.
describe('provinceKey', () => {
  it.each([
    ['Tỉnh Lào Cai', 'lao cai'],
    ['  LÀO   CAI ', 'lao cai'],
    ['Thành phố Hà Nội', 'ha noi'],
    ['TP. Hồ Chí Minh', 'ho chi minh'],
    ['TP Hồ Chí Minh', 'ho chi minh'],
    ['tp.huế', 'hue'],
    ['Tây Ninh', 'tay ninh'],
    ['Tỉnh', 'tinh'],
  ])('%j -> %j', (province, key) => {
    expect(provinceKey(province)).toBe(key)
  })

  it('offers each province once', () => {
    expect(distinctProvinces(['Tỉnh Lào Cai', 'Hà Nội', 'Lào Cai', 'Thành phố Hà Nội'])).toEqual([
      'Hà Nội',
      'Tỉnh Lào Cai',
    ])
  })
})
