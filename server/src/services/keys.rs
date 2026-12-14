//! Server-held ed25519 keys: per-user venue delegates (trade-only) and the fee relayer.
//! Delegate keys are stored sealed with AES-256-GCM; only pubkeys ever leave this module.

use aes_gcm::aead::{Aead, Generate, Key, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use anyhow::{Context, Result, anyhow, bail};
use async_trait::async_trait;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use desk_model::{Pubkey, SignPurpose, Signature, Signer};
use ed25519_dalek::{Signer as _, SigningKey};

const NONCE_LEN: usize = 12;
const SEED_LEN: usize = 32;

/// Seals and opens delegate keys with the `DELEGATE_KEYS_SECRET` master key.
#[derive(Clone)]
pub struct KeyVault {
    cipher: Aes256Gcm,
}

impl KeyVault {
    pub fn new(secret_base64: &str) -> Result<Self> {
        let bytes = STANDARD.decode(secret_base64).context("DELEGATE_KEYS_SECRET is not base64")?;
        let cipher = Aes256Gcm::new_from_slice(&bytes).map_err(|_| anyhow!("DELEGATE_KEYS_SECRET must be 32 bytes"))?;
        Ok(Self { cipher })
    }

    /// A fresh key and its sealed form (`nonce ‖ ciphertext`) for storage.
    pub fn generate(&self) -> Result<(KeySigner, Vec<u8>)> {
        let seed: [u8; SEED_LEN] = Key::<Aes256Gcm>::generate().into();
        let nonce = Nonce::generate();
        let sealed = self.cipher.encrypt(&nonce, seed.as_slice()).map_err(|_| anyhow!("sealing key failed"))?;
        Ok((KeySigner::from_seed(seed), [nonce.as_slice(), &sealed].concat()))
    }

    pub fn open(&self, sealed: &[u8]) -> Result<KeySigner> {
        if sealed.len() <= NONCE_LEN {
            bail!("sealed key is too short");
        }
        let (nonce, ciphertext) = sealed.split_at(NONCE_LEN);
        let nonce = Nonce::try_from(nonce).map_err(|_| anyhow!("bad nonce"))?;
        let seed = self.cipher.decrypt(&nonce, ciphertext).map_err(|_| anyhow!("opening key failed"))?;
        let seed: [u8; SEED_LEN] = seed.try_into().map_err(|_| anyhow!("sealed key has the wrong length"))?;
        Ok(KeySigner::from_seed(seed))
    }
}

pub struct KeySigner {
    key: SigningKey,
}

impl KeySigner {
    pub fn from_seed(seed: [u8; SEED_LEN]) -> Self {
        Self { key: SigningKey::from_bytes(&seed) }
    }

    /// A Solana CLI style base58 keypair (64 bytes) or a bare 32-byte seed.
    pub fn from_base58(value: &str) -> Result<Self> {
        let bytes = bs58::decode(value.trim()).into_vec().context("key is not base58")?;
        let seed: [u8; SEED_LEN] = bytes.get(..SEED_LEN).and_then(|s| s.try_into().ok()).context("key is too short")?;
        let signer = Self::from_seed(seed);
        if bytes.len() == 64 && bytes[SEED_LEN..] != signer.key.verifying_key().to_bytes() {
            bail!("keypair's public half does not match its secret");
        }
        Ok(signer)
    }

    pub fn address(&self) -> String {
        self.pubkey().to_string()
    }
}

#[async_trait]
impl Signer for KeySigner {
    fn pubkey(&self) -> Pubkey {
        Pubkey(self.key.verifying_key().to_bytes())
    }

    async fn sign(&self, message: &[u8], _purpose: SignPurpose) -> desk_model::Result<Signature> {
        Ok(Signature(self.key.sign(message).to_bytes()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Verifier, VerifyingKey};

    fn vault() -> KeyVault {
        KeyVault::new(&STANDARD.encode([7u8; 32])).unwrap()
    }

    #[tokio::test]
    async fn sealed_key_round_trips_and_signs() {
        let vault = vault();
        let (signer, sealed) = vault.generate().unwrap();
        let opened = vault.open(&sealed).unwrap();
        assert_eq!(opened.pubkey(), signer.pubkey());

        let signature = opened.sign(b"msg", SignPurpose::Trade).await.unwrap();
        let verifying = VerifyingKey::from_bytes(&signer.pubkey().0).unwrap();
        assert!(verifying.verify(b"msg", &ed25519_dalek::Signature::from_bytes(&signature.0)).is_ok());
    }

    #[test]
    fn rejects_tampering_and_wrong_master_key() {
        let (_, mut sealed) = vault().generate().unwrap();
        let other = KeyVault::new(&STANDARD.encode([8u8; 32])).unwrap();
        assert!(other.open(&sealed).is_err());
        *sealed.last_mut().unwrap() ^= 1;
        assert!(vault().open(&sealed).is_err());
        assert!(KeyVault::new(&STANDARD.encode([1u8; 16])).is_err());
    }

    #[test]
    fn parses_cli_keypair_and_checks_public_half() {
        let signer = KeySigner::from_seed([3u8; 32]);
        let keypair = [[3u8; 32].as_slice(), &signer.pubkey().0].concat();
        let parsed = KeySigner::from_base58(&bs58::encode(&keypair).into_string()).unwrap();
        assert_eq!(parsed.pubkey(), signer.pubkey());

        let mut bad = keypair.clone();
        bad[40] ^= 1;
        assert!(KeySigner::from_base58(&bs58::encode(&bad).into_string()).is_err());
    }
}
