-- Up Migration
-- A product sells as single bottles plus ONE of pack or crate. Where both exist, the crate is kept.
DELETE FROM product_units p WHERE kind = 'pack'
  AND EXISTS (SELECT 1 FROM product_units c WHERE c.product_id = p.product_id AND c.kind = 'crate');
ALTER TABLE product_units DROP CONSTRAINT product_units_kind_check;
UPDATE product_units SET kind = 'bulk' WHERE kind IN ('pack','crate');
ALTER TABLE product_units ADD CONSTRAINT product_units_kind_check CHECK (kind IN ('single','bulk'));

-- Down Migration
ALTER TABLE product_units DROP CONSTRAINT product_units_kind_check;
UPDATE product_units SET kind = CASE WHEN name ILIKE 'pack%' THEN 'pack' ELSE 'crate' END WHERE kind = 'bulk';
ALTER TABLE product_units ADD CONSTRAINT product_units_kind_check CHECK (kind IN ('single','pack','crate'));
