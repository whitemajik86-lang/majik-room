ALTER TABLE `live_queue_items` ADD COLUMN `submitted_by` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `live_queue_items` ADD COLUMN `is_submission` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `live_chat_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`author_name` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
