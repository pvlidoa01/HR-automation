-- 28 Nov 2026: opening an item from the bell marks it read straight away (and older items on the
-- same review), without touching the "new" markers inside the review's own discussion panel.
CREATE TABLE notification_reads (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  review_id   INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  read_up_to  TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, review_id)
);
