import type { SocialStatusDisplay } from '@/lib/interfaces';
import type { SocialGroupRole, SocialGroupVisibility } from '@/lib/schema';
import { isAudioAttachment } from '@/lib/media/attachments';

export const GROUP_CHAT_EXPIRY_DAYS = 30;
export const GROUP_CHAT_PAGE_SIZE = 40;
export const GROUP_CHAT_MAX_CONTENT = 5_000;
export const GROUP_CHAT_MAX_ATTACHMENTS = 4;
export const GROUP_CHAT_UNAVAILABLE = 'This group chat is not available.';

export const CHAT_REACTIONS = [
  { emoji: '😀', label: 'Grinning happy', category: 'faces' },
  { emoji: '😃', label: 'Smile happy', category: 'faces' },
  { emoji: '😊', label: 'Blush happy', category: 'faces' },
  { emoji: '🥰', label: 'Love smiling', category: 'faces' },
  { emoji: '😍', label: 'Heart eyes love', category: 'faces' },
  { emoji: '🤩', label: 'Star struck', category: 'faces' },
  { emoji: '😂', label: 'Laugh', category: 'faces', keywords: 'tears joy' },
  { emoji: '🤣', label: 'Rolling laugh', category: 'faces' },
  { emoji: '🥹', label: 'Touched happy tears', category: 'faces' },
  { emoji: '🥲', label: 'Smiling tear', category: 'faces' },
  { emoji: '😎', label: 'Cool sunglasses', category: 'faces' },
  { emoji: '🤔', label: 'Thinking', category: 'faces' },
  { emoji: '😮', label: 'Surprised', category: 'faces', keywords: 'wow' },
  { emoji: '😢', label: 'Sad', category: 'faces', keywords: 'cry' },
  { emoji: '😭', label: 'Crying sob', category: 'faces' },
  { emoji: '😅', label: 'Sweat smile', category: 'faces' },
  { emoji: '🙃', label: 'Upside down', category: 'faces' },
  { emoji: '🫠', label: 'Melting', category: 'faces' },
  { emoji: '😴', label: 'Sleep tired', category: 'faces' },
  { emoji: '🤯', label: 'Mind blown', category: 'faces' },
  { emoji: '🥳', label: 'Party face', category: 'faces' },
  { emoji: '👍', label: 'Thumbs up', category: 'gestures', keywords: 'yes' },
  { emoji: '👎', label: 'Thumbs down no', category: 'gestures' },
  { emoji: '👏', label: 'Clap applause', category: 'gestures' },
  { emoji: '🙌', label: 'Raised hands celebrate', category: 'gestures' },
  { emoji: '🙏', label: 'Thank you', category: 'gestures', keywords: 'pray' },
  { emoji: '🤝', label: 'Handshake deal', category: 'gestures' },
  { emoji: '🫶', label: 'Heart hands love', category: 'gestures' },
  { emoji: '💪', label: 'Strong flex', category: 'gestures' },
  { emoji: '👋', label: 'Wave hello', category: 'gestures' },
  { emoji: '👌', label: 'Okay perfect', category: 'gestures' },
  { emoji: '✌️', label: 'Peace', category: 'gestures' },
  { emoji: '🤞', label: 'Crossed fingers luck', category: 'gestures' },
  { emoji: '🤙', label: 'Call me', category: 'gestures' },
  { emoji: '🤟', label: 'Love you', category: 'gestures' },
  { emoji: '❤️', label: 'Heart', category: 'hearts', keywords: 'red love' },
  { emoji: '🧡', label: 'Orange heart', category: 'hearts' },
  { emoji: '💛', label: 'Yellow heart', category: 'hearts' },
  { emoji: '💚', label: 'Green heart', category: 'hearts' },
  { emoji: '💙', label: 'Blue heart', category: 'hearts' },
  { emoji: '💜', label: 'Purple heart', category: 'hearts' },
  { emoji: '🤍', label: 'White heart', category: 'hearts' },
  { emoji: '🖤', label: 'Black heart', category: 'hearts' },
  { emoji: '💔', label: 'Broken heart', category: 'hearts' },
  { emoji: '💕', label: 'Two hearts', category: 'hearts' },
  { emoji: '💖', label: 'Sparkle heart', category: 'hearts' },
  { emoji: '💯', label: 'Hundred perfect', category: 'hearts' },
  { emoji: '💌', label: 'Love letter', category: 'hearts' },
  { emoji: '💫', label: 'Dizzy sparkle', category: 'hearts' },
  { emoji: '🎉', label: 'Party celebration', category: 'celebrate' },
  { emoji: '🎊', label: 'Confetti celebration', category: 'celebrate' },
  { emoji: '🔥', label: 'Fire lit', category: 'celebrate' },
  { emoji: '✨', label: 'Sparkles', category: 'celebrate' },
  { emoji: '🌟', label: 'Star', category: 'celebrate' },
  { emoji: '🎂', label: 'Birthday cake', category: 'celebrate' },
  { emoji: '🎈', label: 'Balloon', category: 'celebrate' },
  { emoji: '🎁', label: 'Gift present', category: 'celebrate' },
  { emoji: '🏆', label: 'Trophy win', category: 'celebrate' },
  { emoji: '☕', label: 'Coffee café', category: 'celebrate' },
  { emoji: '🍻', label: 'Cheers beer', category: 'celebrate' },
  { emoji: '🥂', label: 'Cheers champagne', category: 'celebrate' },
  { emoji: '🍕', label: 'Pizza', category: 'celebrate' },
  { emoji: '🌴', label: 'Palm tree', category: 'celebrate' },
  { emoji: '🌞', label: 'Sun', category: 'celebrate' },
  { emoji: '🌈', label: 'Rainbow', category: 'celebrate' },
  { emoji: '🐶', label: 'Dog', category: 'celebrate' },
  { emoji: '🐱', label: 'Cat', category: 'celebrate' },
  { emoji: '👀', label: 'Eyes looking', category: 'celebrate' },
  { emoji: '✅', label: 'Check yes', category: 'celebrate' },
  { emoji: '🚀', label: 'Rocket', category: 'celebrate' },
] as const;
export type ChatReactionEmoji = (typeof CHAT_REACTIONS)[number]['emoji'];
export const CHAT_QUICK_REACTIONS: readonly ChatReactionEmoji[] = [
  '❤️',
  '😂',
  '🥹',
  '🔥',
  '🙏',
  '👍',
];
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
