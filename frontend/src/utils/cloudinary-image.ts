/**
 * Ảnh giao từ Cloudinary (DEF-ST-122): ảnh đồ chơi lưu bản gốc (PNG tới 1,4 MB), nên mọi chỗ hiển thị xin
 * Cloudinary bản đã thu nhỏ, tự chọn định dạng (WebP/AVIF) và chất lượng: f_auto,q_auto,c_limit,w_<rộng>.
 * URL không phải ảnh công khai của Cloudinary (ảnh mẫu, blob: khi xem trước lúc tải lên, ảnh riêng tư có chữ ký,
 * ảnh đã có biến đổi sẵn) được giữ nguyên.
 */

/** https://res.cloudinary.com/<cloud>/image/upload/<phần còn lại> */
const PUBLIC_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/

/** Đoạn đầu đã là biến đổi (w_400, c_fill,h_300, f_auto…) hoặc chữ ký s--…-- thì không chèn thêm */
const TRANSFORM_SEGMENT = /^([a-z]{1,3}_[^/]+)(,[a-z]{1,3}_[^/]+)*$/
const SIGNATURE_SEGMENT = /^s--[^/]+--$/

/** Bậc chiều rộng: ít biến thể khác nhau để Cloudinary và trình duyệt cache được */
const WIDTH_STEPS = [80, 160, 240, 320, 480, 640, 800, 1000, 1200, 1600] as const

const snapWidth = (width: number) => WIDTH_STEPS.find((step) => step >= width) ?? WIDTH_STEPS[WIDTH_STEPS.length - 1]

/** URL có thể chèn biến đổi không (ảnh công khai, chưa biến đổi, chưa ký) */
export function isTransformableCloudinaryUrl(url: string | undefined): url is string {
  if (!url) return false
  const match = PUBLIC_UPLOAD.exec(url)
  if (!match) return false
  const firstSegment = match[2].split('/')[0]
  return !TRANSFORM_SEGMENT.test(firstSegment) && !SIGNATURE_SEGMENT.test(firstSegment)
}

/** URL ảnh rộng tối đa `width` px (không phóng to ảnh nhỏ), định dạng và chất lượng tự động */
export function cloudinaryImageUrl(url: string, width: number): string {
  if (!isTransformableCloudinaryUrl(url)) return url
  const match = PUBLIC_UPLOAD.exec(url)!
  return `${match[1]}f_auto,q_auto,c_limit,w_${snapWidth(Math.max(1, Math.round(width)))}/${match[2]}`
}

export interface ResponsiveImageProps {
  src: string
  srcSet?: string
  sizes?: string
}

/**
 * Thuộc tính src/srcSet/sizes cho <img>: `width` là chiều rộng hiển thị lớn nhất (px CSS), `sizes` mô tả chiều rộng
 * theo màn hình. srcSet có bản 1x và 2x để màn hình nét vẫn rõ. URL không phải Cloudinary chỉ có src.
 */
export function responsiveImage(url: string, width: number, sizes?: string): ResponsiveImageProps {
  if (!isTransformableCloudinaryUrl(url)) return { src: url }
  const one = snapWidth(width)
  const two = snapWidth(width * 2)
  const widths = one === two ? [one] : [one, two]
  return {
    src: cloudinaryImageUrl(url, one),
    srcSet: widths.map((w) => `${cloudinaryImageUrl(url, w)} ${w}w`).join(', '),
    sizes: sizes ?? `${one}px`,
  }
}
