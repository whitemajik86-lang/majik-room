-- Host Premium free pass (White, 2026-12-30): Enchanted Taurus Girl
-- (artist 14) and Mountain Raised Outlaw (artist 9) — the two artists
-- left out of the two-week trial in 0063 — get Host Premium free with
-- NO END DATE. White's words: "No end date — free pass stands." The
-- pass rides the founder-gift rails: a founder_grants row of kind
-- 'host_premium' folds into the premium reads as the plan being ON
-- while now < ends_at and revoked_at is null, so ends_at carries the
-- standing-pass sentinel 4102444800000 (2100-01-01) — no real expiry,
-- and White can still take the pass back any time with the gift
-- door's Take back. The premium drop lands exactly once per gift
-- (premium_grants ledger row keyed 'gift:<grant id>', +5 free boosts,
-- 1 reel spot credit), plus the gratitude note in the recipient's
-- bell. A Host Premium pass also turns hosting ON the way every
-- hosting door does — badge, offline submissions, a primary station
-- row — and stamps the once-ever 5 free host boosts for anyone who
-- never got them. Steps 2–5 key on this migration's own grants via
-- the sentinel ends_at plus a 24h recency window, the same way 0063
-- keyed on its 14-day span, so app-granted gifts are never touched.
-- The whole grant insert no-ops if the founder's user row can't be
-- found (the founder subquery feeds a CROSS JOIN), so a scratch/seed
-- database without users still migrates cleanly; an id whose artist
-- row is gone is likewise skipped.
INSERT INTO `founder_grants` (`artist_id`, `granted_by_user_id`, `kind`, `starts_at`, `ends_at`, `revoked_at`, `created_at`)
SELECT d.`artist_id`, d.`founder_id`, 'host_premium', d.`now_ms`, 4102444800000, NULL, d.`now_ms`
FROM (
	SELECT r.`artist_id` AS `artist_id`, f.`founder_id` AS `founder_id`, t.`now_ms` AS `now_ms`
	FROM (SELECT CAST(strftime('%s', 'now') AS INTEGER) * 1000 AS `now_ms`) t
	CROSS JOIN (
		SELECT u.`id` AS `founder_id`
		FROM `users` u
		JOIN `artists` fa ON fa.`id` = u.`artist_id`
		WHERE fa.`is_founder` = 1
		ORDER BY u.`id`
		LIMIT 1
	) f
	CROSS JOIN (
		SELECT 9 AS `artist_id`
		UNION ALL SELECT 14
	) r
) d
WHERE EXISTS (
		SELECT 1 FROM `artists` a
		WHERE a.`id` = d.`artist_id`
	)
	AND NOT EXISTS (
	SELECT 1 FROM `founder_grants` fg
	WHERE fg.`artist_id` = d.`artist_id`
		AND fg.`kind` = 'host_premium'
		AND fg.`revoked_at` IS NULL
		AND fg.`ends_at` > d.`now_ms`
);
--> statement-breakpoint
INSERT INTO `premium_grants` (`subscription_id`, `artist_id`, `kind`, `stripe_invoice_id`, `boosts_granted`, `spot_credits_granted`, `created_at`)
SELECT 0, fg.`artist_id`, 'host_premium', 'gift:' || fg.`id`, 5, 1, fg.`created_at`
FROM `founder_grants` fg
WHERE fg.`kind` = 'host_premium'
	AND fg.`revoked_at` IS NULL
	AND fg.`ends_at` = 4102444800000
	AND fg.`starts_at` >= CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 86400000
	AND NOT EXISTS (
		SELECT 1 FROM `premium_grants` pg
		WHERE pg.`stripe_invoice_id` = 'gift:' || fg.`id`
	);
--> statement-breakpoint
UPDATE `artists`
SET `free_boosts_balance` = `free_boosts_balance` + 5
WHERE `id` IN (
	SELECT fg.`artist_id`
	FROM `founder_grants` fg
	WHERE fg.`kind` = 'host_premium'
		AND fg.`revoked_at` IS NULL
		AND fg.`ends_at` = 4102444800000
		AND fg.`starts_at` >= CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 86400000
);
--> statement-breakpoint
INSERT INTO `premium_spot_credits` (`artist_id`, `kind`, `grant_id`, `used_spot_id`, `created_at`)
SELECT pg.`artist_id`, 'host_premium', pg.`id`, NULL, pg.`created_at`
FROM `premium_grants` pg
JOIN `founder_grants` fg ON pg.`stripe_invoice_id` = 'gift:' || fg.`id`
WHERE fg.`kind` = 'host_premium'
	AND fg.`revoked_at` IS NULL
	AND fg.`ends_at` = 4102444800000
	AND fg.`starts_at` >= CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 86400000
	AND NOT EXISTS (
		SELECT 1 FROM `premium_spot_credits` psc
		WHERE psc.`grant_id` = pg.`id`
	);
--> statement-breakpoint
UPDATE `artists`
SET `is_host` = 1, `accept_offline_submissions` = 1
WHERE `id` IN (9, 14);
--> statement-breakpoint
INSERT INTO `stations` (`host_artist_id`, `name`, `slug`, `is_primary`, `created_at`)
SELECT a.`id`, COALESCE(a.`station_name`, ''), NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM `artists` a
WHERE a.`id` IN (9, 14)
	AND NOT EXISTS (
		SELECT 1 FROM `stations` s
		WHERE s.`host_artist_id` = a.`id`
			AND s.`is_primary` = 1
	);
--> statement-breakpoint
UPDATE `artists`
SET `free_boosts_balance` = `free_boosts_balance` + 5, `free_boosts_granted` = 1
WHERE `id` IN (9, 14)
	AND `free_boosts_granted` = 0;
--> statement-breakpoint
INSERT INTO `notifications` (`artist_id`, `kind`, `body`, `created_at`, `read_at`)
SELECT
	fg.`artist_id`,
	'founder_gift',
	'Thank you for being part of The Majik Room. White Majik has given you Host Premium free — a standing pass with no end date. It''s on now.',
	fg.`created_at`,
	NULL
FROM `founder_grants` fg
WHERE fg.`kind` = 'host_premium'
	AND fg.`revoked_at` IS NULL
	AND fg.`ends_at` = 4102444800000
	AND fg.`starts_at` >= CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 86400000
	AND NOT EXISTS (
		SELECT 1 FROM `notifications` n
		WHERE n.`artist_id` = fg.`artist_id`
			AND n.`kind` = 'founder_gift'
			AND n.`body` = 'Thank you for being part of The Majik Room. White Majik has given you Host Premium free — a standing pass with no end date. It''s on now.'
	);
