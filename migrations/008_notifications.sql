-- 28 Nov 2026: the bell in the top bar (HR and CEO). "Mark all as read" sets this time; items before
-- it, or on reviews opened after the item, are no longer new.
ALTER TABLE users ADD COLUMN notif_seen_at TIMESTAMPTZ;
