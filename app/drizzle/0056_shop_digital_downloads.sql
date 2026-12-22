-- Digital downloads in the shop (White, 2026-12-21): a third product
-- kind beside track and merch. The seller uploads one file (ZIP, PDF
-- or TXT) at listing time; its blob key rides on the product row and
-- is NEVER handed out in the payload — a buyer gets the file's URL
-- only from getShopDownload, after a paid order in their name exists.
ALTER TABLE `shop_products` ADD COLUMN `file_blob_key` text;
