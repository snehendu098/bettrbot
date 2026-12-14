use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::{AppError, AppResult};
use crate::repo::rules::{self, RulesUpdate, TradingRules};
use crate::repo::users::User;
use crate::state::AppState;

const LAMPORTS_PER_SOL: u64 = 1_000_000_000;
const MAX_SOL_PER_DAY_LIMIT: Decimal = Decimal::from_parts(1000, 0, 0, false, 0);
const MAX_ALLOWED_MINTS: usize = 50;
const COMPUTE_BUDGET_PROGRAM: &str = "ComputeBudget111111111111111111111111111111";

#[derive(Serialize)]
pub struct RulesView {
    pub enabled: bool,
    pub max_sol_per_trade: Decimal,
    pub max_sol_per_day: Decimal,
    pub allowed_mints: Vec<String>,
    pub privy_policy_id: Option<String>,
    pub bot_signer_id: Option<String>,
}

#[derive(Deserialize)]
pub struct RulesInput {
    pub enabled: bool,
    pub max_sol_per_trade: Decimal,
    pub max_sol_per_day: Decimal,
    pub allowed_mints: Vec<String>,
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

fn is_solana_address(value: &str) -> bool {
    const BASE58: &str = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    (32..=44).contains(&value.len()) && value.chars().all(|c| BASE58.contains(c))
}

fn to_lamports(sol: Decimal) -> AppResult<u64> {
    (sol * Decimal::from(LAMPORTS_PER_SOL))
        .trunc()
        .to_u64()
        .ok_or_else(|| AppError::BadRequest("amount out of range".into()))
}

/// Privy denies anything no rule allows. The System program is deliberately not allowlisted by
/// program id, since that would allow transfers of any size and bypass the lamports cap.
/// Swap program ids are added here when trading protocols are integrated.
fn policy_rules(max_lamports_per_trade: u64) -> Value {
    json!([
        {
            "name": "SOL transfer cap",
            "method": "signAndSendTransaction",
            "action": "ALLOW",
            "conditions": [{
                "field_source": "solana_system_program_instruction",
                "field": "Transfer.lamports",
                "operator": "lte",
                "value": max_lamports_per_trade.to_string(),
            }],
        },
        {
            "name": "Compute budget",
            "method": "signAndSendTransaction",
            "action": "ALLOW",
            "conditions": [{
                "field_source": "solana_program_instruction",
                "field": "programId",
                "operator": "in",
                "value": [COMPUTE_BUDGET_PROGRAM],
            }],
        },
    ])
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
}
