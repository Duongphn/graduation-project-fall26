import { App, Button, Card, Input, Tag, Typography } from 'antd'

import { formatDateTime, formatMoney } from '../../../utils/format'
import { usePayoutHold } from '../hooks'
import type { ReportDetail, ReportPurchaseOrder } from '../types'

const NOTE_MIN = 5
const NOTE_MAX = 300

const statusLabels: Record<ReportPurchaseOrder['status'], string> = {
  SHIPPING: 'Đang giao',
  DELIVERED: 'Đã giao',
}

type ModalApi = ReturnType<typeof App.useApp>['modal']

// Plain function (not a component): the TextArea enables OK through the dialog handle
// that modal.confirm returns, and the note lives in a local variable.
function openPayoutDialog(
  modal: ModalApi,
  order: ReportPurchaseOrder,
  hold: boolean,
  submit: (note: string) => Promise<void>,
) {
  let note = ''
  const dialog = modal.confirm({
    title: hold ? `Tạm giữ tiền đơn ${order.code}?` : `Bỏ giữ tiền đơn ${order.code}?`,
    content: (
      <div className="flex flex-col gap-2">
        <Typography.Paragraph className="!mb-0">
          {hold
            ? 'ToyFlow sẽ không tự trả tiền cho người bán khi hết hạn xác nhận, cho đến khi Admin bỏ giữ. Người mua vẫn có thể xác nhận đã nhận hàng.'
            : 'Đơn tiếp tục như bình thường. Nếu đã quá hạn xác nhận, đơn sẽ tự hoàn tất và trả tiền người bán trong lần chạy tiếp theo.'}
        </Typography.Paragraph>
        <Input.TextArea
          aria-label="Lý do gửi người mua và người bán"
          placeholder="Lý do gửi người mua và người bán (5 đến 300 ký tự)"
          maxLength={NOTE_MAX}
          rows={3}
          onChange={(event) => {
            note = event.target.value
            dialog.update({ okButtonProps: { disabled: note.trim().length < NOTE_MIN } })
          }}
        />
      </div>
    ),
    okText: hold ? 'Tạm giữ tiền' : 'Bỏ giữ',
    okButtonProps: { disabled: true },
    cancelText: 'Hủy',
    onOk: () => submit(note.trim()).catch(() => undefined),
  })
}

interface PayoutHoldCardProps {
  report: ReportDetail
}

// Evaluation III.C, UC29: the buyer reported the seller. While the report is pending the Admin
// holds the payout of a sent purchase between them, so JOB-08 does not pay the seller after
// 7 days; the Admin releases it once the case is clear (also after the report is closed).
export function PayoutHoldCard({ report }: PayoutHoldCardProps) {
  const { modal } = App.useApp()
  const mutation = usePayoutHold()

  const ask = (order: ReportPurchaseOrder, hold: boolean) =>
    openPayoutDialog(modal, order, hold, (note) =>
      mutation.mutateAsync({ id: report.id, input: { orderId: order.id, hold, note } }).then(() => undefined),
    )

  return (
    <Card title="Tiền đơn mua với người bị báo cáo">
      <div className="flex flex-col gap-3">
        {report.purchaseOrders.map((order) => (
          <div key={order.id} className="flex flex-col gap-1 rounded-md border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <Typography.Text strong>{order.code}</Typography.Text>
              <Tag className="m-0">{statusLabels[order.status]}</Tag>
            </div>
            <Typography.Text>{formatMoney(order.totalPayable)} đang giữ trong ký quỹ</Typography.Text>
            {order.payoutHold ? (
              <>
                <Tag color="orange" className="m-0 self-start">
                  Đang tạm giữ từ {formatDateTime(order.payoutHold.heldAt)}
                </Tag>
                <Typography.Text type="secondary" className="text-xs">
                  Lý do: {order.payoutHold.note}
                </Typography.Text>
                <Button size="small" className="self-start" onClick={() => ask(order, false)}>
                  Bỏ giữ
                </Button>
              </>
            ) : (
              <>
                {order.autoCompleteAt && (
                  <Typography.Text type="secondary" className="text-xs">
                    Tự trả tiền cho người bán lúc {formatDateTime(order.autoCompleteAt)}
                  </Typography.Text>
                )}
                {report.status === 'pending' && (
                  <Button size="small" danger className="self-start" onClick={() => ask(order, true)}>
                    Tạm giữ tiền
                  </Button>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}
