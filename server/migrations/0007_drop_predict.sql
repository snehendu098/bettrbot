-- Prediction markets removed from the app.
DROP TABLE IF EXISTS predict_orders;
DROP TABLE IF EXISTS prediction_markets;
DROP TYPE IF EXISTS predict_action;
DROP TYPE IF EXISTS predict_outcome;
