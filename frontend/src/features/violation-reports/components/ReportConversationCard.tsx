import { Alert, Card, Typography } from 'antd'

import type { ReportConversation } from '../types'
import { ConversationMessages } from './ConversationMessages'

export const REPORT_CONVERSATION_ANCHOR = 'report-conversation'

interface ReportConversationCardProps {
  conversation: ReportConversation
  /** The reported user: their messages are marked so the Admin can tell the two parties apart. */
  reportedUserId: string | null
}

/**
 * The chat room of a report, read-only evidence for the Admin (UC29, R03 I.4.4 [12]). Messages are
 * shown as stored, so contact details stay hidden (GB-11); the reported message is highlighted.
 * Opening this page is recorded in the audit log by the server.
 */
export function ReportConversationCard({ conversation, reportedUserId }: ReportConversationCardProps) {
  const names = conversation.participants.map((person) => person.fullName ?? 'Tài khoản đã xóa').join(' và ')

  return (
    <Card id={REPORT_CONVERSATION_ANCHOR} title={`Cuộc trò chuyện (${conversation.messages.length} tin nhắn)`}>
      <Typography.Paragraph type="secondary" className="!mb-3 text-xs">
        Giữa {names}. Chỉ xem để làm bằng chứng; thông tin liên hệ đã được che như khi gửi. Lượt xem
        được ghi vào nhật ký hệ thống.
      </Typography.Paragraph>
      <ConversationMessages
        conversation={conversation}
        tagOf={(senderId) => (senderId === reportedUserId ? 'Người bị báo cáo' : undefined)}
      />
      {conversation.messages.length > 0 && !conversation.messages.some((m) => m.isReported) && (
        <Alert className="mt-3" type="info" showIcon title="Đây là các tin nhắn quanh thời điểm gửi báo cáo." />
      )}
    </Card>
  )
}
