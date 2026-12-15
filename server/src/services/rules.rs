use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::{AppError, AppResult};
use crate::repo::rules::{self, RulesUpdate, TradingRules};
use crate::repo::users::User;
use crate::services::spot::safety::Preset;
use crate::state::AppState;

pub const LAMPORTS_PER_SOL: u64 = 1_000_000_000;
const MAX_SOL_PER_DAY_LIMIT: Decimal = Decimal::from_parts(1000, 0, 0, false, 0);
const MAX_ALLOWED_MINTS: usize = 50;
/// Programs the bot's transactions call directly: compute budget, Jupiter swap, Jupiter
/// Prediction, Associated Token, Token and Token-2022.
const ALLOWED_PROGRAMS: [&str; 6] = [
    "ComputeBudget111111111111111111111111111111",
    "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    "3ZZuTbwC6aJbvteyVxXUS7gtFYdf7AuXeitx6VyvjvUp",
    "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];

#[derive(Serialize)]
pub struct RulesView {
    pub enabled: bool,
    pub max_sol_per_trade: Decimal,
    pub max_sol_per_day: Decimal,
    pub allowed_mints: Vec<String>,
    pub preset: Preset,
    pub privy_policy_id: Option<String>,
    pub bot_signer_id: Option<String>,
}

#[derive(Deserialize)]
pub struct RulesInput {
    pub enabled: bool,
    pub max_sol_per_trade: Decimal,
    pub max_sol_per_day: Decimal,
    pub allowed_mints: Vec<String>,
    pub preset: Preset,
}

pub async fn get(state: &AppState, user: &User) -> AppResult<RulesView> {
    let rules = rules::get(&state.db, user.id)
        .await?
        .ok_or(AppError::NotFound("trading rules"))?;
    Ok(view(state, rules))
}

/// Saves the user's rules and mirrors the per-trade cap into their Privy policy, which Privy
/// enforces itself on every bot signature. The daily cap is enforced by the trader.
pub async fn update(state: &AppState, user: &User, input: RulesInput) -> AppResult<RulesView> {
    validate(&input)?;
    let current = rules::get(&state.db, user.id)
        .await?
        .ok_or(AppError::NotFound("trading rules"))?;

    let policy_rules = policy_rules(to_lamports(input.max_sol_per_trade)?);
    let policy_id = match current.privy_policy_id {
        Some(id) => {
            state.privy.update_policy(&id, policy_rules).await?;
            id
        }
        None => {
            state
                .privy
                .create_policy(&format!("bettr-user-{}", user.id), policy_rules)
                .await?
        }
    };

    let update = RulesUpdate {
        enabled: input.enabled,
        max_sol_per_trade: input.max_sol_per_trade,
        max_sol_per_day: input.max_sol_per_day,
        allowed_mints: &input.allowed_mints,
        preset: input.preset,
        privy_policy_id: &policy_id,
    };
    let saved = rules::update(&state.db, user.id, &update).await?;
    Ok(view(state, saved))
}

fn view(state: &AppState, rules: TradingRules) -> RulesView {
    RulesView {
        enabled: rules.enabled,
        max_sol_per_trade: rules.max_sol_per_trade,
        max_sol_per_day: rules.max_sol_per_day,
        allowed_mints: rules.allowed_mints,
        preset: rules.preset,
        privy_policy_id: rules.privy_policy_id,
        bot_signer_id: state.privy.signer_id().map(str::to_owned),
    }
}

fn validate(input: &RulesInput) -> AppResult<()> {
    let invalid = |message: &str| Err(AppError::BadRequest(message.into()));
    if input.max_sol_per_trade <= Decimal::ZERO || input.max_sol_per_day <= Decimal::ZERO {
        return invalid("limits must be greater than 0");
    }
    if input.max_sol_per_trade > input.max_sol_per_day {
        return invalid("max_sol_per_trade cannot exceed max_sol_per_day");
    }
    if input.max_sol_per_day > MAX_SOL_PER_DAY_LIMIT {
        return invalid("max_sol_per_day cannot exceed 1000");
    }
    if input.allowed_mints.len() > MAX_ALLOWED_MINTS {
        return invalid("too many allowed mints");
    }
    if !input
        .allowed_mints
        .iter()
        .all(|mint| is_solana_address(mint))
    {
        return invalid("allowed_mints must be Solana addresses");
    }
    Ok(())
}

pub fn is_solana_address(value: &str) -> bool {
    const BASE58: &str = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    (32..=44).contains(&value.len()) && value.chars().all(|c| BASE58.contains(c))
}

fn to_lamports(sol: Decimal) -> AppResult<u64> {
    sol_to_lamports(sol).ok_or_else(|| AppError::BadRequest("amount out of range".into()))
}

pub fn sol_to_lamports(sol: Decimal) -> Option<u64> {
    sol.checked_mul(Decimal::from(LAMPORTS_PER_SOL))?
        .trunc()
        .to_u64()
}

/// Privy denies anything no rule allows. The System program is deliberately not allowlisted by
/// program id, since that would allow transfers of any size and bypass the lamports cap.
/// ponytail: Token programs are allowlisted wholesale; narrow to instruction names if Privy
/// policies gain Token-program field sources.
fn policy_rules(max_lamports_per_trade: u64) -> Value {
    // Spot and fees are signed and sent by Privy; prediction orders are only signed, because
    // Jupiter sends them with its co-signature.
    let rules: Vec<Value> = ["signAndSendTransaction", "signTransaction"]
        .into_iter()
        .flat_map(|method| method_rules(method, max_lamports_per_trade))
        .collect();
    Value::Array(rules)
}

fn method_rules(method: &str, max_lamports_per_trade: u64) -> [Value; 2] {
    [
        json!({
            "name": format!("SOL transfer cap ({method})"),
            "method": method,
            "action": "ALLOW",
            "conditions": [{
                "field_source": "solana_system_program_instruction",
                "field": "Transfer.lamports",
                "operator": "lte",
                "value": max_lamports_per_trade.to_string(),
            }],
        }),
        json!({
            "name": format!("Allowed programs ({method})"),
            "method": method,
            "action": "ALLOW",
            "conditions": [{
                "field_source": "solana_program_instruction",
                "field": "programId",
                "operator": "in",
                "value": ALLOWED_PROGRAMS,
            }],
        }),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn input(per_trade: &str, per_day: &str, mints: &[&str]) -> RulesInput {
        RulesInput {
            enabled: true,
            max_sol_per_trade: Decimal::from_str(per_trade).unwrap(),
            max_sol_per_day: Decimal::from_str(per_day).unwrap(),
            allowed_mints: mints.iter().map(|m| m.to_string()).collect(),
            preset: Preset::Strict,
        }
    }

    #[test]
    fn accepts_sane_rules() {
        assert!(
            validate(&input(
                "0.1",
                "1",
                &["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"]
            ))
            .is_ok()
        );
    }

    #[test]
    fn rejects_bad_rules() {
        assert!(validate(&input("0", "1", &[])).is_err());
        assert!(validate(&input("2", "1", &[])).is_err());
        assert!(validate(&input("1", "1001", &[])).is_err());
        assert!(validate(&input("0.1", "1", &["not-a-mint!"])).is_err());
    }

    #[test]
    fn converts_sol_to_lamports() {
        assert_eq!(
            to_lamports(Decimal::from_str("0.1").unwrap()).unwrap(),
            100_000_000
        );
        assert_eq!(
            to_lamports(Decimal::from_str("1.5").unwrap()).unwrap(),
            1_500_000_000
        );
    }

    #[test]
    fn policy_caps_lamports_and_never_allowlists_system_program() {
        let rules = policy_rules(100_000_000).to_string();
        assert!(rules.contains(r#""value":"100000000""#));
        assert!(!rules.contains("11111111111111111111111111111111"));
    }

    #[test]
    fn policy_lets_bot_sign_prediction_orders_for_jupiter_to_send() {
        let rules = policy_rules(100_000_000);
        let methods: Vec<&str> = rules.as_array().unwrap().iter().map(|r| r["method"].as_str().unwrap()).collect();
        assert!(methods.contains(&"signTransaction"));
        assert!(methods.contains(&"signAndSendTransaction"));
        assert!(rules.to_string().contains("3ZZuTbwC6aJbvteyVxXUS7gtFYdf7AuXeitx6VyvjvUp"));
    }
}
