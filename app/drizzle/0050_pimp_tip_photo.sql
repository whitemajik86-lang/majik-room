-- Pimp My Room tip photo (White, 2026-12-21): one member-uploaded
-- photo on the PROFILE surface that shows where tips happen — at the
-- top of the artist's Tips tab and inside the visitor tip dialog.
-- Draft column only, like every other pimp piece; the confirmed
-- snapshot rides profile_live_json, and it renders only as part of a
-- confirmed profile setup while Artist Premium is active.
ALTER TABLE `pimp_rooms` ADD COLUMN `profile_tip_photo_key` text;
