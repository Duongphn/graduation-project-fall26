import { Image, Tag, Typography } from 'antd'

import { formatDateTime } from '../../../utils/format'
import type { ConversationEvidence } from '../types'

interface ConversationMessagesProps {
  conversation: ConversationEvidence
  /** Short label next to a sender, so the Admin can tell the two parties apart. */
  tagOf?: (senderId: string) => string | undefined
}

/** Messages of a chat room read by the Admin as evidence: as stored, oldest first, read-only. */
export function ConversationMessages({ conversation, tagOf }: ConversationMessagesProps) {
  if (conversation.messages.length === 0) {
    return <Typography.Text type="secondary">Cuộc trò chuyện chưa có tin nhắn.</Typography.Text>
  }
  return (
    <ol aria-label="Tin nhắn trong cuộc trò chuyện" className="flex max-h-[480px] flex-col gap-2 overflow-y-auto">
      {conversation.hasEarlier && (
        <li className="text-center text-xs text-tf-ink-muted">Các tin nhắn cũ hơn không được hiển thị.</li>
      )}
      {conversation.messages.map((message) => {
        const tag = tagOf?.(message.senderId)
        return (
          <li
            key={message.id}
            aria-current={message.isReported ? 'true' : undefined}
            className={`rounded-md border p-2 ${
              message.isReported ? 'border-red-400 bg-red-50 dark:bg-red-950/30' : 'border-border bg-surface'
            }`}
          >
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium">{message.senderName ?? 'Tài khoản đã xóa'}</span>
              {tag && <Tag>{tag}</Tag>}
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
        )
      })}
      {conversation.hasLater && (
        <li className="text-center text-xs text-tf-ink-muted">Các tin nhắn mới hơn không được hiển thị.</li>
      )}
    </ol>
  )
}
