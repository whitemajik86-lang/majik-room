ALTER TABLE artists ADD COLUMN is_host INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE artists ADD COLUMN station_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE host_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id INTEGER NOT NULL,
  subscriber_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  station_name TEXT NOT NULL DEFAULT '',
  plan_name TEXT NOT NULL DEFAULT 'Host',
  price_cents INTEGER NOT NULL DEFAULT 299,
  status TEXT NOT NULL DEFAULT 'pending_stripe',
  created_at INTEGER NOT NULL
);
