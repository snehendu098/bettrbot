-- The bot's reply tweet for a post, so the extension can offer "Reply with this trade" on it.
ALTER TABLE posts ADD COLUMN reply_tweet_id text UNIQUE;
