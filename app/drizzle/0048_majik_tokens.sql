-- Majik Tokens (White, 2026-12-20): the platform's own tipping
-- tokens — bought in packs (100 for $5, 200 for $10, 400 for $20;
-- 5¢ a token, flat, no bonuses), tipped in one tap during live
-- shows and on profiles, and redeemed by the artist at 4¢ a token
-- (the token split is 80/20; money tips/boosts/shop stay 90/10).
-- Tokens are their own thing — separate from hosting and separate
-- from the Reel Shelf — and their own balance until redemption.
--
-- One ledger table carries every movement, and every balance on
-- the site is a sum over it:
--   kind 'purchase'   — a pack the Stripe webhook confirmed paid
--                       (user_id = buyer; amount = tokens credited;
--                       amount_cents = the pack price). Written ONLY
--                       by the webhook — an abandoned checkout
--                       credits nothing.
--   kind 'tip'        — one tip: user_id = tipper (debit),
--                       artist_id = receiver (credit), amount =
--                       tokens. A single row is the whole movement,
--                       so a tip can never half-land. A receiver's
--                       tipped tokens are PENDING until 3 days
--                       after the tip, then AVAILABLE — computed
--                       from created_at at read time, no cron.
--   kind 'redemption' — an artist turning AVAILABLE tokens into
--                       earnings: artist_id = redeemer, amount =
--                       tokens, amount_cents = tokens × 4¢. The row
--                       joins the same owed pool as paid tips /
--                       boosts / shop shares and is claimed by a
--                       cash-out through payout_id — no second
--                       payout rail.
--   kind 'reversal'   — a refunded pack purchase claws back what
--                       is still unspent: user_id = buyer, amount =
--                       tokens removed (never more than the buyer's
--                       balance at refund time).
-- Tokens never expire. There is no faucet: purchases are the only
-- way in.
--
-- Guest wallets: a guest (no account) buys and tips under the same
-- per-browser identity guest voting uses — guest_key holds the
-- caller's anon identity ('anon:<browser id>') and user_id stays
-- NULL. When that browser signs up or logs in, the merge re-keys
-- the guest rows to the account (user_id set, guest_key cleared) —
-- the same rows, so the ledger history is preserved and balances
-- simply sum. Receiving tips and cashing out stay member-only:
-- artists and hosts are members by definition.
CREATE TABLE `token_ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`user_id` integer,
	`guest_key` text,
	`user_name` text DEFAULT '' NOT NULL,
	`artist_id` integer,
	`amount` integer NOT NULL,
	`amount_cents` integer DEFAULT 0 NOT NULL,
	`payout_id` integer,
	`stripe_session_id` text,
	`stripe_payment_intent_id` text,
	`created_at` integer NOT NULL
);
