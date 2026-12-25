import { Archive, Camera } from 'lucide-react'

import { formatVnd } from '../../toy-listings/format-vnd'
import type { ToyBoxRelistDraft } from '../toy-box-api'

/**
 * Đầu form đăng tin / quyên góp khi mở từ Toy box: cho biết form đã điền sẵn từ tin cũ, giá cũ để
 * tham khảo và nhắc chụp ảnh mới (ảnh tin cũ không dùng lại được).
 */
export function RelistDraftNotice({ draft }: { draft: ToyBoxRelistDraft }) {
  return (
    <section
      aria-label="Đăng lại từ Tủ đồ chơi"
      className="rounded-xl border border-tf-primary/30 bg-tf-primary/5 p-4 text-sm text-tf-ink dark:text-slate-200"
    >
      <p className="flex items-center gap-2 font-bold">
        <Archive className="size-4 text-tf-primary" aria-hidden />
        Đăng lại “{draft.title}” từ Tủ đồ chơi
      </p>
      <p className="mt-1 leading-6 text-tf-ink-muted dark:text-slate-300">
        Thông tin đã được điền sẵn từ tin cũ, bạn có thể sửa lại cho đúng hiện trạng.
        {draft.referencePrice > 0 && <> Giá bạn đã mua: {formatVnd(draft.referencePrice)} (chỉ để tham khảo).</>}
        {!draft.categoryId && <> Danh mục cũ không còn hoạt động, vui lòng chọn danh mục khác.</>}
      </p>
      <p className="mt-2 flex items-center gap-2 font-medium text-tf-tertiary">
        <Camera className="size-4" aria-hidden />
        Vui lòng chụp và tải ảnh mới của món đồ. Ảnh tin cũ dưới đây chỉ để tham khảo.
      </p>
      {draft.referenceImageUrls.length > 0 && (
        <ul className="mt-2 flex gap-2 overflow-x-auto" aria-label="Ảnh tin cũ để tham khảo">
          {draft.referenceImageUrls.map((url) => (
            <li key={url} className="shrink-0">
              <img src={url} alt="Ảnh tin cũ" className="size-16 rounded-lg object-cover opacity-80" loading="lazy" />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
