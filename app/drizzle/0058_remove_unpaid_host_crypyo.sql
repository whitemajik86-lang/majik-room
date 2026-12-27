-- Take CRYPYO QUEEN's unpaid host off (White, 2026-12-27): she picked
-- up the host badge in the window before Stripe billing was live, when
-- becomeHost stamped isHost on a "pending_stripe" row, and she never
-- paid. Back to a basic artist until she pays: her unpaid host rows are
-- cancelled, the badge and station name come off, and her station is
-- deleted — if she ever pays, becomeHost builds it all back.
-- Scoped to artist 13 and to rows with NO Stripe subscription behind
-- them: a paid row is never touched by this migration.
UPDATE `host_subscriptions` SET `status` = 'cancelled'
WHERE `artist_id` = 13 AND `status` != 'cancelled' AND `stripe_subscription_id` IS NULL;--> statement-breakpoint
UPDATE `artists` SET `is_host` = 0, `station_name` = ''
WHERE `id` = 13 AND `is_founder` = 0;--> statement-breakpoint
DELETE FROM `stations` WHERE `host_artist_id` = 13;
