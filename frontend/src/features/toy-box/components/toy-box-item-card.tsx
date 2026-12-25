import { Baby, Gift, HandHeart, Repeat, ShoppingBag, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'

import { toyListingEditPath } from '../../../routes/paths'
import { formatVnd } from '../../toy-listings/format-vnd'
import { AGE_OPTIONS } from '../../toy-listings/toy-listing-schema'
import { relistDonationPath, relistListingPath } from '../relist-prefill'
import type { ToyBoxItem } from '../toy-box-api'

const RELISTED_AS_LABEL: Record<NonNullable<ToyBoxItem['relistedAs']>, string> = {
  rent: 'cho thuê',
  sell: 'bán lại',
  donate: 'quyên góp',
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('vi-VN')

const ageLabel = ({ minAge, maxAge }: ToyBoxItem['ageRange']) =>
  AGE_OPTIONS.find((option) => option.minAge === minAge && option.maxAge === maxAge)?.label ??
  `${minAge} - ${maxAge} tuổi`

interface ToyBoxItemCardProps {
  item: ToyBoxItem
  removing: boolean
  onRemove: (item: ToyBoxItem) => void
}

/** Một món trong Toy box: nguồn (mua / được tặng), độ tuổi, cờ chật tuổi và các nút đăng lại */
export function ToyBoxItemCard({ item, removing, onRemove }: ToyBoxItemCardProps) {
  const cover = item.imageUrls[0]
  const relisted = item.status === 'relisted'

  return (
    <article
      aria-label={item.title}
      className="flex flex-col overflow-hidden rounded-xl border border-tf-surface bg-white dark:border-night-700 dark:bg-night-900"
    >
      <div className="relative aspect-[4/3] bg-tf-surface/40">
        {cover ? (
          <img src={cover} alt="" className="size-full object-cover" loading="lazy" />
        ) : (
          <div className="flex size-full items-center justify-center text-tf-ink-muted">
            <Gift className="size-10" aria-hidden />
          </div>
        )}
        {item.outgrown && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-tf-tertiary px-2.5 py-1 text-xs font-bold text-white">
            <Baby className="size-3.5" aria-hidden /> Bé đã lớn
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="line-clamp-2 text-base font-bold text-tf-ink dark:text-slate-100">{item.title}</h3>
        <p className="text-xs text-tf-ink-muted dark:text-slate-400">
          {item.source === 'purchase' ? `Đã mua ${formatVnd(item.price)}` : 'Được tặng'} · {formatDate(item.acquiredAt)}
        </p>
        <p className="text-xs text-tf-ink-muted dark:text-slate-400">
          {ageLabel(item.ageRange)}
          {item.categoryName ? ` · ${item.categoryName}` : ''}
        </p>

        {relisted ? (
          <p className="mt-auto rounded-lg bg-tf-surface/50 px-3 py-2 text-sm text-tf-ink dark:bg-night-800 dark:text-slate-200">
            Đã đăng lại để {item.relistedAs ? RELISTED_AS_LABEL[item.relistedAs] : 'chia sẻ'}.{' '}
            {item.relistedToyId && (
              <Link to={toyListingEditPath(item.relistedToyId)} className="font-semibold text-tf-primary">
                Xem tin
              </Link>
            )}
          </p>
        ) : (
          <div className="mt-auto flex flex-col gap-2 pt-2">
            {item.outgrown && (
              <p className="text-xs font-medium text-tf-tertiary">
                Bé nhà bạn đã lớn hơn độ tuổi của món này. Đăng lại để món đồ tiếp tục vui cùng bé khác nhé!
              </p>
            )}
            {/* Nút không ngắt chữ; thẻ quá hẹp thì cả nút xuống dòng */}
            <div className="flex flex-wrap gap-1.5">
              <Link
                to={relistListingPath(item.id, 'rent')}
                aria-label={`Cho thuê "${item.title}"`}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-full whitespace-nowrap bg-tf-primary px-1.5 text-xs font-bold text-white"
              >
                <Repeat className="size-3.5 shrink-0" aria-hidden /> Cho thuê
              </Link>
              <Link
                to={relistListingPath(item.id, 'sell')}
                aria-label={`Bán lại "${item.title}"`}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-full whitespace-nowrap border border-tf-primary px-1.5 text-xs font-bold text-tf-primary"
              >
                <ShoppingBag className="size-3.5 shrink-0" aria-hidden /> Bán lại
              </Link>
              <Link
                to={relistDonationPath(item.id)}
                aria-label={`Quyên góp "${item.title}"`}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-full whitespace-nowrap border border-tf-secondary px-1.5 text-xs font-bold text-tf-secondary"
              >
                <HandHeart className="size-3.5 shrink-0" aria-hidden /> Quyên góp
              </Link>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={removing}
          onClick={() => onRemove(item)}
          aria-label={`Bỏ "${item.title}" khỏi Tủ đồ chơi`}
          className="inline-flex items-center justify-center gap-1 self-center text-xs text-tf-ink-muted hover:text-red-600 disabled:opacity-50"
        >
          <Trash2 className="size-3.5" aria-hidden /> Không còn giữ món này
        </button>
      </div>
    </article>
  )
}
