-- Migration: 0084_expanded_chat_reactions
-- Purpose: Allow the curated message reaction palette in both DMs and groups.
-- Ticket: N/A
-- Reversible: Partial
-- Dependencies: 0079_chat_reactions
-- Data Migration: None; existing reactions remain valid.
-- Rollback: Remove reactions outside the original six, then restore the
-- social_chat_reactions_emoji CHECK constraint from 0079_chat_reactions.
ALTER TABLE "social_chat_reactions"
  DROP CONSTRAINT "social_chat_reactions_emoji";
--> statement-breakpoint
ALTER TABLE "social_chat_reactions"
  ADD CONSTRAINT "social_chat_reactions_emoji" CHECK ("emoji" IN (
    '😀', '😃', '😊', '🥰', '😍', '🤩', '😂', '🤣', '🥹', '🥲',
    '😎', '🤔', '😮', '😢', '😭', '😅', '🙃', '🫠', '😴', '🤯', '🥳',
    '👍', '👎', '👏', '🙌', '🙏', '🤝', '🫶', '💪', '👋', '👌',
    '✌️', '🤞', '🤙', '🤟',
    '❤️', '🧡', '💛', '💚', '💙', '💜', '🤍', '🖤', '💔', '💕',
    '💖', '💯', '💌', '💫',
    '🎉', '🎊', '🔥', '✨', '🌟', '🎂', '🎈', '🎁', '🏆', '☕',
    '🍻', '🥂', '🍕', '🌴', '🌞', '🌈', '🐶', '🐱', '👀', '✅', '🚀'
  ));
