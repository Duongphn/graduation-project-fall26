import { formatDateTime } from '../../rentals/rental-display'
import type { PurchaseOrder } from '../purchase-api'
import { historyActor, PURCHASE_STATUS_LABELS } from '../purchase-display'

/** Lịch sử trạng thái của đơn: trạng thái, thời điểm và người làm (UC16, GB-19) */
export function PurchaseHistory({ order }: { order: PurchaseOrder }) {
  return (
    <ol aria-label="Lịch sử trạng thái" className="flex flex-col gap-3">
      {(order.history ?? []).map((entry) => (
        <li key={`${entry.status}-${entry.at}`} className="text-sm">
          <p className="flex items-start justify-between gap-3">
            <span className="font-semibold text-tf-ink">{PURCHASE_STATUS_LABELS[entry.status]}</span>
            <span className="text-right text-tf-ink-muted tabular-nums">{formatDateTime(entry.at)}</span>
          </p>
          <p className="text-xs text-tf-ink-muted">{historyActor(entry, order)}</p>
        </li>
      ))}
    </ol>
  )
}
