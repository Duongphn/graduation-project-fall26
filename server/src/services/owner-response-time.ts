interface TimedMessage {
  conversationId: { toString(): string };
  senderId: { toString(): string };
  createdAt: Date;
}

/**
 * Thời gian phản hồi trung bình của chủ đồ, tính bằng phút (R03 III.2.2.1 (4)): từ tin nhắn đầu tiên
 * chưa được trả lời của bên kia tới tin trả lời kế tiếp của chủ đồ, trong cùng một cuộc trò chuyện.
 * Tin chưa có trả lời thì không tính. Null khi chưa có lần trả lời nào.
 * `messages` xếp theo cuộc trò chuyện rồi theo thời gian.
 */
export function averageResponseMinutes(
  messages: readonly TimedMessage[],
  ownerId: string,
): number | null {
  let conversation: string | undefined;
  let waitingSince: number | undefined;
  let total = 0;
  let replies = 0;

  for (const message of messages) {
    const current = message.conversationId.toString();
    if (current !== conversation) {
      conversation = current;
      waitingSince = undefined;
    }
    if (message.senderId.toString() !== ownerId) {
      waitingSince ??= message.createdAt.getTime();
    } else if (waitingSince !== undefined) {
      total += message.createdAt.getTime() - waitingSince;
      replies += 1;
      waitingSince = undefined;
    }
  }

  return replies === 0 ? null : Math.max(1, Math.round(total / replies / 60_000));
}
