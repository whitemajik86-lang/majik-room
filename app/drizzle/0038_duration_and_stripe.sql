-- Song length for the server Auto DJ timer, plus Stripe reconciliation
-- columns. Money rows default to 'ledger' (recorded, never charged);
-- the Stripe webhook flips them to 'paid' / 'refunded' once keys exist.
ALTER TABLE `tracks` ADD COLUMN `duration_sec` integer;
--> statement-breakpoint
ALTER TABLE `tips` ADD COLUMN `payment_status` text NOT NULL DEFAULT 'ledger';
--> statement-breakpoint
ALTER TABLE `tips` ADD COLUMN `stripe_session_id` text;
--> statement-breakpoint
ALTER TABLE `tips` ADD COLUMN `stripe_payment_intent_id` text;
--> statement-breakpoint
ALTER TABLE `boosts` ADD COLUMN `payment_status` text NOT NULL DEFAULT 'ledger';
--> statement-breakpoint
ALTER TABLE `boosts` ADD COLUMN `stripe_session_id` text;
--> statement-breakpoint
ALTER TABLE `boosts` ADD COLUMN `stripe_payment_intent_id` text;
--> statement-breakpoint
ALTER TABLE `shop_orders` ADD COLUMN `payment_status` text NOT NULL DEFAULT 'ledger';
--> statement-breakpoint
ALTER TABLE `shop_orders` ADD COLUMN `stripe_session_id` text;
--> statement-breakpoint
ALTER TABLE `shop_orders` ADD COLUMN `stripe_payment_intent_id` text;
--> statement-breakpoint
ALTER TABLE `host_subscriptions` ADD COLUMN `stripe_customer_id` text;
--> statement-breakpoint
ALTER TABLE `host_subscriptions` ADD COLUMN `stripe_subscription_id` text;
--> statement-breakpoint
ALTER TABLE `host_subscriptions` ADD COLUMN `stripe_session_id` text;
