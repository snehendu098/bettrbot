-- Jupiter Predict market cache. A market's tweet code is derived from `id` (predict::codes).
CREATE TABLE prediction_markets (
    id           serial PRIMARY KEY,
    market_id    text NOT NULL UNIQUE,
    title        text NOT NULL,
    event_title  text NOT NULL,
    yes_price    double precision NOT NULL,
    no_price     double precision NOT NULL,
    volume_usd   double precision NOT NULL,
    closes_at    timestamptz NOT NULL,
    is_open      boolean NOT NULL DEFAULT true,
    synced_at    timestamptz NOT NULL DEFAULT now(),
    search       tsvector GENERATED ALWAYS AS (
                     to_tsvector('simple', title || ' ' || event_title)) STORED
);

CREATE INDEX prediction_markets_search_idx ON prediction_markets USING gin (search);
CREATE INDEX prediction_markets_open_idx ON prediction_markets (is_open, volume_usd DESC);

CREATE TYPE predict_action AS ENUM ('buy', 'close');
CREATE TYPE predict_outcome AS ENUM ('yes', 'no');

CREATE TABLE predict_orders (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id        uuid REFERENCES posts(id) ON DELETE SET NULL,
    market_ref     integer NOT NULL REFERENCES prediction_markets(id),
    action         predict_action NOT NULL,
    outcome        predict_outcome NOT NULL,
    usd            numeric(20, 6) NOT NULL,
    price          double precision,
    sol_lamports   bigint NOT NULL,
    fee_lamports   bigint NOT NULL,
    fee_signature  text,
    order_pubkey   text,
    signature      text,
    status         trade_status NOT NULL DEFAULT 'pending',
    error          text,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX predict_orders_user_created_idx ON predict_orders (user_id, created_at DESC);
CREATE UNIQUE INDEX predict_orders_post_idx ON predict_orders (post_id) WHERE post_id IS NOT NULL;
