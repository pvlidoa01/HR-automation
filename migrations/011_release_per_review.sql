-- HR releases each review on its own (Daria, 30 Nov), instead of the whole cycle at once.
ALTER TABLE reviews
  ADD COLUMN released_at TIMESTAMPTZ,
  ADD COLUMN released_by INT REFERENCES users(id) ON DELETE SET NULL;

-- Cycles already released the old way: every review in them counts as released then.
UPDATE reviews r SET released_at = c.released_at
  FROM cycles c
 WHERE c.id = r.cycle_id AND c.status = 'released' AND r.released_at IS NULL;
