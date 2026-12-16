-- Retry of 0035 (2026-12-15, same night): the two real waiting
-- submissions (Dreadlock astronaut -> Unstoppable Force, JestyrAI ->
-- No Act in the Ink, host 1) were still 'queued' and invisible after
-- 0035 deployed. 0035's guards could skip a row permanently — a live
-- session at boot, or a same track+submitter queue item marked played
-- (Auto DJ marking a submission played does not settle the offline
-- row; settleSessionSubmissions deletes played rows, so any row still
-- 'queued' with no live session is by definition unsettled).
-- Flip every such row back to waiting, no exclusions. getPlatform
-- also derives this state, so the list is correct even before/without
-- this backfill.
UPDATE `offline_submissions`
SET `status` = 'pending'
WHERE `status` = 'queued'
  AND NOT EXISTS (
    SELECT 1 FROM `live_sessions`
    WHERE `live_sessions`.`host_artist_id` = `offline_submissions`.`host_artist_id`
      AND `live_sessions`.`status` = 'live'
  );
