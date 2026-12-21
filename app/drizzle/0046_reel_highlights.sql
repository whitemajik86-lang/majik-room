-- Front-Page Highlight (White, 2026-12-20): a Reel Shelf member
-- rents the front page for 24 hours to crown one of their own reels
-- — $7 one-time through Stripe Checkout, paid to the house with no
-- split (the front page is White's). Rentals run as a line: one at
-- a time in the order paid, each a full 24 hours, the next starting
-- automatically when the current one's day ends. The windows are
-- chained from payment order at read time (starts_at/ends_at are
-- the settled chain), so no timer has to fire for the roll-over to
-- be true. A rental whose reel is deleted or whose shelf lapses
-- before its day is shown settles to 'skipped' — it loses its place
-- and no refund is automatic (White decides refunds by hand).
-- payment_status mirrors the other one-time money tables: 'ledger'
-- (recorded, never charged — Stripe off), 'paid' (webhook-confirmed),
-- 'refunded' (charge refunded; drops out of the line).
CREATE TABLE `reel_highlights` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`reel_id` integer NOT NULL,
	`buyer_name` text DEFAULT '' NOT NULL,
	`amount_cents` integer DEFAULT 700 NOT NULL,
	`payment_status` text DEFAULT 'ledger' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`stripe_session_id` text,
	`stripe_payment_intent_id` text,
	`starts_at` integer,
	`ends_at` integer,
	`created_at` integer NOT NULL
);
