-- Submissions stranded at status 'queued' with no live session
-- (2026-12-15 detailed check: 2 waiting submissions invisible in
-- every list). Ending a show used to leave unplayed submissions
-- 'queued' forever; settleSessionSubmissions now returns them to
-- 'pending' and deletes played rows. This one-time backfill returns
-- legacy stranded rows to waiting — except any track+submitter that
-- already shows as PLAYED in one of the host's session queues, so a
-- kept promise is never resurrected as still-waiting.
UPDATE `offline_submissions`
SET `status` = 'pending'
WHERE `status` = 'queued'
  AND NOT EXISTS (
    SELECT 1 FROM `live_sessions`
    WHERE `live_sessions`.`host_artist_id` = `offline_submissions`.`host_artist_id`
      AND `live_sessions`.`status` = 'live'
  )
  AND NOT EXISTS (
    SELECT 1 FROM `live_queue_items`
    JOIN `live_sessions` ON `live_sessions`.`id` = `live_queue_items`.`session_id`
    WHERE `live_sessions`.`host_artist_id` = `offline_submissions`.`host_artist_id`
      AND `live_queue_items`.`track_id` = `offline_submissions`.`track_id`
      AND `live_queue_items`.`is_submission` = 1
      AND `live_queue_items`.`played` = 1
      AND `live_queue_items`.`submitted_by` = `offline_submissions`.`submitted_by`
  );
