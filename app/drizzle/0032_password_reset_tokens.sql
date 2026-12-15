-- Forgot-password reset flow: one row per reset link issued. The link
-- carries a random token; only its sha256 is stored, so a database leak
-- never hands out a usable reset link. Tokens live one hour, are
-- single-use (`used_at` stamped on reset), and asking for a new link
-- invalidates every earlier unused token for that account.
CREATE TABLE `password_reset_tokens` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `user_id` integer NOT NULL,
  `token_hash` text NOT NULL,
  `expires_at` integer NOT NULL,
  `used_at` integer,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `password_reset_tokens_token_hash_unique` ON `password_reset_tokens` (`token_hash`);
