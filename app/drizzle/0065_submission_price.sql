-- Host submission price (White, 2026-12-31): a host can charge for
-- submissions to their station, or keep submissions free. The price
-- lives on the artist row in cents; 0 = free. The money never runs
-- through the site — the submitter pays through the host's own pay
-- link (pay_url) and confirms, the same door model as tips, boosts
-- and spotlights.
ALTER TABLE `artists` ADD COLUMN `submission_price_cents` integer DEFAULT 0 NOT NULL;
