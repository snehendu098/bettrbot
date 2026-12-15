use rust_decimal::Decimal;

use crate::clients::jupiter::{Build, BuildParams, JupiterClient};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    Jupiter,
    Raydium,
    Orca,
    Meteora,
    PumpSwap,
}

impl Provider {
    pub const ALL: [Provider; 5] = [Self::Jupiter, Self::Raydium, Self::Orca, Self::Meteora, Self::PumpSwap];

    pub fn name(self) -> &'static str {
        match self {
            Self::Jupiter => "Jupiter",
            Self::Raydium => "Raydium",
            Self::Orca => "Orca",
            Self::Meteora => "Meteora",
            Self::PumpSwap => "PumpSwap",
        }
    }

    /// Jupiter DEX labels (case-sensitive) that stand for this provider. Jupiter itself may
    /// route through any of them.
    fn dexes(self) -> &'static [&'static str] {
        match self {
            Self::Jupiter => &[],
            Self::Raydium => &["Raydium", "Raydium CP", "Raydium CLMM"],
            Self::Orca => &["Whirlpool"],
            Self::Meteora => &["Meteora DLMM", "Meteora DAMM v2", "Meteora"],
            Self::PumpSwap => &["Pump.fun Amm"],
        }
    }
}

pub struct ProviderQuote {
    pub provider: Provider,
    pub build: Result<Build, String>,
}

#[derive(Debug, Clone)]
pub struct Route {
    pub provider: Provider,
    pub build: Build,
    /// The first hop is the pool Coingecko reports as the token's deepest.
    pub pinned: bool,
}

pub async fn quote_all(jupiter: &JupiterClient, params: &BuildParams<'_>) -> Vec<ProviderQuote> {
    let [jup, ray, orca, met, pump] = Provider::ALL.map(|provider| quote(jupiter, params, provider));
    let (jup, ray, orca, met, pump) = tokio::join!(jup, ray, orca, met, pump);
    vec![jup, ray, orca, met, pump]
}

async fn quote(
    jupiter: &JupiterClient,
    params: &BuildParams<'_>,
    provider: Provider,
) -> ProviderQuote {
    let params = BuildParams {
        dexes: provider.dexes(),
        ..*params
    };
    let build = jupiter.build(&params).await.map_err(|e| format!("{e:#}"));
    ProviderQuote { provider, build }
}

/// Most output wins; ties go to the earlier provider in `Provider::ALL`.
pub fn best_route(quotes: &[ProviderQuote], coingecko_pool: Option<&str>) -> Option<Route> {
    let (provider, build) = quotes
        .iter()
        .filter_map(|q| q.build.as_ref().ok().map(|b| (q.provider, b)))
        .reduce(|best, next| {
            if next.1.out_amount > best.1.out_amount {
                next
            } else {
                best
            }
        })?;
    let first_hop = build
        .route_plan
        .first()
        .map(|step| step.swap_info.amm_key.as_str());
    let pinned = first_hop.is_some() && first_hop == coingecko_pool;
    Some(Route {
        provider,
        build: build.clone(),
        pinned,
    })
}

/// Relative gap between the price this trade pays per token and Coingecko's price.
pub fn price_deviation(
    sol_lamports: u64,
    token_raw: u64,
    decimals: u8,
    sol_usd: Decimal,
    token_usd: Decimal,
) -> Option<Decimal> {
    if token_raw == 0 || token_usd.is_zero() {
        return None;
    }
    let sol = Decimal::from(sol_lamports) / Decimal::from(crate::services::rules::LAMPORTS_PER_SOL);
    let tokens = Decimal::from(token_raw) / Decimal::from(10u64.checked_pow(decimals.into())?);
    let trade_usd_per_token = sol * sol_usd / tokens;
    Some((trade_usd_per_token - token_usd).abs() / token_usd)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clients::jupiter::{BlockhashMeta, JupInstruction, RouteStep, SwapInfo};
    use std::str::FromStr;

    fn build(out_amount: u64, first_pool: &str) -> Build {
        Build {
            in_amount: 1,
            out_amount,
            other_amount_threshold: out_amount,
            route_plan: vec![RouteStep {
                swap_info: SwapInfo {
                    amm_key: first_pool.into(),
                    label: "x".into(),
                },
            }],
            compute_budget_instructions: vec![],
            setup_instructions: vec![],
            swap_instruction: JupInstruction {
                program_id: String::new(),
                accounts: vec![],
                data: String::new(),
            },
            cleanup_instruction: None,
            other_instructions: vec![],
            addresses_by_lookup_table_address: None,
            blockhash_with_metadata: BlockhashMeta { blockhash: vec![] },
        }
    }

    #[test]
    fn picks_most_output_and_flags_coingecko_pool() {
        let quotes = vec![
            ProviderQuote {
                provider: Provider::Jupiter,
                build: Ok(build(100, "A")),
            },
            ProviderQuote {
                provider: Provider::Raydium,
                build: Err("no route".into()),
            },
            ProviderQuote {
                provider: Provider::Orca,
                build: Ok(build(120, "CG")),
            },
        ];
        let route = best_route(&quotes, Some("CG")).unwrap();
        assert_eq!(route.provider, Provider::Orca);
        assert!(route.pinned);
        assert!(!best_route(&quotes[..1], Some("CG")).unwrap().pinned);
        assert!(best_route(&quotes[1..2], None).is_none());
    }

    #[test]
    fn measures_deviation_from_coingecko_price() {
        // 0.01 SOL at $57.21 for 304.22798562 BONK (5 decimals) vs Coingecko $0.0000018839
        let sol_usd = Decimal::from_str("57.21").unwrap();
        let fair = Decimal::from_str("0.0000018839").unwrap();
        let deviation = price_deviation(10_000_000, 30_422_798_562, 5, sol_usd, fair).unwrap();
        assert!(
            deviation < Decimal::from_str("0.01").unwrap(),
            "{deviation}"
        );

        let rugged = price_deviation(10_000_000, 15_000_000_000, 5, sol_usd, fair).unwrap();
        assert!(rugged > Decimal::from_str("0.5").unwrap());
        assert_eq!(price_deviation(1, 0, 5, sol_usd, fair), None);
    }
}
