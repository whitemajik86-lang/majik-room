ALTER TABLE `tips` ADD COLUMN `platform_fee_cents` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `tips` ADD COLUMN `artist_share_cents` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `tips` SET `platform_fee_cents` = CAST(ROUND(`amount_cents` * 0.1) AS INTEGER), `artist_share_cents` = `amount_cents` - CAST(ROUND(`amount_cents` * 0.1) AS INTEGER) WHERE `amount_cents` > 0;
