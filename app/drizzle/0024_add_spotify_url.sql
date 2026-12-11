-- White's order (2026-12-10): every artist can put their Spotify link on
-- their profile. `spotify_url` is blank by default; the owner sets it from
-- Edit profile (updateArtist). White Majik's own link is set here for the
-- founder profile, so his Spotify button opens his artist page.
ALTER TABLE `artists` ADD COLUMN `spotify_url` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE `artists` SET `spotify_url` = 'https://open.spotify.com/artist/536T82lawYYbF6q3UnGvoF' WHERE `is_founder` = 1 AND `spotify_url` = '';
