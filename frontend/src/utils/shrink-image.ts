/** Ảnh từ mức này trở xuống gửi nguyên bản */
export const SHRINK_OVER_BYTES = 1.5 * 1024 * 1024
/** Cạnh dài nhất sau khi thu nhỏ: vẫn đủ để phóng to xem vết xước, chi tiết nhỏ */
export const MAX_PHOTO_EDGE = 2000
const JPEG_QUALITY = 0.85

async function shrinkImage(file: File): Promise<File> {
  if (file.size <= SHRINK_OVER_BYTES || typeof createImageBitmap !== 'function') return file
  try {
    // from-image: giữ đúng chiều của ảnh chụp dọc bằng điện thoại
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    try {
      const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      const context = canvas.getContext('2d')
      if (!context) return file
      // JPG không có nền trong suốt: PNG/WebP trong suốt được đặt trên nền trắng
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
      if (!blob || blob.size >= file.size) return file
      return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
    } finally {
      bitmap.close()
    }
  } catch {
    return file
  }
}

/**
 * Thu nhỏ ảnh lớn ngay trên trình duyệt trước khi gửi, để mỗi ảnh tải xong trong 5 giây trên mạng
 * 10 Mbps (R03 IV.2.2). Làm lần lượt để điện thoại không phải giữ nhiều ảnh lớn trong bộ nhớ.
 * Ảnh không thu nhỏ được thì gửi nguyên bản, server vẫn kiểm tra như cũ.
 */
export async function appendPhotos(form: FormData, field: 'images' | 'photos', files: File[]): Promise<void> {
  for (const file of files) form.append(field, await shrinkImage(file))
}
