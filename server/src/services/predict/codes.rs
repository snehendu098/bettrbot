//! Market codes: 4 Crockford base32 chars naming a cached market in a tweet (`m y K7Q2 $10`).
//! A code is the market's row id scrambled by an invertible multiply mod 2^20, so codes are
//! unique without storage, and a typo lands on an unused code instead of a neighbour.

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LEN: usize = 4;
const BITS: u32 = 20;
const MASK: u32 = (1 << BITS) - 1;
/// Largest row id a 4-char code can hold.
pub const MAX_ID: u32 = MASK;
/// Odd, so it has an inverse mod 2^20.
const MULTIPLIER: u32 = 0x9_E3B5;
const INVERSE: u32 = inverse(MULTIPLIER);

/// ponytail: 4 chars cap the cache at ~1M markets ever; widen CODE_LEN if ids approach MAX_ID.
pub fn encode(id: u32) -> Option<String> {
    if id == 0 || id > MAX_ID {
        return None;
    }
    let mut value = id.wrapping_mul(MULTIPLIER) & MASK;
    let mut code = [0u8; CODE_LEN];
    for slot in code.iter_mut().rev() {
        *slot = ALPHABET[(value & 31) as usize];
        value >>= 5;
    }
    Some(String::from_utf8_lossy(&code).into_owned())
}

pub fn decode(code: &str) -> Option<u32> {
    let value = normalize(code)?
        .bytes()
        .try_fold(0u32, |acc, c| Some(acc << 5 | ALPHABET.iter().position(|a| *a == c)? as u32))?;
    let id = value.wrapping_mul(INVERSE) & MASK;
    (id != 0).then_some(id)
}

/// Upper-cases and maps Crockford look-alikes (O→0, I/L→1); `None` unless 4 valid chars.
pub fn normalize(code: &str) -> Option<String> {
    let normalized: String = code
        .chars()
        .map(|c| match c.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            other => other,
        })
        .collect();
    let is_valid = normalized.len() == CODE_LEN && normalized.bytes().all(|c| ALPHABET.contains(&c));
    is_valid.then_some(normalized)
}

/// Multiplicative inverse mod 2^32 by Newton iteration (masked to 20 bits by callers).
const fn inverse(odd: u32) -> u32 {
    let mut inv = odd;
    let mut i = 0;
    while i < 5 {
        inv = inv.wrapping_mul(2u32.wrapping_sub(odd.wrapping_mul(inv)));
        i += 1;
    }
    inv
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_every_id_in_range() {
        for id in [1, 2, 3, 999, 524_287, MAX_ID] {
            let code = encode(id).unwrap();
            assert_eq!(code.len(), 4);
            assert_eq!(decode(&code), Some(id), "{code}");
        }
        assert_eq!(encode(MAX_ID + 1), None);
    }

    #[test]
    fn neighbours_get_unrelated_codes() {
        let (a, b) = (encode(41).unwrap(), encode(42).unwrap());
        let shared = a.chars().zip(b.chars()).filter(|(x, y)| x == y).count();
        assert!(shared < 3, "{a} vs {b}");
    }

    #[test]
    fn decodes_case_and_lookalikes_leniently() {
        let code = encode(1234).unwrap();
        assert_eq!(decode(&code.to_lowercase()), Some(1234));
        assert_eq!(normalize("o1li"), Some("0111".into()));
        assert_eq!(normalize("K7Q"), None);
        assert_eq!(normalize("K7Q2X"), None);
        assert_eq!(normalize("K7U2"), None, "U is not Crockford");
        assert_eq!(normalize("$K7Q"), None);
    }
}
