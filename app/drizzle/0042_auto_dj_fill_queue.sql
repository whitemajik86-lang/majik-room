-- Auto DJ queue fill option for hosts (White, 2026-12-18): hosts choose
-- whether Auto DJ refills their queue from every song on the platform
-- when it runs dry. On by default, so nothing changes for hosts already
-- on the platform. The founder's station always fills — his Auto DJ
-- stays the way it is.
ALTER TABLE `artists` ADD COLUMN `auto_dj_fill_queue` integer DEFAULT 1 NOT NULL;
