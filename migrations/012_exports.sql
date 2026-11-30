-- Every Excel export HR downloads is recorded (the file contains HR action points).
CREATE TABLE exports (
  id         SERIAL PRIMARY KEY,
  cycle_id   INT REFERENCES cycles(id) ON DELETE SET NULL,
  cycle_name TEXT NOT NULL,
  user_id    INT REFERENCES users(id) ON DELETE SET NULL,
  rows       INT NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX exports_at_idx ON exports (at DESC);
