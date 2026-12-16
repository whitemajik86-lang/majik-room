-- Self-follows ("Willow now follows Willow", 2026-12-15) are not real
-- followers. Delete rows where the follower name is the artist's own
-- name, or the display name of the account that owns the profile.
-- followArtist now rejects creating them and getPlatform filters any
-- that remain, so this is a one-time cleanup of legacy rows.
DELETE FROM `follows`
WHERE EXISTS (
  SELECT 1 FROM `artists`
  WHERE `artists`.`id` = `follows`.`artist_id`
    AND lower(trim(`artists`.`name`)) = lower(trim(`follows`.`follower_name`))
);
--> statement-breakpoint
DELETE FROM `follows`
WHERE EXISTS (
  SELECT 1 FROM `users`
  WHERE `users`.`artist_id` = `follows`.`artist_id`
    AND lower(trim(`users`.`display_name`)) = lower(trim(`follows`.`follower_name`))
);
