-- Two-week Artist Premium trial (White, 2026-12-30): every artist
-- currently on the platform gets Artist Premium free for two weeks —
-- everyone except the founder (artist 1), Enchanted Taurus Girl
-- (artist 14), and Mountain Raised Outlaw (artist 9). The grant rides
-- the founder-gift rails: a founder_grants row of kind
-- 'artist_premium' folds into the premium reads as the plan being ON
-- while now < ends_at and revoked_at is null, and the premium drop
-- lands exactly once per gift (premium_grants ledger row keyed
-- 'gift:<grant id>', +5 free boosts, 1 reel spot credit), plus the
-- gratitude note in the recipient's bell. When the two weeks end,
-- continuing is the artist's choice: Artist at $10 a month or Host
-- at $20 a month — no plan means their time on the platform ends.
-- The whole insert no-ops if the founder's user row can't be found
-- (the founder subquery feeds a CROSS JOIN), so a scratch/seed
-- database without users still migrates cleanly; an id whose artist
-- row is gone is likewise skipped.
INSERT INTO `founder_grants` (`artist_id`, `granted_by_user_id`, `kind`, `starts_at`, `ends_at`, `revoked_at`, `created_at`)
SELECT d.`artist_id`, d.`founder_id`, 'artist_premium', d.`now_ms`, d.`now_ms` + 1209600000, NULL, d.`now_ms`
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
		SELECT 2 AS `artist_id`
		UNION ALL SELECT 3
		UNION ALL SELECT 4
		UNION ALL SELECT 5
		UNION ALL SELECT 6
		UNION ALL SELECT 7
		UNION ALL SELECT 8
		UNION ALL SELECT 10
		UNION ALL SELECT 12
		UNION ALL SELECT 13
		UNION ALL SELECT 15
		UNION ALL SELECT 16
		UNION ALL SELECT 17
		UNION ALL SELECT 18
		UNION ALL SELECT 19
		UNION ALL SELECT 20
	) r
) d
WHERE EXISTS (
		SELECT 1 FROM `artists` a
		WHERE a.`id` = d.`artist_id`
	)
	AND NOT EXISTS (
	SELECT 1 FROM `founder_grants` fg
	WHERE fg.`artist_id` = d.`artist_id`
		AND fg.`kind` = 'artist_premium'
		AND fg.`revoked_at` IS NULL
		AND fg.`ends_at` > d.`now_ms`
);
--> statement-breakpoint
INSERT INTO `premium_grants` (`subscription_id`, `artist_id`, `kind`, `stripe_invoice_id`, `boosts_granted`, `spot_credits_granted`, `created_at`)
SELECT 0, fg.`artist_id`, 'artist_premium', 'gift:' || fg.`id`, 5, 1, fg.`created_at`
FROM `founder_grants` fg
WHERE fg.`kind` = 'artist_premium'
	AND fg.`revoked_at` IS NULL
	AND fg.`ends_at` - fg.`starts_at` = 1209600000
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
	WHERE fg.`kind` = 'artist_premium'
		AND fg.`revoked_at` IS NULL
		AND fg.`ends_at` - fg.`starts_at` = 1209600000
		AND fg.`starts_at` >= CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 86400000
);
--> statement-breakpoint
INSERT INTO `premium_spot_credits` (`artist_id`, `kind`, `grant_id`, `used_spot_id`, `created_at`)
SELECT pg.`artist_id`, 'artist_premium', pg.`id`, NULL, pg.`created_at`
FROM `premium_grants` pg
JOIN `founder_grants` fg ON pg.`stripe_invoice_id` = 'gift:' || fg.`id`
WHERE fg.`kind` = 'artist_premium'
	AND fg.`revoked_at` IS NULL
	AND fg.`ends_at` - fg.`starts_at` = 1209600000
	AND fg.`starts_at` >= CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 86400000
	AND NOT EXISTS (
		SELECT 1 FROM `premium_spot_credits` psc
		WHERE psc.`grant_id` = pg.`id`
	);
--> statement-breakpoint
INSERT INTO `notifications` (`artist_id`, `kind`, `body`, `created_at`, `read_at`)
SELECT
	fg.`artist_id`,
	'founder_gift',
	'Thank you for being part of The Majik Room. White Majik has given you Artist Premium free for two weeks — it''s on now, until '
		|| CASE CAST(strftime('%m', fg.`ends_at` / 1000, 'unixepoch', '-6 hours') AS INTEGER)
			WHEN 1 THEN 'January'
			WHEN 2 THEN 'February'
			WHEN 3 THEN 'March'
			WHEN 4 THEN 'April'
			WHEN 5 THEN 'May'
			WHEN 6 THEN 'June'
			WHEN 7 THEN 'July'
			WHEN 8 THEN 'August'
			WHEN 9 THEN 'September'
			WHEN 10 THEN 'October'
			WHEN 11 THEN 'November'
			WHEN 12 THEN 'December'
		END
		|| ' '
		|| CAST(strftime('%d', fg.`ends_at` / 1000, 'unixepoch', '-6 hours') AS INTEGER)
		|| ', '
		|| strftime('%Y', fg.`ends_at` / 1000, 'unixepoch', '-6 hours')
		|| '. When the two weeks end, continuing on the platform is your choice: Artist at $10 a month, or Host at $20 a month. If neither is chosen, your time on the platform ends with the trial — no charge either way.',
	fg.`created_at`,
	NULL
FROM `founder_grants` fg
WHERE fg.`kind` = 'artist_premium'
	AND fg.`revoked_at` IS NULL
	AND fg.`ends_at` - fg.`starts_at` = 1209600000
	AND fg.`starts_at` >= CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 86400000
	AND NOT EXISTS (
		SELECT 1 FROM `notifications` n
		WHERE n.`artist_id` = fg.`artist_id`
			AND n.`kind` = 'founder_gift'
			AND n.`created_at` = fg.`created_at`
	);
