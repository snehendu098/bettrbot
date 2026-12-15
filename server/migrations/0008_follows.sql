-- Wallets a user watches in the app (watch list only; nothing is traded automatically).
CREATE TABLE followed_wallets (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    address    text NOT NULL,
    label      text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, address)
);
