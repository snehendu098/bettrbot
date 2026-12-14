CREATE TYPE safety_preset AS ENUM ('strict', 'balanced', 'degen');
ALTER TABLE trading_rules ADD COLUMN preset safety_preset NOT NULL DEFAULT 'strict';

CREATE TYPE trade_side AS ENUM ('buy', 'sell');
CREATE TYPE trade_status AS ENUM ('pending', 'confirmed', 'failed');

CREATE TABLE trades (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id        uuid REFERENCES posts(id) ON DELETE SET NULL,
    side           trade_side NOT NULL,
    token_mint     text NOT NULL,
    token_symbol   text NOT NULL,
    provider       text NOT NULL,
    pool_address   text,
    pinned         boolean NOT NULL DEFAULT false,
    in_amount      numeric(40, 0) NOT NULL,
    out_amount     numeric(40, 0) NOT NULL,
    sol_lamports   bigint NOT NULL,
    sol_price_usd  numeric(20, 9) NOT NULL,
    fee_lamports   bigint NOT NULL,
    signature      text,
    status         trade_status NOT NULL DEFAULT 'pending',
    error          text,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX trades_user_created_idx ON trades (user_id, created_at DESC);
CREATE UNIQUE INDEX trades_post_idx ON trades (post_id) WHERE post_id IS NOT NULL;
