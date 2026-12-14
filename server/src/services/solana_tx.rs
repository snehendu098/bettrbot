//! Minimal Solana transaction building: v0 compile and unsigned wire encoding.

use anyhow::Result;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use solana_address::Address;
use solana_hash::Hash;
use solana_instruction::{AccountMeta, Instruction};
use solana_message::{AddressLookupTableAccount, v0};

const SYSTEM_PROGRAM: Address = Address::from_str_const("11111111111111111111111111111111");
const SYSTEM_TRANSFER: u32 = 2;
const SIGNATURE_LEN: usize = 64;

/// Base64 v0 transaction with empty signature slots, for Privy to sign.
pub fn compile_unsigned(
    payer: &Address,
    instructions: &[Instruction],
    lookup_tables: &[AddressLookupTableAccount],
    blockhash: Hash,
) -> Result<String> {
    let message = v0::Message::try_compile(payer, instructions, lookup_tables, blockhash)?;
    Ok(STANDARD.encode(unsigned_transaction(
        message.header.num_required_signatures,
        &message.serialize(),
    )))
}

pub fn system_transfer(from: &Address, to: &Address, lamports: u64) -> Instruction {
    let mut data = SYSTEM_TRANSFER.to_le_bytes().to_vec();
    data.extend_from_slice(&lamports.to_le_bytes());
    Instruction {
        program_id: SYSTEM_PROGRAM,
        accounts: vec![AccountMeta::new(*from, true), AccountMeta::new(*to, false)],
        data,
    }
}

/// Wire format: compact-u16 signature count, empty signature slots, then the message.
fn unsigned_transaction(num_signatures: u8, message: &[u8]) -> Vec<u8> {
    let mut bytes = compact_u16(u16::from(num_signatures));
    bytes.resize(bytes.len() + usize::from(num_signatures) * SIGNATURE_LEN, 0);
    bytes.extend_from_slice(message);
    bytes
}

fn compact_u16(mut value: u16) -> Vec<u8> {
    let mut bytes = Vec::new();
    loop {
        let mut byte = (value & 0x7f) as u8;
        value >>= 7;
        if value != 0 {
            byte |= 0x80;
        }
        bytes.push(byte);
        if value == 0 {
            return bytes;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_compact_u16() {
        assert_eq!(compact_u16(1), vec![1]);
        assert_eq!(compact_u16(0x80), vec![0x80, 0x01]);
        assert_eq!(compact_u16(0x3fff), vec![0xff, 0x7f]);
    }
}
