-- House Blog (White, 2027-01-01): inside an open house, the host
-- keeps a blog — their own posts on their own wall. Members (and
-- the host and the founder, the same houseAccess rule as the
-- chatroom) comment on the posts and love or dislike them: one
-- reaction per person per post, tapping the same one again takes
-- it back, tapping the other one switches it — the reactToTrack
-- rule. Nobody outside the house ever sees a post, a comment or a
-- count. The host dresses the blog separately from the house:
-- blog_title is the heading over the blog, blog_accent paints it
-- (a Pimp My Room swatch hex), both on the artist row.
-- house_posts: one row per blog post, host-authored only.
-- house_post_comments: one row per comment; a signed-in commenter
-- carries their artist id, a listener member carries only the
-- name they joined under.
-- house_post_reactions: one row per reaction, kind 'love' or
-- 'dislike'; the unique indexes keep one reaction per person per
-- post on each identity leg, like house_members.
-- The founder's own house opens with this migration (White's
-- order, 2027-01-01: "I as the founder want my house open") — the
-- $3 door fee runs through his own link, so there is nothing for
-- him to pay himself; the door simply stands open.
ALTER TABLE `artists` ADD COLUMN `blog_accent` text;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `blog_title` text;
--> statement-breakpoint
CREATE TABLE `house_posts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`house_artist_id` integer NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `house_post_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer NOT NULL,
	`author_artist_id` integer,
	`author_name` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `house_post_reactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`post_id` integer NOT NULL,
	`reactor_artist_id` integer,
	`reactor_name` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'love' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `house_post_reactions_artist_unique` ON `house_post_reactions` (`post_id`,`reactor_artist_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `house_post_reactions_name_unique` ON `house_post_reactions` (`post_id`,`reactor_name`);
--> statement-breakpoint
UPDATE `artists` SET `house_open` = 1 WHERE `is_founder` = 1;
