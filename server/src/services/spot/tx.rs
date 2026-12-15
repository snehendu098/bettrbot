use std::str::FromStr;

use anyhow::{Context, Result};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use solana_address::Address;
use solana_hash::Hash;
use solana_instruction::{AccountMeta, Instruction};
use solana_message::AddressLookupTableAccount;

use crate::clients::jupiter::{Build, JupInstruction};
use crate::services::solana_tx;

const COMPUTE_BUDGET_PROGRAM: Address =
    Address::from_str_const("ComputeBudget111111111111111111111111111111");
const SET_COMPUTE_UNIT_LIMIT: u8 = 2;

pub struct Fee {
    pub treasury: Address,
    pub lamports: u64,
}

/// Unsigned v0 transaction: Jupiter's swap plus our fee transfer, paid by `taker`.
/// Privy signs it and, when sponsoring, swaps in its own fee payer.
pub fn compile(
    build: &Build,
    taker: &Address,
    fee: &Fee,
    compute_unit_limit: Option<u32>,
) -> Result<String> {
    let instructions = assemble(build, taker, fee, compute_unit_limit)?;
    let lookup_tables = lookup_tables(build)?;
    let blockhash = Hash::new_from_array(
        build
            .blockhash_with_metadata
            .blockhash
            .as_slice()
            .try_into()
            .context("blockhash must be 32 bytes")?,
    );
    solana_tx::compile_unsigned(taker, &instructions, &lookup_tables, blockhash)
}

/// Order matters: the fee goes last so a sell can pay it from the SOL the swap just unwrapped.
fn assemble(
    build: &Build,
    taker: &Address,
    fee: &Fee,
    compute_unit_limit: Option<u32>,
) -> Result<Vec<Instruction>> {
    let mut instructions: Vec<Instruction> = compute_unit_limit
        .map(set_compute_unit_limit)
        .into_iter()
        .collect();
    // A second SetComputeUnitLimit would make the transaction invalid.
    let jupiter_budget = build
        .compute_budget_instructions
        .iter()
        .filter(|i| compute_unit_limit.is_none() || !is_set_compute_unit_limit(i));
    let jupiter = jupiter_budget
        .chain(&build.setup_instructions)
        .chain(std::iter::once(&build.swap_instruction))
        .chain(&build.cleanup_instruction)
        .chain(&build.other_instructions);
    for instruction in jupiter {
        instructions.push(to_instruction(instruction)?);
    }
    if fee.lamports > 0 {
        instructions.push(solana_tx::system_transfer(taker, &fee.treasury, fee.lamports));
    }
    Ok(instructions)
}

fn to_instruction(raw: &JupInstruction) -> Result<Instruction> {
    let accounts = raw
        .accounts
        .iter()
        .map(|a| {
            let pubkey = Address::from_str(&a.pubkey)?;
            Ok(AccountMeta {
                pubkey,
                is_signer: a.is_signer,
                is_writable: a.is_writable,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(Instruction {
        program_id: Address::from_str(&raw.program_id)?,
        accounts,
        data: STANDARD
            .decode(&raw.data)
            .context("instruction data is not base64")?,
    })
}

fn lookup_tables(build: &Build) -> Result<Vec<AddressLookupTableAccount>> {
    let Some(tables) = &build.addresses_by_lookup_table_address else {
        return Ok(Vec::new());
    };
    tables
        .iter()
        .map(|(key, addresses)| {
            Ok(AddressLookupTableAccount {
                key: Address::from_str(key)?,
                addresses: addresses
                    .iter()
                    .map(|a| Address::from_str(a))
                    .collect::<Result<_, _>>()?,
            })
        })
        .collect()
}

fn is_set_compute_unit_limit(raw: &JupInstruction) -> bool {
    STANDARD
        .decode(&raw.data)
        .ok()
        .and_then(|d| d.first().copied())
        == Some(SET_COMPUTE_UNIT_LIMIT)
}

fn set_compute_unit_limit(units: u32) -> Instruction {
    let mut data = vec![SET_COMPUTE_UNIT_LIMIT];
    data.extend_from_slice(&units.to_le_bytes());
    Instruction {
        program_id: COMPUTE_BUDGET_PROGRAM,
        accounts: vec![],
        data,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clients::jupiter::{BlockhashMeta, JupAccount};
    use std::collections::HashMap;

    const TAKER: &str = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    const TREASURY: &str = "Ft1hBFMUp7f6zhKF3GNNvNJV6GXmAP9AiDzqz3hNTJP4";
    const POOL: &str = "5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9";
    const TABLE: &str = "8Kh5VrXfXVTabaXB96ksgCLyo2GcwGgRScW49Gozb5MR";

    fn build() -> Build {
        let swap = JupInstruction {
            program_id: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4".into(),
            accounts: vec![
                JupAccount {
                    pubkey: TAKER.into(),
                    is_signer: true,
                    is_writable: true,
                },
                JupAccount {
                    pubkey: POOL.into(),
                    is_signer: false,
                    is_writable: true,
                },
            ],
            data: STANDARD.encode([1, 2, 3]),
        };
        Build {
            in_amount: 1,
            out_amount: 1,
            other_amount_threshold: 1,
            route_plan: vec![],
            compute_budget_instructions: vec![],
            setup_instructions: vec![],
            swap_instruction: swap,
            cleanup_instruction: None,
            other_instructions: vec![],
            addresses_by_lookup_table_address: Some(HashMap::from([(
                TABLE.into(),
                vec![POOL.into()],
            )])),
            blockhash_with_metadata: BlockhashMeta {
                blockhash: vec![7; 32],
            },
        }
    }

    #[test]
    fn compiles_swap_with_fee_and_lookup_table() {
        let taker = Address::from_str(TAKER).unwrap();
        let fee = Fee {
            treasury: Address::from_str(TREASURY).unwrap(),
            lamports: 5_000,
        };
        let encoded = compile(&build(), &taker, &fee, Some(250_000)).unwrap();
        let bytes = STANDARD.decode(encoded).unwrap();

        assert_eq!(bytes[0], 1, "one signature slot for the taker");
        assert!(
            bytes[1..65].iter().all(|b| *b == 0),
            "signature left empty for Privy"
        );
        assert_eq!(bytes[65], 0x80, "v0 message prefix");
        let message = &bytes[65..];
        assert!(
            message
                .windows(32)
                .any(|w| w == Address::from_str(TABLE).unwrap().as_ref())
        );
        assert!(
            !message
                .windows(32)
                .any(|w| w == Address::from_str(POOL).unwrap().as_ref()),
            "pool loaded via table"
        );
        let fee_data = [&2u32.to_le_bytes()[..], &5_000u64.to_le_bytes()].concat();
        assert!(
            message
                .windows(fee_data.len())
                .any(|w| w == fee_data.as_slice())
        );
    }
}
