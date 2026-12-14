CREATE TYPE perp_venue AS ENUM ('pacifica', 'phoenix');
CREATE TYPE venue_account_status AS ENUM ('pending', 'active');

-- One server-held, trade-only delegate key per user and venue, sealed with AES-256-GCM.
CREATE TABLE venue_accounts (
    user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    venue            perp_venue NOT NULL,
    delegate_pubkey  text NOT NULL,
    delegate_secret  bytea NOT NULL,
    status           venue_account_status NOT NULL DEFAULT 'pending',
    -- Exact message bytes handed to the wallet to sign (Phoenix register), checked on return.
    pending_message  bytea,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, venue)
);

CREATE TYPE perp_action AS ENUM ('open', 'close');
CREATE TYPE perp_side AS ENUM ('long', 'short');

CREATE TABLE perp_orders (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id        uuid REFERENCES posts(id) ON DELETE SET NULL,
    venue          perp_venue NOT NULL,
    symbol         text NOT NULL,
    action         perp_action NOT NULL,
    side           perp_side NOT NULL,
    size           numeric(30, 10) NOT NULL,
    leverage       integer NOT NULL,
    margin_usd     numeric(20, 6) NOT NULL,
    mark_price     numeric(30, 10) NOT NULL,
    fill_price     numeric(30, 10),
    sol_lamports   bigint NOT NULL,
    venue_ref      text,
    fee_lamports   bigint NOT NULL,
    fee_signature  text,
    status         trade_status NOT NULL DEFAULT 'pending',
    error          text,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX perp_orders_user_created_idx ON perp_orders (user_id, created_at DESC);
CREATE UNIQUE INDEX perp_orders_post_idx ON perp_orders (post_id) WHERE post_id IS NOT NULL;
