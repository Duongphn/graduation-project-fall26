import type { Types } from 'mongoose';

import * as repository from '../repositories/violation-report.repository.js';
import { toMessageDto } from './chat.mapper.js';

// A chat room read by the Admin as evidence of a violation report (UC29) or a dispute (UC19).

export interface AdminConversationMessage {
  id: string;
  senderId: string;
  senderName: string | null;
  text: string;
  images: { url: string | null }[];
  masked: boolean;
  createdAt: string;
}

export interface AdminConversation {
  id: string;
  participants: { id: string; fullName: string | null }[];
  /** Oldest first */
  messages: AdminConversationMessage[];
  hasEarlier: boolean;
  hasLater: boolean;
}

/**
 * Up to `limit` messages on each side of `anchor`, as stored, so the GB-11 masking still applies.
 * Read-only: nothing is marked as read. The caller writes the audit log. Null when it is gone.
 */
export const readConversation = async (
  conversationId: Types.ObjectId,
  anchor: Date,
  limit: number,
): Promise<AdminConversation | null> => {
  const conversation = await repository.findConversation(conversationId);
  if (!conversation) return null;
  const [page, people] = await Promise.all([
    repository.findConversationMessagesAround(conversation._id, anchor, limit),
    repository.findUsersByIds(conversation.participants.map((p) => p.userId)),
  ]);
  const names = new Map(people.map((user) => [String(user._id), user.fullName]));
  return {
    id: String(conversation._id),
    participants: conversation.participants.map((participant) => ({
      id: String(participant.userId),
      fullName: names.get(String(participant.userId)) ?? null,
    })),
    messages: page.messages.map((stored) => {
      const dto = toMessageDto(stored);
      return {
        id: dto.id,
        senderId: dto.senderId,
        senderName: names.get(dto.senderId) ?? null,
        text: dto.text,
        images: dto.images,
        masked: dto.masked,
        createdAt: dto.createdAt,
      };
    }),
    hasEarlier: page.hasEarlier,
    hasLater: page.hasLater,
  };
};
