-- Up Migration
ALTER TABLE product_units DROP CONSTRAINT product_units_kind_check;
UPDATE product_units SET kind = CASE WHEN name ILIKE 'pack%' THEN 'pack' ELSE 'crate' END,
  name = CASE WHEN name ILIKE 'pack%' THEN 'Pack' ELSE 'Crate' END WHERE kind = 'bulk';
ALTER TABLE product_units ADD CONSTRAINT product_units_kind_check CHECK (kind IN ('single','pack','crate'));
-- Lets a pack or crate be removed from a product.
GRANT DELETE ON product_units TO pos_app;

-- Down Migration
-- Keeps one bulk unit per product (the crate where there are both).
DELETE FROM product_units p WHERE kind = 'pack'
  AND EXISTS (SELECT 1 FROM product_units c WHERE c.product_id = p.product_id AND c.kind = 'crate');
ALTER TABLE product_units DROP CONSTRAINT product_units_kind_check;
UPDATE product_units SET kind = 'bulk' WHERE kind IN ('pack','crate');
ALTER TABLE product_units ADD CONSTRAINT product_units_kind_check CHECK (kind IN ('single','bulk'));
REVOKE DELETE ON product_units FROM pos_app;
