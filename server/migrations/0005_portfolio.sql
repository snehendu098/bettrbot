-- Real portfolio value over time, recorded by the trader every 15 minutes.
CREATE TABLE portfolio_snapshots (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    at         timestamptz NOT NULL DEFAULT now(),
    value_usd  double precision NOT NULL,
    PRIMARY KEY (user_id, at)
);
