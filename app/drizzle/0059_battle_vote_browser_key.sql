-- Battle one-vote rule + human box (White, 2026-12-28): every battle
-- vote now also records the per-browser id, signed in or not, so one
-- person gets exactly one vote per matchup — host, artist, listener or
-- guest — and signing out or in on the same browser can't buy a second
-- one. Rows written before this column carry '' and keep matching on
-- voter_key alone, exactly as they did.
ALTER TABLE `battle_votes` ADD COLUMN `browser_key` text DEFAULT '' NOT NULL;
