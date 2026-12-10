CREATE TABLE `live_listeners` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`listener_key` text NOT NULL,
	`last_seen_at` integer NOT NULL
);
