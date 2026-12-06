import { describe, expect, it } from 'vitest'
import { cloudinaryImageUrl, isTransformableCloudinaryUrl, responsiveImage } from './cloudinary-image'

const PNG = 'https://res.cloudinary.com/mhxted5w/image/upload/v1795685603/toyflow/toys/stp2ibej9aifxmkwvnxu.png'

describe('cloudinaryImageUrl (DEF-ST-122)', () => {
  it('chèn f_auto,q_auto,c_limit,w_<rộng> ngay sau /image/upload/', () => {
    expect(cloudinaryImageUrl(PNG, 320)).toBe(
      'https://res.cloudinary.com/mhxted5w/image/upload/f_auto,q_auto,c_limit,w_320/v1795685603/toyflow/toys/stp2ibej9aifxmkwvnxu.png',
    )
  })

  it('làm tròn lên bậc chiều rộng gần nhất, tối đa 1600', () => {
    expect(cloudinaryImageUrl(PNG, 300)).toContain('c_limit,w_320/')
    expect(cloudinaryImageUrl(PNG, 321)).toContain('c_limit,w_480/')
    expect(cloudinaryImageUrl(PNG, 5000)).toContain('c_limit,w_1600/')
    expect(cloudinaryImageUrl(PNG, 0)).toContain('c_limit,w_80/')
  })

  it('ảnh không có số phiên bản, có query string vẫn chèn đúng chỗ', () => {
    expect(cloudinaryImageUrl('https://res.cloudinary.com/demo/image/upload/sample.jpg?st=p0', 160)).toBe(
      'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_160/sample.jpg?st=p0',
    )
  })

  it.each([
    ['ảnh ngoài Cloudinary', 'https://picsum.photos/seed/a/600/600'],
    ['ảnh tĩnh của web', '/assets/banner-rent.webp'],
    ['blob: lúc xem trước khi tải lên', 'blob:http://localhost:5173/1f0e'],
    ['data: URL', 'data:image/png;base64,AAAA'],
    ['ảnh riêng tư (authenticated)', 'https://res.cloudinary.com/c/image/authenticated/s--abc--/v1/toyflow/identity/x.png'],
    ['ảnh private', 'https://res.cloudinary.com/c/image/private/v1/x.png'],
    ['URL có chữ ký', 'https://res.cloudinary.com/c/image/upload/s--Ab12_x--/v1/x.png'],
    ['đã có biến đổi', 'https://res.cloudinary.com/c/image/upload/w_200,c_fill/v1/x.png'],
    ['đã có f_auto', 'https://res.cloudinary.com/c/image/upload/f_auto/v1/x.png'],
    ['video', 'https://res.cloudinary.com/c/video/upload/v1/x.mp4'],
    ['http (không phải https)', 'http://res.cloudinary.com/c/image/upload/v1/x.png'],
    ['tên miền giả', 'https://res.cloudinary.com.evil.test/c/image/upload/v1/x.png'],
  ])('giữ nguyên: %s', (_label, url) => {
    expect(isTransformableCloudinaryUrl(url)).toBe(false)
    expect(cloudinaryImageUrl(url, 320)).toBe(url)
  })

  it('undefined / rỗng không phải ảnh biến đổi được', () => {
    expect(isTransformableCloudinaryUrl(undefined)).toBe(false)
    expect(isTransformableCloudinaryUrl('')).toBe(false)
  })
})

describe('responsiveImage', () => {
  it('Cloudinary: src 1x, srcSet 1x + 2x và sizes', () => {
    const props = responsiveImage(PNG, 320, '(min-width: 1024px) 240px, 50vw')
    expect(props.src).toContain('c_limit,w_320/')
    expect(props.srcSet).toBe(
      `${cloudinaryImageUrl(PNG, 320)} 320w, ${cloudinaryImageUrl(PNG, 640)} 640w`,
    )
    expect(props.sizes).toBe('(min-width: 1024px) 240px, 50vw')
  })

  it('không truyền sizes thì sizes bằng chiều rộng hiển thị', () => {
    expect(responsiveImage(PNG, 80).sizes).toBe('80px')
  })

  it('ở bậc lớn nhất chỉ còn một biến thể', () => {
    expect(responsiveImage(PNG, 1600).srcSet).toBe(`${cloudinaryImageUrl(PNG, 1600)} 1600w`)
  })

  it('ảnh ngoài Cloudinary chỉ có src, không srcSet', () => {
    expect(responsiveImage('https://picsum.photos/seed/a/600/600', 320, '50vw')).toEqual({
      src: 'https://picsum.photos/seed/a/600/600',
    })
  })
})
