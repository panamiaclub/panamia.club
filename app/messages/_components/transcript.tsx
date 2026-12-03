'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Clock3,
  Flag,
  Globe,
  Info,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Users,
  SmilePlus,
  Reply,
  MoreHorizontal,
} from 'lucide-react';
import axios from 'axios';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { SafeHtml } from '@/components/safe-html';
import { AttachmentGrid } from '@/components/social/AttachmentGrid';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CHAT_REACTIONS, type ChatReactionEmoji } from '@/lib/chat';
import { socialQueryKey } from '@/lib/query/social';
import styles from '@/components/messages/workspace.module.css';
import { DIRECT_THREAD_REFUSED } from '@/lib/dm-refusal';
import { openSafetyReport } from '@/lib/safety-report';
import type {
  ChatMessage,
  GroupChatRoom,
  PendingChatMessage,
} from '@/lib/chat';
import {
  ChatAvatar,
  ChatName,
  DeliveryMark,
  ExpiryChip,
  type ChatActor,
} from './chat-primitives';
import {
  actorHandle,
  dayLabel,
  expiresInLabel,
  groupMessages,
  remoteHost,
  timeLabel,
} from '../_lib/format';
import { currentChatReply, messageError } from '../_lib/workspace';
import { ReplyQuote } from './reply-quote';

export function Transcript<T extends PendingChatMessage>({
  counterparty,
  messages,
  viewerActorId,
  localDomain,
  request,
  outgoing,
  detailOpen,
  onBack,
  onRetry,
  canRetry,
  isSending,
  refreshError,
  onRefresh,
  group,
  onRemoveMessage,
  onReply,
  hasOlder = false,
  isLoadingOlder = false,
  olderError,
  onLoadOlder,
  backLabel = 'Back to conversations',
  showBack = false,
  showOpenInMessages = false,
  latestMessageIds,
}: {
  counterparty: ChatActor;
  messages: ChatMessage[];
  viewerActorId: string;
  localDomain: string | null;
  request?: {
    onAccept: () => void;
    onDelete: () => void;
    isTriaging: boolean;
    error: string | null;
  };
  outgoing: T[];
  detailOpen: boolean;
  onBack: () => void;
  onRetry: (message: T) => void;
  canRetry: boolean;
  isSending: boolean;
  refreshError: string | null;
  onRefresh: () => void;
  group?: GroupChatRoom;
  onRemoveMessage?: (message: ChatMessage) => void;
  onReply?: (message: ChatMessage) => void;
  hasOlder?: boolean;
  isLoadingOlder?: boolean;
  olderError?: string | null;
  onLoadOlder?: () => void;
  backLabel?: string;
  showBack?: boolean;
  showOpenInMessages?: boolean;
  latestMessageIds?: ReadonlySet<string>;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [newMessages, setNewMessages] = useState(0);
  const historyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const knownIdsRef = useRef<Set<string> | null>(null);
  const lastOutgoingRef = useRef<string | null>(null);
  const detailWasOpenRef = useRef(false);
  const anchorsRef = useRef<{ id: string; top: number }[]>([]);
  const groups = groupMessages(messages);
  const host = group ? null : remoteHost(counterparty, localDomain);
  const name = group?.name || counterparty.name || counterparty.username;
  const isInboundRequest = !!request;
  const reactionBase = group
    ? `/api/social/groups/${encodeURIComponent(group.handle)}/chat`
    : `/api/social/messages/conversations/${encodeURIComponent(counterparty.id)}`;

  const rememberPosition = useCallback(() => {
    const history = historyRef.current;
    if (!history) return;
    const bounds = history.getBoundingClientRect();
    const anchors: { id: string; top: number }[] = [];
    for (const element of history.querySelectorAll<HTMLElement>(
      '[data-chat-message-id]'
    )) {
      const box = element.getBoundingClientRect();
      if (
        box.bottom > bounds.top &&
        box.top < bounds.bottom &&
        element.dataset.chatMessageId
      ) {
        anchors.push({
          id: element.dataset.chatMessageId,
          top: box.top - bounds.top,
        });
        if (anchors.length === 3) break;
      }
    }
    anchorsRef.current = anchors;
  }, []);

  const restorePosition = useCallback(() => {
    const history = historyRef.current;
    if (!history) return;
    for (const anchor of anchorsRef.current) {
      const element = history.querySelector<HTMLElement>(
        `[data-chat-message-id="${CSS.escape(anchor.id)}"]`
      );
      if (!element) continue;
      const delta =
        element.getBoundingClientRect().top -
        history.getBoundingClientRect().top -
        anchor.top;
      if (Math.abs(delta) > 0.5) history.scrollTop += delta;
      break;
    }
  }, []);

  const jumpToLatest = () => {
    const history = historyRef.current;
    if (!history) return;
    history.scrollTop = history.scrollHeight;
    nearBottomRef.current = true;
    setAtBottom(true);
    setNewMessages(0);
  };

  useLayoutEffect(() => {
    const history = historyRef.current;
    if (!history) return;
    const known = knownIdsRef.current;
    const incoming = known
      ? messages.filter(
          (message) =>
            !known.has(message.id) &&
            message.actor.id !== viewerActorId &&
            (!latestMessageIds || latestMessageIds.has(message.id))
        ).length
      : 0;
    const latestOutgoing = outgoing[outgoing.length - 1];
    const sending =
      latestOutgoing?.delivery === 'sending' &&
      latestOutgoing.id !== lastOutgoingRef.current;
    const opening = detailOpen && !detailWasOpenRef.current;

    const fits = history.scrollHeight <= history.clientHeight + 1;
    if (!known || opening || fits || nearBottomRef.current || sending) {
      history.scrollTop = history.scrollHeight;
      nearBottomRef.current = true;
      setAtBottom(true);
      setNewMessages(0);
    } else if (incoming > 0) {
      restorePosition();
      setNewMessages((count) => count + incoming);
    } else {
      restorePosition();
    }

    knownIdsRef.current = new Set(messages.map((message) => message.id));
    lastOutgoingRef.current = latestOutgoing?.id ?? null;
    detailWasOpenRef.current = detailOpen;
  }, [
    messages,
    outgoing,
    viewerActorId,
    detailOpen,
    restorePosition,
    latestMessageIds,
  ]);

  useEffect(() => {
    const history = historyRef.current;
    const content = contentRef.current;
    if (!history || !content) return;
    const observer = new ResizeObserver(() => {
      if (history.scrollHeight <= history.clientHeight + 1) {
        nearBottomRef.current = true;
        setAtBottom(true);
        setNewMessages(0);
      }
      if (nearBottomRef.current) history.scrollTop = history.scrollHeight;
      else restorePosition();
    });
    observer.observe(history);
    observer.observe(content);
    return () => observer.disconnect();
  }, [restorePosition]);

  return (
    <>
      <header className={styles.conversationHeader}>
        <button
          type="button"
          className={`${styles.iconButton} ${styles.backButton} ${showBack ? styles.standaloneBackButton : ''}`}
          aria-label={backLabel}
          onClick={onBack}
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <ChatAvatar actor={counterparty} size={42} />
        <div className="min-w-0 flex-1">
          <ChatName
            actor={counterparty}
            remoteHost={host}
            className="text-[15px]"
          />
          {group ? (
            <Link
              href={`/g/${encodeURIComponent(group.handle)}`}
              className="text-pana-ink/65 mt-0.5 block truncate text-[11px] font-medium"
            >
              Group overview · {group.memberCount}{' '}
              {group.memberCount === 1 ? 'member' : 'members'}
            </Link>
          ) : host ? (
            <p className="text-pana-ink/60 mt-0.5 truncate text-[11px] font-medium">
              @{actorHandle(counterparty, localDomain)}
            </p>
          ) : (
            <Link
              href={`/p/${counterparty.username}`}
              className="text-pana-ink/60 hover:text-pana-ink mt-0.5 block truncate text-[11px] font-medium"
            >
              @{counterparty.username}
            </Link>
          )}
        </div>
        <span className="text-pana-ink/55 bg-pana-cream hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-semibold lg:inline-flex">
          <Clock3 className="h-3 w-3" aria-hidden="true" />
          30-day history
        </span>
        {group && showOpenInMessages && (
          <Link
            href={`/messages?group=${encodeURIComponent(group.handle)}`}
            className={styles.iconButton}
            aria-label="Open this group chat in Messages"
          >
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </Link>
        )}
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Conversation details"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((open) => !open)}
        >
          <Info className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </header>
      {detailsOpen && (
        <div className="border-pana-ink/8 bg-pana-cream flex-none space-y-1 border-b px-6 py-3 text-xs leading-relaxed">
          <p className="font-bold">A little space, not a forever archive.</p>
          <p className="text-pana-ink/65">
            Each message disappears from view 30 days after it is sent. Sent
            means Pana accepted the message, not that it was read. There are no
            read receipts or online indicators.
          </p>
          <p className="text-pana-ink/65">
            Attach one photo per message, up to 10 MB. Photos use hosted Pana
            media links, not end-to-end encryption. Someone with a copied image
            link can view it outside this conversation.
          </p>
          {!group && (
            <p className="text-pana-ink/65">
              Voice notes can be up to 5 minutes and 10 MB. They also use
              shareable media links, not end-to-end encryption. Someone with a
              copied voice note link can listen outside this conversation.
            </p>
          )}
          {group && (
            <p className="text-pana-ink/65">
              Only active group members can read and post here. Admins and
              moderators can remove messages. Chat messages are separate from
              group posts and are not federated.
            </p>
          )}
        </div>
      )}
      {refreshError && (
        <div className={styles.inlineError} role="alert">
          {refreshError}
          <button type="button" onClick={onRefresh}>
            Try again
          </button>
        </div>
      )}
      {request && (
        <HeldBanner
          counterparty={counterparty}
          onAccept={request.onAccept}
          onDelete={request.onDelete}
          isTriaging={request.isTriaging}
          error={request.error}
        />
      )}
      {host && (
        <div className="bg-pana-indigo/8 border-pana-ink/10 flex flex-none items-start gap-2 border-b px-5 py-2.5">
          <Globe
            className="text-pana-indigo/70 mt-px h-3.5 w-3.5 flex-none"
            aria-hidden="true"
          />
          <p className="text-pana-ink/70 text-xs leading-relaxed">
            <span className="font-extrabold">On {host}.</span> Messages are
            delivered to their server, so replies can take a little longer.
          </p>
        </div>
      )}
      <div className={styles.historyArea}>
        <div
          ref={historyRef}
          className={styles.history}
          role="log"
          aria-label={`Conversation with ${name}`}
          aria-live="off"
          tabIndex={0}
          onScroll={() => {
            const history = historyRef.current;
            if (!history) return;
            const near =
              history.scrollHeight - history.scrollTop - history.clientHeight <
              72;
            nearBottomRef.current = near;
            setAtBottom(near);
            if (near) setNewMessages(0);
            if (near) anchorsRef.current = [];
            else rememberPosition();
          }}
        >
          <div ref={contentRef}>
            {hasOlder && onLoadOlder && (
              <div className="pb-5 text-center">
                <button
                  type="button"
                  disabled={isLoadingOlder}
                  className="text-pana-indigo border-pana-indigo/15 min-h-11 rounded-full border bg-white px-4 text-xs font-extrabold disabled:opacity-50"
                  onClick={() => {
                    nearBottomRef.current = false;
                    setAtBottom(false);
                    rememberPosition();
                    onLoadOlder();
                  }}
                >
                  {isLoadingOlder
                    ? 'Loading older messages...'
                    : 'Load older messages'}
                </button>
                {olderError && (
                  <p className="text-pana-red-deep mt-2 text-xs" role="alert">
                    {olderError}
                  </p>
                )}
              </div>
            )}
            {messages.length === 0 && outgoing.length === 0 && (
              <div className="flex min-h-52 flex-col items-center justify-center px-4 py-8 text-center">
                {group ? (
                  <Users
                    className="text-pana-indigo mb-4 h-8 w-8"
                    aria-hidden="true"
                  />
                ) : (
                  <MessageCircle
                    className="text-pana-indigo mb-4 h-8 w-8"
                    aria-hidden="true"
                  />
                )}
                <p className="text-pana-ink text-xl font-black tracking-tight">
                  {isInboundRequest
                    ? 'A request is still waiting.'
                    : 'Say a little hello.'}
                </p>
                <p className="text-pana-ink/60 mt-2 max-w-64 text-xs leading-relaxed">
                  {isInboundRequest
                    ? 'The messages in this request have left the 30-day window. You can still accept or delete it.'
                    : group
                      ? 'Say hello to the group. Only members can see this chat.'
                      : `This is the start of your conversation with ${name.split(' ')[0]}.`}
                </p>
              </div>
            )}
            {groups.map((batch, groupIndex) => {
              const mine = batch[0].actor.id === viewerActorId;
              const prior = groups[groupIndex - 1];
              const day = dayLabel(batch[0].published);
              const showDay = !prior || dayLabel(prior[0].published) !== day;
              return (
                <div key={batch[0].id} className="mb-2">
                  {showDay && (
                    <div className="pt-2 pb-3 text-center">
                      <span className={styles.dayChip}>{day}</span>
                    </div>
                  )}
                  <div
                    className={`flex items-start gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
                  >
                    {group && !mine && (
                      <ChatAvatar
                        actor={group ? batch[0].actor : counterparty}
                        size={28}
                      />
                    )}
                    <div
                      className={`flex max-w-[92%] flex-col gap-1 md:max-w-[80%] ${mine ? 'items-end' : 'items-start'}`}
                    >
                      {group && !mine && (
                        <Link
                          href={`/p/${encodeURIComponent(batch[0].actor.username)}`}
                          className="text-pana-indigo px-1 text-[11px] leading-4 font-extrabold"
                        >
                          {batch[0].actor.name || batch[0].actor.username}
                        </Link>
                      )}
                      {batch.map((message) => (
                        <Bubble
                          key={message.id}
                          message={message}
                          mine={mine}
                          audioPlayback={!group}
                          onRemove={onRemoveMessage}
                          onReply={isInboundRequest ? undefined : onReply}
                          reactionUrl={
                            isInboundRequest
                              ? undefined
                              : `${reactionBase}/${encodeURIComponent(message.id)}/reaction`
                          }
                        />
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
            {outgoing.map((message) => (
              <div key={message.id} className="mb-2 flex justify-end">
                <div className="flex max-w-[92%] flex-col items-end gap-1 md:max-w-[80%]">
                  <MessageFrame
                    id={message.id}
                    mine
                    content={message.content}
                    attachments={message.attachments?.map(
                      (attachment, index) => ({
                        ...attachment,
                        id: `${message.id}-${index}`,
                      })
                    )}
                    published={message.published}
                    delivery={message.delivery}
                    replyTo={currentChatReply(message.replyTo, messages)}
                    audioPlayback={!group}
                  />
                  <span className="mt-0.5 flex flex-wrap items-center gap-2 px-1">
                    {message.delivery === 'failed' &&
                      canRetry &&
                      message.error !== DIRECT_THREAD_REFUSED && (
                        <button
                          type="button"
                          disabled={isSending}
                          onClick={() => onRetry(message)}
                          className="text-pana-red-deep inline-flex min-h-11 items-center gap-1 text-xs font-extrabold underline underline-offset-2 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          Retry
                        </button>
                      )}
                  </span>
                  {message.delivery === 'failed' && (
                    <p
                      className="text-pana-red-deep max-w-72 text-right text-xs leading-relaxed"
                      role="alert"
                    >
                      {message.error}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        {!atBottom && (
          <button
            type="button"
            className={styles.jumpToLatest}
            onClick={jumpToLatest}
          >
            {newMessages > 0
              ? newMessages === 1
                ? '1 new message'
                : `${newMessages} new messages`
              : 'Back to latest'}
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </>
  );
}

function Bubble({
  message,
  mine,
  onRemove,
  onReply,
  audioPlayback,
  reactionUrl,
}: {
  message: ChatMessage;
  mine: boolean;
  onRemove?: (message: ChatMessage) => void;
  onReply?: (message: ChatMessage) => void;
  audioPlayback: boolean;
  reactionUrl?: string;
}) {
  const expiresIn = expiresInLabel(message.expiresAt);
  const actionTrigger = useRef<HTMLButtonElement>(null);
  const selectedAction = useRef<'reply' | 'report' | 'delete' | null>(null);
  const queryClient = useQueryClient();
  const reaction = useMutation({
    mutationFn: async (emoji: ChatReactionEmoji | null) => {
      if (!reactionUrl) throw new Error('This message is unavailable.');
      const { data } = await axios.put<{
        success: boolean;
        data?: { id: string };
        error?: string;
      }>(reactionUrl, { emoji }, { timeout: 20_000 });
      if (!data.success || data.data?.id !== message.id)
        throw new Error(data.error || 'Could not save your reaction.');
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: [socialQueryKey, 'messages'],
      });
    },
  });
  const canReact =
    message.canReact === true &&
    !!reactionUrl &&
    (!message.expiresAt || new Date(message.expiresAt).getTime() > Date.now());
  const canReply =
    !!onReply &&
    message.canReply !== false &&
    (!message.expiresAt || new Date(message.expiresAt).getTime() > Date.now());
  const react = (emoji: ChatReactionEmoji) => {
    if (!canReact || reaction.isPending) return;
    reaction.mutate(
      message.reactions?.some((entry) => entry.emoji === emoji && entry.reacted)
        ? null
        : emoji
    );
  };
  return (
    <div className={`max-w-full ${mine ? 'self-end' : 'self-start'}`}>
      <MessageFrame
        id={message.id}
        mine={mine}
        content={
          message.content?.trim() ? (
            <SafeHtml html={message.content} className="chat-bubble-body" />
          ) : null
        }
        attachments={message.attachments}
        audioPlayback={audioPlayback}
        published={message.published}
        expiresIn={expiresIn}
        replyTo={message.replyTo}
        actions={
          <>
            {canReact && (
              <DropdownMenu
                onOpenChange={(open) => {
                  if (open) reaction.reset();
                }}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="React to message"
                    disabled={reaction.isPending}
                  >
                    <SmilePlus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align={mine ? 'end' : 'start'}
                  side="top"
                  className="grid grid-cols-6 gap-0 rounded-full bg-white p-1"
                >
                  {CHAT_REACTIONS.map(({ emoji, label }) => {
                    const selected = message.reactions?.some(
                      (entry) => entry.emoji === emoji && entry.reacted
                    );
                    return (
                      <DropdownMenuItem
                        key={emoji}
                        aria-label={`${selected ? 'Remove' : 'React with'} ${label}`}
                        onSelect={() => react(emoji)}
                        className={`min-h-11 min-w-11 justify-center rounded-full p-2 text-xl ${selected ? 'bg-pana-butter' : ''}`}
                      >
                        <span aria-hidden="true">{emoji}</span>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {(canReply || !mine || (message.canDelete && onRemove)) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    ref={actionTrigger}
                    type="button"
                    className={styles.iconButton}
                    aria-label="Message actions"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align={mine ? 'end' : 'start'}
                  side="top"
                  onCloseAutoFocus={(event) => {
                    const action = selectedAction.current;
                    selectedAction.current = null;
                    if (!action) return;
                    event.preventDefault();
                    if (action === 'reply') {
                      onReply?.(message);
                    } else {
                      actionTrigger.current?.focus({ preventScroll: true });
                      if (action === 'delete') onRemove?.(message);
                      else
                        openSafetyReport({
                          type: 'content',
                          url: `${window.location.href.split('#')[0]}#message-${encodeURIComponent(message.id)}`,
                        });
                    }
                  }}
                >
                  {canReply && (
                    <DropdownMenuItem
                      className="min-h-11"
                      onSelect={() => {
                        selectedAction.current = 'reply';
                      }}
                    >
                      <Reply className="mr-2 h-4 w-4" aria-hidden="true" />
                      Reply
                    </DropdownMenuItem>
                  )}
                  {!mine && (
                    <DropdownMenuItem
                      className="min-h-11"
                      onSelect={() => {
                        selectedAction.current = 'report';
                      }}
                    >
                      <Flag className="mr-2 h-4 w-4" aria-hidden="true" />
                      Report message
                    </DropdownMenuItem>
                  )}
                  {message.canDelete && onRemove && (
                    <DropdownMenuItem
                      className="min-h-11"
                      onSelect={() => {
                        selectedAction.current = 'delete';
                      }}
                    >
                      <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                      Delete message
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />
      {!!message.reactions?.length && (
        <div
          className={`flex flex-wrap gap-1 pt-1 ${mine ? 'justify-end' : ''}`}
          role="group"
          aria-label="Message reactions"
        >
          {CHAT_REACTIONS.map(({ emoji, label }) => {
            const entry = message.reactions?.find(
              (item) => item.emoji === emoji
            );
            if (!entry?.count) return null;
            return (
              <button
                key={emoji}
                type="button"
                aria-label={`${label}: ${entry.count}${entry.reacted ? ', including you' : ''}`}
                aria-pressed={entry.reacted}
                disabled={!canReact || reaction.isPending}
                onClick={() => react(emoji)}
                className={`border-pana-ink/15 text-pana-ink inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full border px-2 text-xs disabled:cursor-default ${entry.reacted ? 'bg-pana-butter' : 'bg-white'}`}
              >
                <span aria-hidden="true">{emoji}</span>
                <span aria-hidden="true">{entry.count}</span>
              </button>
            );
          })}
        </div>
      )}
      {reaction.isPending && (
        <p className="text-pana-ink/60 px-1 text-xs" role="status">
          Saving reaction...
        </p>
      )}
      {reaction.isError && (
        <p className="text-pana-red-deep max-w-72 px-1 text-xs" role="alert">
          {messageError(
            reaction.error,
            'Could not save your reaction. Try again.'
          )}
        </p>
      )}
    </div>
  );
}

function MessageFrame({
  id,
  mine,
  content,
  attachments,
  published,
  expiresIn,
  delivery = 'sent',
  actions,
  audioPlayback,
  replyTo,
}: {
  id: string;
  mine: boolean;
  content: ReactNode;
  attachments?: ChatMessage['attachments'];
  published: ChatMessage['published'];
  expiresIn?: string | null;
  delivery?: 'sent' | 'sending' | 'failed';
  actions?: ReactNode;
  audioPlayback: boolean;
  replyTo?: ChatMessage['replyTo'];
}) {
  return (
    <div
      id={`message-${id}`}
      data-chat-message-id={id}
      className={styles.messageLine}
    >
      <div
        className={`${styles.bubble} ${styles.compactBubble}`}
        data-mine={mine}
        data-failed={delivery === 'failed'}
      >
        {replyTo && <ReplyQuote reply={replyTo} />}
        {content && <div className={styles.compactBody}>{content}</div>}
        {!!attachments?.length && (
          <div className={styles.compactMedia}>
            <AttachmentGrid
              attachments={attachments}
              imageViewer
              audioPlayback={audioPlayback}
            />
          </div>
        )}
        <div className={styles.messageMeta}>
          <span className={styles.messageTime}>{timeLabel(published)}</span>
          {expiresIn && <ExpiryChip expiresIn={expiresIn} compact />}
          {mine && <DeliveryMark state={delivery} compact />}
        </div>
      </div>
      {actions && <div className={styles.messageTools}>{actions}</div>}
    </div>
  );
}

function HeldBanner({
  counterparty,
  onAccept,
  onDelete,
  isTriaging,
  error,
}: {
  counterparty: ChatActor;
  onAccept: () => void;
  onDelete: () => void;
  isTriaging: boolean;
  error: string | null;
}) {
  const first = (counterparty.name || counterparty.username).split(' ')[0];
  return (
    <div className="bg-pana-butter border-pana-ink/10 flex-none border-b px-5 py-3">
      <p className="text-pana-ink text-xs leading-relaxed">
        <span className="font-extrabold">
          {first} is not one of your Panas.
        </span>{' '}
        This request did not notify you. Accept it to reply and let them message
        you from now on.
      </p>
      {error && (
        <p className="text-pana-red-deep mt-2 text-xs font-bold" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAccept}
          disabled={isTriaging}
          aria-label="Accept request"
          className="bg-pana-indigo text-pana-cream inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold disabled:opacity-50"
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Accept
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={isTriaging}
          aria-label="Delete request"
          className="border-pana-ink/15 text-pana-ink min-h-11 rounded-xl border bg-white px-3 text-xs font-bold disabled:opacity-50"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
