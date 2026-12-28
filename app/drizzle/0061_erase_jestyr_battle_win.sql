-- Erase JestyrAI's battle win that didn't count, and restart that
-- battle from zero (White, 2026-12-28 — his call: "Erase the win +
-- restart that battle from zero"). The win: battle_results 3 /
-- battle_crowns 1 — "No Act in the Ink" (track 27) over "Breizh a
-- vevo" (track 33), 10–2 in the Other category, 2026-12-27. It is
-- JestyrAI's only win on the record. The crown and the result come
-- off (his crown badge and Battle Winner count derive from these
-- rows, so they clear on their own), every vote cast in that battle
-- goes with it, and the Other battle (id 4) restarts at round 1 with
-- the same two songs at zero — as if the matchup just stepped up.
-- Every statement is scoped to those exact rows; nothing else moves.
DELETE FROM `battle_crowns` WHERE `id` = 1 AND `winner_track_id` = 27 AND `genre` = 'Other';--> statement-breakpoint
DELETE FROM `battle_results` WHERE `id` = 3 AND `winner_track_id` = 27 AND `genre` = 'Other' AND `outcome` = 'win';--> statement-breakpoint
DELETE FROM `battle_votes` WHERE `battle_id` = 4;--> statement-breakpoint
UPDATE `battles` SET `champion_track_id` = 27, `challenger_track_id` = 33, `champion_votes` = 0, `challenger_votes` = 0, `round` = 1, `status` = 'active' WHERE `id` = 4 AND `genre` = 'Other';
