import { Alert, Card, Image, Tag, Typography } from 'antd'

import { formatDateTime } from '../../../utils/format'
import type { ReportConversation } from '../types'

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
      {conversation.messages.length === 0 ? (
        <Typography.Text type="secondary">Cuộc trò chuyện chưa có tin nhắn.</Typography.Text>
      ) : (
        <ol aria-label="Tin nhắn trong cuộc trò chuyện" className="flex max-h-[480px] flex-col gap-2 overflow-y-auto">
          {conversation.hasEarlier && (
            <li className="text-center text-xs text-tf-ink-muted">Các tin nhắn cũ hơn không được hiển thị.</li>
          )}
          {conversation.messages.map((message) => (
            <li
              key={message.id}
              aria-current={message.isReported ? 'true' : undefined}
              className={`rounded-md border p-2 ${
                message.isReported ? 'border-red-400 bg-red-50 dark:bg-red-950/30' : 'border-border bg-surface'
              }`}
            >
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium">{message.senderName ?? 'Tài khoản đã xóa'}</span>
                {message.senderId === reportedUserId && <Tag>Người bị báo cáo</Tag>}
                <time dateTime={message.createdAt} className="text-tf-ink-muted">
                  {formatDateTime(message.createdAt)}
                </time>
                {message.isReported && <Tag color="red">Tin nhắn bị báo cáo</Tag>}
              </div>
              {message.images.length > 0 && (
                <Image.PreviewGroup>
                  <div className="mb-1 flex flex-wrap gap-1">
                    {message.images.map((image, index) =>
                      image.url ? (
                        <Image
                          key={image.url}
                          src={image.url}
                          width={80}
                          height={80}
                          className="object-cover"
                          alt={`Ảnh ${index + 1} trong tin nhắn`}
                        />
                      ) : (
                        <Tag key={index}>Ảnh {index + 1}: chưa cấu hình lưu trữ ảnh</Tag>
                      ),
                    )}
                  </div>
                </Image.PreviewGroup>
              )}
              {message.text && <p className="m-0 whitespace-pre-wrap break-words">{message.text}</p>}
              {message.masked && (
                <Typography.Text type="secondary" className="text-xs">
                  Thông tin liên hệ trong tin nhắn đã được che.
                </Typography.Text>
              )}
            </li>
          ))}
          {conversation.hasLater && (
            <li className="text-center text-xs text-tf-ink-muted">Các tin nhắn mới hơn không được hiển thị.</li>
          )}
        </ol>
      )}
      {conversation.messages.length > 0 && !conversation.messages.some((m) => m.isReported) && (
        <Alert className="mt-3" type="info" showIcon title="Đây là các tin nhắn quanh thời điểm gửi báo cáo." />
      )}
    </Card>
  )
}
