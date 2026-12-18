-- Stripe Connect payouts (White, 2026-12-18): artists connect ONE Stripe
-- Express account and cash out their 90% shares themselves. Charges stay
-- on the platform account (separate charges and transfers) — a payout is
-- a Transfer of the artist's unpaid 'paid' shares, claimed by payout_id
-- so a row can never be paid twice. Only 'paid' rows are real money;
-- 'ledger' and 'free' rows never pay out.
ALTER TABLE `artists` ADD COLUMN `stripe_connect_account_id` text;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `stripe_payouts_enabled` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `payouts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`amount_cents` integer NOT NULL,
	`stripe_transfer_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer
);
--> statement-breakpoint
ALTER TABLE `tips` ADD COLUMN `payout_id` integer;
--> statement-breakpoint
ALTER TABLE `boosts` ADD COLUMN `payout_id` integer;
--> statement-breakpoint
ALTER TABLE `shop_orders` ADD COLUMN `payout_id` integer;
