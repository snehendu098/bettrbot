CREATE TABLE users (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    privy_did   text NOT NULL UNIQUE,
    x_user_id   text NOT NULL UNIQUE,
    x_username  text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE wallets (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chain               text NOT NULL DEFAULT 'solana' CHECK (chain = 'solana'),
    privy_wallet_id     text NOT NULL UNIQUE,
    address             text NOT NULL UNIQUE,
    bot_signer_enabled  boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, chain)
);

CREATE TABLE trading_rules (
    user_id            uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enabled            boolean NOT NULL DEFAULT false,
    max_sol_per_trade  numeric(20, 9) NOT NULL DEFAULT 0.1 CHECK (max_sol_per_trade > 0),
    max_sol_per_day    numeric(20, 9) NOT NULL DEFAULT 1 CHECK (max_sol_per_day > 0),
    allowed_mints      text[] NOT NULL DEFAULT '{}',
    privy_policy_id    text,
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CHECK (max_sol_per_trade <= max_sol_per_day)
);

CREATE TYPE post_status AS ENUM ('received', 'processing', 'executed', 'rejected', 'failed');

CREATE TABLE posts (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tweet_id    text NOT NULL UNIQUE,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text        text NOT NULL,
    tweeted_at  timestamptz,
    status      post_status NOT NULL DEFAULT 'received',
    error       text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX posts_user_created_idx ON posts (user_id, created_at DESC);
CREATE INDEX posts_received_idx ON posts (created_at) WHERE status = 'received';

CREATE TABLE bot_state (
    key         text PRIMARY KEY,
    value       text NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now()
);
