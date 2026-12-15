-- Auto-translate cache (White's order, 2026-12-15): one row per message
-- (live chat, DM, or comment) per target language, so polling clients
-- never re-ask a translation provider for the same message.
-- `translated_body` NULL = already in the target language (or nothing to
-- translate); the original shows untouched.
CREATE TABLE `message_translations` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `kind` text NOT NULL,
  `message_id` integer NOT NULL,
  `target_lang` text NOT NULL,
  `source_lang` text,
  `translated_body` text,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `message_translations_unique_idx` ON `message_translations` (`kind`, `message_id`, `target_lang`);
