import { CloseOutlined } from '@ant-design/icons'
import { App, Button, Typography } from 'antd'
import { useState } from 'react'

import { ReasonModal } from '../../../components/common'
import { rejectReasonPresets } from '../constants'
import { useRejectToys } from '../hooks'
import type { ToyModerationListItem } from '../types'

interface BulkRejectBarProps {
  // The selected posts as the Admin saw them: their updatedAt goes with the decision.
  toys: readonly ToyModerationListItem[]
  onClear: () => void
}

// Bulk action bar of the queue (R03 III.7.1.1 (5)): Reject only, with one shared reason. There is
// no bulk approve, because each post needs its own safety checklist (GB-48).
export function BulkRejectBar({ toys, onClear }: BulkRejectBarProps) {
  const { message, modal } = App.useApp()
  const [open, setOpen] = useState(false)
  const reject = useRejectToys({
    onSuccess: ({ rejected, failed }) => {
      setOpen(false)
      onClear()
      if (rejected.length > 0) message.success(`Đã từ chối ${rejected.length} tin đăng.`)
      if (failed.length === 0) return
      const titles = new Map(toys.map((toy) => [toy.id, toy.title]))
      modal.warning({
        title: `${failed.length} tin chưa được từ chối`,
        content: (
          <ul className="list-disc pl-4">
            {failed.map((item) => (
              <li key={item.id}>
                <strong>{titles.get(item.id) ?? item.id}</strong>: {item.message}
              </li>
            ))}
          </ul>
        ),
        okText: 'Đã hiểu',
      })
    },
  })

  if (toys.length === 0) return null

  return (
    <div
      role="region"
      aria-label="Thao tác với các tin đã chọn"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-solid border-gray-200 bg-white px-4 py-3"
    >
      <Typography.Text strong aria-live="polite">
        Đã chọn {toys.length} tin
      </Typography.Text>
      <Button danger icon={<CloseOutlined />} onClick={() => setOpen(true)}>
        Từ chối các tin đã chọn
      </Button>
      <Button type="text" onClick={onClear}>
        Bỏ chọn
      </Button>
      <ReasonModal
        open={open}
        title={`Từ chối ${toys.length} tin đăng`}
        okText="Từ chối"
        label="Lý do chung (gửi cho từng người đăng)"
        presets={rejectReasonPresets}
        loading={reject.isPending}
        onCancel={() => setOpen(false)}
        onSubmit={(reason) =>
          reject.mutate({
            items: toys.map((toy) => ({ id: toy.id, expectedUpdatedAt: toy.updatedAt })),
            reason,
          })
        }
      />
    </div>
  )
}
