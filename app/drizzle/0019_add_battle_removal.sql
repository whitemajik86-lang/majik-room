ALTER TABLE `tracks` ADD COLUMN `battle_opt_out` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `battle_results` ADD COLUMN `outcome` text DEFAULT 'win' NOT NULL;
