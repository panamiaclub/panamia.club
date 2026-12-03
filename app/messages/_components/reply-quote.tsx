import type { ChatReply } from '@/lib/chat';
import styles from '@/components/messages/workspace.module.css';

export function ReplyQuote({ reply }: { reply: ChatReply }) {
  return (
    <blockquote className={styles.replyQuote} aria-label="Quoted message">
      {reply.available ? (
        <>
          <strong>{reply.sender}</strong>
          <span>{reply.text}</span>
        </>
      ) : (
        <span>Original message unavailable</span>
      )}
    </blockquote>
  );
}
