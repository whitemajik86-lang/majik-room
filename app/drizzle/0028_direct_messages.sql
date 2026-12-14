-- Artist-to-artist direct messages (White's order, 2026-12-14): private
-- one-on-one messages between two artist profiles. Only the two
-- participants can ever read a thread — the founder gets no special
-- access, and message content never rides the public platform payload.
-- `read_at` stays null until the recipient opens the thread.
CREATE TABLE `direct_messages` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `sender_artist_id` integer NOT NULL,
  `recipient_artist_id` integer NOT NULL,
  `body` text NOT NULL,
  `created_at` integer NOT NULL,
  `read_at` integer
);
--> statement-breakpoint
CREATE INDEX `direct_messages_conversation_idx` ON `direct_messages` (`sender_artist_id`, `recipient_artist_id`, `id`);
--> statement-breakpoint
CREATE INDEX `direct_messages_recipient_idx` ON `direct_messages` (`recipient_artist_id`, `read_at`);
