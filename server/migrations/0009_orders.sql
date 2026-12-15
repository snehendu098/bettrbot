-- Orders the trader fires later: spot limit / market-cap buys, spot TP/SL, perp trailing stops.
CREATE TABLE pending_orders (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id     uuid REFERENCES posts(id) ON DELETE SET NULL,
    kind        text NOT NULL CHECK (kind IN ('limit_buy', 'mcap_buy', 'take_profit', 'stop_loss', 'trailing_stop')),
    -- Spot mint, or the perp coin for trailing stops.
    asset       text NOT NULL,
    symbol      text NOT NULL,
    venue       perp_venue,
    side        perp_side,
    -- SOL to spend (buys) or token units to sell (TP/SL).
    amount      numeric,
    -- Price, market cap, or trail percent.
    trigger     numeric NOT NULL,
    -- Trailing stops: best mark seen so far.
    peak        numeric,
    -- Waiting buys: exits to set once bought, and the user's slippage.
    take_profit  numeric,
    stop_loss    numeric,
    slippage_bps integer,
    -- TP and SL from one buy share a group; one firing cancels the other.
    group_id    uuid,
    status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'firing', 'filled', 'cancelled', 'expired', 'failed')),
    error       text,
    expires_at  timestamptz NOT NULL DEFAULT now() + interval '7 days',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pending_orders_active_idx ON pending_orders (created_at) WHERE status = 'active';
CREATE INDEX pending_orders_user_idx ON pending_orders (user_id, created_at DESC);

CREATE TABLE dca_plans (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id        uuid REFERENCES posts(id) ON DELETE SET NULL,
    mint           text NOT NULL,
    symbol         text NOT NULL,
    sol_per_buy    numeric NOT NULL,
    buys_total     integer NOT NULL,
    buys_done      integer NOT NULL DEFAULT 0,
    interval_secs  integer NOT NULL,
    next_at        timestamptz NOT NULL,
    fails          integer NOT NULL DEFAULT 0,
    status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'running', 'done', 'stopped', 'failed')),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dca_plans_due_idx ON dca_plans (next_at) WHERE status = 'active';
CREATE INDEX dca_plans_user_idx ON dca_plans (user_id, created_at DESC);

-- The tweet a mention replies to: `copy` and `s b this` read it.
ALTER TABLE posts ADD COLUMN parent_tweet_id text;
