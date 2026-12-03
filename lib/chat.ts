import type { SocialStatusDisplay } from '@/lib/interfaces';
import type { SocialGroupRole, SocialGroupVisibility } from '@/lib/schema';
import { isAudioAttachment } from '@/lib/media/attachments';

export const GROUP_CHAT_EXPIRY_DAYS = 30;
export const GROUP_CHAT_PAGE_SIZE = 40;
export const GROUP_CHAT_MAX_CONTENT = 5_000;
export const GROUP_CHAT_MAX_ATTACHMENTS = 4;
export const GROUP_CHAT_UNAVAILABLE = 'This group chat is not available.';

export const CHAT_REACTIONS = [
  { emoji: '👍', label: 'Thumbs up' },
  { emoji: '❤️', label: 'Heart' },
  { emoji: '😂', label: 'Laugh' },
  { emoji: '😮', label: 'Surprised' },
  { emoji: '😢', label: 'Sad' },
  { emoji: '🙏', label: 'Thank you' },
] as const;
export type ChatReactionEmoji = (typeof CHAT_REACTIONS)[number]['emoji'];
export interface ChatReaction {
  emoji: ChatReactionEmoji;
  count: number;
  reacted: boolean;
}

export interface ChatAttachment {
  type: string;
  mediaType: string;
  url: string;
  name?: string | null;
  width?: number;
  height?: number;
}

export type ChatReply =
  | { id: string; available: true; sender: string; text: string }
  | { id: string | null; available: false };

export function plainTextSnippet(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function attachmentLabel(
  attachments?: readonly { type: string; mediaType?: string | null }[]
): string {
  const first = attachments?.[0];
  if (!first) return 'Message';
  if (isAudioAttachment(first)) return 'Voice note';
  const mediaType = (first.mediaType ?? '').toLowerCase();
  const type = (first.type ?? '').toLowerCase();
  if (mediaType === 'image/gif') return 'GIF';
  if (type === 'video' || mediaType.startsWith('video/')) return 'Video';
  if (type === 'image' || mediaType.startsWith('image/')) return 'Photo';
  return 'Attachment';
}

export function chatReplyPreview(
  message: Pick<ChatMessage, 'id' | 'actor'> & {
    content: string | null;
    contentWarning?: string | null;
    attachments?: Parameters<typeof attachmentLabel>[0];
  }
): ChatReply {
  return {
    id: message.id,
    available: true,
    sender: message.actor.name || message.actor.username,
    text: message.contentWarning
      ? 'Message with content warning'
      : (
          plainTextSnippet(message.content ?? '') ||
          attachmentLabel(message.attachments)
        ).slice(0, 160),
  };
}

export type ChatMessage = Pick<
  SocialStatusDisplay,
  | 'id'
  | 'actor'
  | 'content'
  | 'published'
  | 'expiresAt'
  | 'attachments'
  | 'contentWarning'
> & {
  clientId?: string | null;
  canDelete?: boolean;
  canReact?: boolean;
  canReply?: boolean;
  reactions?: ChatReaction[];
  replyTo?: ChatReply | null;
};

export interface PendingChatMessage {
  id: string;
  content: string;
  attachments?: ChatAttachment[];
  published: string;
  delivery: 'sending' | 'sent' | 'failed';
  serverId?: string;
  clientId?: string;
  error?: string;
  replyTo?: ChatReply | null;
}

export interface GroupChatRoom {
  id: string;
  actorId: string;
  handle: string;
  name: string;
  iconUrl: string | null;
  memberCount: number;
  visibility: SocialGroupVisibility;
  role: SocialGroupRole;
}

export interface GroupChatMessage extends ChatMessage {
  groupId: string;
  clientId: string | null;
  published: string;
  expiresAt: string;
  canDelete: boolean;
}

export interface GroupChatConversation extends GroupChatRoom {
  lastMessage: GroupChatMessage | null;
}

export interface GroupChatList {
  groups: GroupChatConversation[];
  viewerActorId: string;
  localDomain: string;
}

export interface GroupChatPage {
  group: GroupChatRoom;
  messages: GroupChatMessage[];
  nextCursor: string | null;
  viewerActorId: string;
  localDomain: string;
}

export interface GroupChatInput {
  clientId: string;
  content: string;
  attachments?: ChatAttachment[];
  replyToId?: string;
}

export interface GroupChatOutgoing extends PendingChatMessage {
  groupId: string;
  handle: string;
  clientId: string;
}

export interface GroupChatEvent {
  type: 'group';
  groupId: string;
  kind: 'message' | 'membership';
  messageId?: string;
  at: number;
}
