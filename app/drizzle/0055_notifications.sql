-- Notifications (White, 2026-12-21): the platform's one stored inbox.
-- The bell used to be computed only (live stations + the founder's
-- review queue), so nothing could be sent to an artist. A row is a
-- record of something that happened — first sender: the founder gift
-- tool, whose gratitude note lands here the moment a gift is granted.
-- Words are rendered at creation time; read_at stays null until the
-- artist opens the bell (markNotificationsRead).
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`kind` text DEFAULT 'founder_gift' NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	`read_at` integer
);
