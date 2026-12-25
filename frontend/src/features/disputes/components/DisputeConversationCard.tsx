import { Alert, Button, Card, Typography } from 'antd'
import { useState } from 'react'

import { QueryErrorAlert } from '../../../components/common'
import { ConversationMessages } from '../../violation-reports/components/ConversationMessages'
import { useDisputeConversation } from '../hooks'
import type { DisputeDetail } from '../types'

/**
 * The chat of the disputed order, read-only evidence for the Admin (UC19). It loads only when the
 * Admin asks for it, because the server writes every reading to the audit log.
 */
export function DisputeConversationCard({ dispute }: { dispute: DisputeDetail }) {
  const [open, setOpen] = useState(false)
  const query = useDisputeConversation(dispute.id, open)
  const conversation = query.data
  const roleOf = (senderId: string) =>
    senderId === dispute.owner?.id ? 'Chủ đồ' : senderId === dispute.renter?.id ? 'Người thuê' : undefined

  return (
    <Card title="Tin nhắn của đơn thuê" size="small">
      <Typography.Paragraph type="secondary" className="!mb-3 text-xs">
        Chỉ xem để làm bằng chứng; thông tin liên hệ đã được che như khi gửi. Lượt xem được ghi vào nhật ký hệ thống.
      </Typography.Paragraph>
      {query.error ? (
        <QueryErrorAlert error={query.error} onRetry={() => void query.refetch()} />
      ) : conversation ? (
        <ConversationMessages conversation={conversation} tagOf={roleOf} />
      ) : conversation === null ? (
        <Alert type="info" showIcon title="Hai bên chưa nhắn tin về đơn thuê này." />
      ) : (
        <Button loading={query.isFetching} onClick={() => setOpen(true)}>
          Xem tin nhắn
        </Button>
      )}
    </Card>
  )
}
