-- Emails are sent one at a time from a queue, with retries when Microsoft asks the app to slow down.
ALTER TABLE email_outbox
  ADD COLUMN attempts    INT NOT NULL DEFAULT 0,
  ADD COLUMN next_try_at TIMESTAMPTZ,
  ADD COLUMN claimed_at  TIMESTAMPTZ;

CREATE INDEX email_outbox_pending_idx ON email_outbox (id) WHERE status = 'pending';
