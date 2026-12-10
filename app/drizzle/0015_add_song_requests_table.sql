CREATE TABLE `song_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host_artist_id` integer NOT NULL,
	`session_id` integer,
	`track_id` integer,
	`requested_title` text DEFAULT '' NOT NULL,
	`requested_artist` text DEFAULT '' NOT NULL,
	`requester_name` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL
);
