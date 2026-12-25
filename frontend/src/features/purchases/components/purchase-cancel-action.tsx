import { Ban } from 'lucide-react'
import { useState } from 'react'

import { ReasonModal } from '../../../components/common'
import { useApiMutation } from '../../../hooks/useApiMutation'
import { formatVnd } from '../../toy-listings/format-vnd'
import { walletKeys } from '../../wallet/wallet-queries'
import { purchaseApi, type PurchaseOrder, type PurchaseRole } from '../purchase-api'
import { PURCHASE_CANCEL_REASON_PRESETS } from '../purchase-display'
import { purchaseKeys } from '../purchase-queries'

interface PurchaseCancelActionProps {
  order: PurchaseOrder
  role: PurchaseRole
}

/**
 * Huỷ đơn mua chưa gửi hàng (PAID), cho cả người mua lẫn người bán: một nút phụ kèm một dòng nói trước
 * hệ quả về tiền. Người mua luôn được hoàn 100%. Người mua huỷ thì tin được mở bán lại; người bán huỷ
 * thì tin vẫn ẩn cho tới khi người bán hiện lại.
 */
export function PurchaseCancelAction({ order, role }: PurchaseCancelActionProps) {
  const [open, setOpen] = useState(false)
  const cancel = useApiMutation({
    mutationFn: (reason: string) => purchaseApi.cancel(order.id, reason),
    successMessage: (updated) =>
      `Đã huỷ đơn. Hoàn ${formatVnd(updated.pricing.totalPayable)} về ví người mua.`,
    invalidate: [purchaseKeys.all, walletKeys.me],
    invalidateOnConflict: true,
    onSuccess: () => setOpen(false),
  })
  const refund = formatVnd(order.pricing.totalPayable)
  const isBuyer = role === 'buyer'

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 items-center gap-2 self-start rounded-full border border-tf-surface bg-white px-4 text-sm font-semibold text-red-700 dark:text-red-300 hover:border-red-300"
      >
        <Ban className="size-4" aria-hidden /> Huỷ đơn
      </button>
      <p className="text-xs text-tf-ink-muted">
        Hàng chưa được gửi nên đơn còn huỷ được. Người mua được hoàn đủ {refund}.
      </p>

      <ReasonModal
        open={open}
        title={`Huỷ đơn mua ${order.code}?`}
        okText="Huỷ đơn"
        cancelText="Giữ đơn"
        label={isBuyer ? 'Lý do huỷ (người bán sẽ thấy)' : 'Lý do huỷ (người mua sẽ thấy)'}
        presets={PURCHASE_CANCEL_REASON_PRESETS[role]}
        loading={cancel.isPending}
        onCancel={() => setOpen(false)}
        onSubmit={(reason) => cancel.mutate(reason)}
      >
        <div className="flex flex-col gap-2 text-sm text-tf-ink">
          <p>
            Hoàn {refund} về ví người mua, không mất phí.
          </p>
          <p className="text-tf-ink-muted">
            {isBuyer
              ? 'Tin được mở bán lại cho người khác.'
              : 'Tin của bạn sẽ ở trạng thái ẩn. Bạn có thể hiện lại sau ở mục Đồ chơi của tôi, tin có thể cần được duyệt lại.'}{' '}
            Không hoàn tác được sau khi huỷ.
          </p>
        </div>
      </ReasonModal>
    </div>
  )
}
