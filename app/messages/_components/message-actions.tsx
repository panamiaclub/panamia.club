'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { flushSync } from 'react-dom';
import { ArrowLeft, Flag, Plus, Reply, Trash2, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  CHAT_QUICK_REACTIONS,
  CHAT_REACTIONS,
  type ChatReaction,
  type ChatReactionEmoji,
} from '@/lib/chat';
import styles from '@/components/messages/workspace.module.css';

const interactive =
  'a, button, input, textarea, select, audio, video, [role="button"], [contenteditable="true"], [data-message-attachment]';
const categories = [
  ['all', 'All', '✦'],
  ['faces', 'Faces', '😊'],
  ['gestures', 'Gestures', '👋'],
  ['hearts', 'Hearts', '💜'],
  ['celebrate', 'Celebration & things', '🎉'],
] as const;

export interface MessageActionOptions {
  canReact: boolean;
  pending: boolean;
  reactions?: ChatReaction[];
  onReact: (emoji: ChatReactionEmoji) => void;
  onReply?: () => void;
  onReport?: () => void;
  onDelete?: () => void;
  onOpen: () => void;
}

export function MessageActionBubble({
  children,
  mine,
  failed,
  actions,
}: {
  children: ReactNode;
  mine: boolean;
  failed: boolean;
  actions?: MessageActionOptions;
}) {
  const [open, setOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const [picker, setPicker] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [position, setPosition] = useState({
    left: 0,
    top: 0,
    maxHeight: 0,
    width: 324,
  });
  const bubble = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const menuRef = useCallback((element: HTMLDivElement | null) => {
    panel.current = element;
    setMenu(element);
  }, []);
  const more = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const restoreFocus = useRef(true);
  const available = !!(
    actions &&
    (actions.canReact ||
      actions.onReply ||
      actions.onReport ||
      actions.onDelete)
  );

  const cancelHold = useCallback(() => {
    if (hold.current !== null) clearTimeout(hold.current);
    hold.current = null;
    pointer.current = null;
    setHolding(false);
  }, []);

  const openActions = () => {
    if (!available) return;
    cancelHold();
    restoreFocus.current = true;
    setPicker(false);
    setSearch('');
    setCategory('all');
    actions?.onOpen();
    setOpen(true);
  };

  useEffect(() => {
    if (available) return;
    cancelHold();
    setOpen(false);
  }, [available, cancelHold]);

  useEffect(() => {
    if (!holding && !open) return;
    const cancel = () => cancelHold();
    const down = (event: PointerEvent) => {
      if (pointer.current && pointer.current.id !== event.pointerId)
        cancelHold();
    };
    const move = (event: PointerEvent) => {
      const start = pointer.current;
      if (
        start &&
        start.id === event.pointerId &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10
      )
        cancelHold();
    };
    const dismiss = (event: Event) => {
      cancelHold();
      if (
        !(event.target instanceof Node) ||
        !panel.current?.contains(event.target)
      )
        setOpen(false);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', cancel, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('scroll', cancel, true);
    window.addEventListener('blur', dismiss);
    window.addEventListener('pagehide', dismiss);
    window.addEventListener('popstate', dismiss);
    document.addEventListener('visibilitychange', dismiss);
    return () => {
      cancelHold();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', cancel, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('scroll', cancel, true);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('pagehide', dismiss);
      window.removeEventListener('popstate', dismiss);
      document.removeEventListener('visibilitychange', dismiss);
    };
  }, [cancelHold, holding, open]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = bubble.current;
      const menu = panel.current;
      if (!anchor || !menu) return;
      const viewport = window.visualViewport;
      const log = anchor.closest('[role="log"]')?.getBoundingClientRect();
      const left = Math.max(viewport?.offsetLeft ?? 0, log?.left ?? 0) + 8;
      const top = Math.max(viewport?.offsetTop ?? 0, log?.top ?? 0) + 8;
      const right =
        Math.min(
          (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth),
          log?.right ?? window.innerWidth
        ) - 8;
      const bottom =
        Math.min(
          (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight),
          log?.bottom ?? window.innerHeight
        ) - 8;
      const bounds = anchor.getBoundingClientRect();
      if (
        bottom <= top ||
        right <= left ||
        bounds.bottom <= top ||
        bounds.top >= bottom
      ) {
        setOpen(false);
        return;
      }
      const width = Math.min(324, right - left);
      const height = Math.min(menu.scrollHeight + 2, bottom - top);
      setPosition({
        left: Math.max(
          left,
          Math.min(mine ? bounds.right - width : bounds.left, right - width)
        ),
        top: Math.max(
          top,
          Math.min(
            bounds.top - height - 8 >= top
              ? bounds.top - height - 8
              : bounds.bottom + 8,
            bottom - height
          )
        ),
        maxHeight: bottom - top,
        width,
      });
    };
    place();
    const observer = new ResizeObserver(place);
    if (panel.current) observer.observe(panel.current);
    window.addEventListener('resize', place);
    const scroll = (event: Event) => {
      if (
        !(event.target instanceof Node) ||
        !panel.current?.contains(event.target)
      )
        place();
    };
    window.addEventListener('scroll', scroll, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', scroll, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [open, picker, mine, menu]);

  useLayoutEffect(() => {
    if (open && picker) back.current?.focus({ preventScroll: true });
  }, [open, picker]);

  const choose = (callback: () => void) => {
    restoreFocus.current = false;
    // Unmount the focus scope before handing focus to the composer or a dialog.
    flushSync(() => setOpen(false));
    bubble.current?.focus({ preventScroll: true });
    callback();
  };
  const emojiButton = (emoji: ChatReactionEmoji) => {
    const entry = CHAT_REACTIONS.find((entry) => entry.emoji === emoji)!;
    const selected = actions?.reactions?.some(
      (reaction) => reaction.emoji === emoji && reaction.reacted
    );
    return (
      <button
        key={emoji}
        ref={!picker && emoji === CHAT_QUICK_REACTIONS[0] ? first : undefined}
        type="button"
        className={styles.emojiAction}
        aria-label={`${selected ? 'Remove' : 'React with'} ${entry.label}`}
        aria-pressed={!!selected}
        disabled={actions?.pending}
        onClick={() => choose(() => actions?.onReact(emoji))}
      >
        <span aria-hidden="true">{emoji}</span>
      </button>
    );
  };
  const query = search.trim().toLocaleLowerCase();
  const matches = CHAT_REACTIONS.filter(
    (entry) =>
      (query || category === 'all' || entry.category === category) &&
      (!query ||
        `${entry.label} ${'keywords' in entry ? entry.keywords : ''} ${entry.emoji}`
          .toLocaleLowerCase()
          .includes(query))
  );

  return (
    <Dialog.Root
      open={open && !!available}
      onOpenChange={setOpen}
      modal={false}
    >
      <div
        ref={bubble}
        className={`${styles.bubble} ${styles.compactBubble} ${available ? styles.actionBubble : ''}`}
        data-mine={mine}
        data-failed={failed}
        data-actions-open={open}
        tabIndex={available ? 0 : undefined}
        role={available ? 'group' : undefined}
        aria-label={
          available ? 'Message. Hold or press Enter for actions.' : undefined
        }
        aria-haspopup={available ? 'dialog' : undefined}
        aria-expanded={available ? open : undefined}
        onPointerDown={(event) => {
          suppressClick.current = false;
          if (
            !available ||
            !event.isPrimary ||
            event.button !== 0 ||
            (event.target instanceof Element &&
              event.target.closest(interactive))
          )
            return;
          cancelHold();
          pointer.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
          setHolding(true);
          hold.current = setTimeout(() => {
            suppressClick.current = true;
            openActions();
          }, 450);
        }}
        onClickCapture={(event) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onContextMenu={(event) => {
          if (
            available &&
            !(
              event.target instanceof Element &&
              event.target.closest(interactive)
            )
          )
            event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || !available) return;
          if (
            event.key === 'Enter' ||
            event.key === ' ' ||
            event.key === 'ContextMenu' ||
            (event.shiftKey && event.key === 'F10')
          ) {
            event.preventDefault();
            openActions();
          }
        }}
      >
        {children}
      </div>
      {available && (
        <button
          type="button"
          className={styles.accessibleMessageActions}
          tabIndex={-1}
          aria-label="Message actions"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={openActions}
        >
          Message actions
        </button>
      )}
      <Dialog.Portal>
        <Dialog.Content
          ref={menuRef}
          className={styles.messageActionMenu}
          style={{
            left: position.left,
            top: position.top,
            maxHeight: position.maxHeight || undefined,
            width: position.width,
          }}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            first.current?.focus({ preventScroll: true });
          }}
          onInteractOutside={() => {
            restoreFocus.current = false;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (restoreFocus.current && !panel.current)
              bubble.current?.focus({ preventScroll: true });
          }}
        >
          <Dialog.Title className="sr-only">
            {picker ? 'Add a reaction' : 'Message actions'}
          </Dialog.Title>
          {picker ? (
            <>
              <div className={styles.pickerHeader}>
                <button
                  ref={back}
                  type="button"
                  aria-label="Back to message actions"
                  onClick={() => {
                    setPicker(false);
                    requestAnimationFrame(() =>
                      more.current?.focus({ preventScroll: true })
                    );
                  }}
                >
                  <ArrowLeft aria-hidden="true" size={18} />
                </button>
                <strong>Add a reaction</strong>
                <Dialog.Close aria-label="Close emoji picker">
                  <X aria-hidden="true" size={18} />
                </Dialog.Close>
              </div>
              <input
                className={styles.emojiSearch}
                aria-label="Search emoji"
                placeholder="Search emoji"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div
                className={styles.emojiCategories}
                role="group"
                aria-label="Emoji categories"
              >
                {categories.map(([id, label, icon]) => (
                  <button
                    type="button"
                    key={id}
                    aria-label={label}
                    aria-pressed={category === id}
                    onClick={() => {
                      setCategory(id);
                      setSearch('');
                    }}
                  >
                    <span aria-hidden="true">{icon}</span>
                  </button>
                ))}
              </div>
              <div
                className={styles.emojiGrid}
                role="group"
                aria-label="Emoji reactions"
              >
                {matches.map(({ emoji }) => emojiButton(emoji))}
                {!matches.length && <p role="status">No matching emoji</p>}
              </div>
            </>
          ) : (
            <>
              {actions?.canReact && (
                <div
                  className={styles.quickReactions}
                  role="group"
                  aria-label="Quick reactions"
                >
                  {CHAT_QUICK_REACTIONS.map(emojiButton)}
                  <button
                    ref={more}
                    type="button"
                    className={styles.emojiAction}
                    aria-label="More emoji reactions"
                    onClick={() => setPicker(true)}
                  >
                    <Plus aria-hidden="true" size={20} />
                  </button>
                </div>
              )}
              {actions?.onReply && (
                <button
                  ref={!actions.canReact ? first : undefined}
                  className={styles.messageAction}
                  type="button"
                  onClick={() => choose(actions.onReply!)}
                >
                  <Reply aria-hidden="true" size={18} />
                  Reply
                </button>
              )}
              {actions?.onReport && (
                <button
                  ref={
                    !actions.canReact && !actions.onReply ? first : undefined
                  }
                  className={styles.messageAction}
                  type="button"
                  onClick={() => choose(actions.onReport!)}
                >
                  <Flag aria-hidden="true" size={18} />
                  Report message
                </button>
              )}
              {actions?.onDelete && (
                <button
                  ref={
                    !actions.canReact && !actions.onReply && !actions.onReport
                      ? first
                      : undefined
                  }
                  className={styles.messageAction}
                  type="button"
                  onClick={() => choose(actions.onDelete!)}
                >
                  <Trash2 aria-hidden="true" size={18} />
                  Delete message
                </button>
              )}
              <Dialog.Close
                className={styles.accessibleMessageActions}
                tabIndex={-1}
              >
                Close message actions
              </Dialog.Close>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
