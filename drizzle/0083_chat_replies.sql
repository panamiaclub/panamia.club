-- Migration: 0083_chat_replies
-- Purpose: ID-only quoted replies within native group chats; DMs reuse in_reply_to_id.
-- Ticket: N/A
-- Reversible: Yes; ALTER TABLE social_group_chat_messages DROP COLUMN reply_to_id.
--
-- Deliberately retain a dangling ID after original-message removal so readers can
-- show an unavailable quote without preserving the original sender or content.
ALTER TABLE "social_group_chat_messages" ADD COLUMN "reply_to_id" text;
