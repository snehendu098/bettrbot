use anyhow::{Context, Result, bail};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use jsonwebtoken::{Algorithm, DecodingKey, Validation};
use p256::ecdsa::signature::Signer as _;
use p256::ecdsa::{Signature, SigningKey};
use p256::pkcs8::DecodePrivateKey;
use reqwest::Method;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::config::PrivyConfig;

const API_URL: &str = "https://api.privy.io/v1";
const TOKEN_ISSUER: &str = "privy.io";
const SIGNER_KEY_PREFIX: &str = "wallet-auth:";

#[derive(Debug, Clone)]
pub struct PrivyUser {
    pub did: String,
    pub x_user_id: String,
    pub x_username: String,
    pub solana_wallet: Option<WalletRef>,
}

#[derive(Debug, Clone)]
pub struct WalletRef {
    pub id: String,
    pub address: String,
}

#[derive(Debug, Deserialize)]
pub struct WalletSigner {
    pub signer_id: String,
    #[serde(default)]
    pub override_policy_ids: Vec<String>,
}

#[derive(Deserialize)]
struct Wallet {
    #[serde(default)]
    additional_signers: Vec<WalletSigner>,
}

#[derive(Deserialize)]
struct LinkedAccount {
    #[serde(rename = "type")]
    kind: String,
    subject: Option<String>,
    username: Option<String>,
    id: Option<String>,
    address: Option<String>,
    chain_type: Option<String>,
    wallet_client_type: Option<String>,
}

#[derive(Deserialize)]
struct UserResponse {
    id: String,
    linked_accounts: Vec<LinkedAccount>,
}

#[derive(Deserialize)]
struct AccessTokenClaims {
    sub: String,
}

#[derive(Clone)]
struct BotSigner {
    id: String,
    key: SigningKey,
}

#[derive(Clone)]
pub struct PrivyClient {
    http: reqwest::Client,
    app_id: String,
    app_secret: String,
    verification_key: DecodingKey,
    signer: Option<BotSigner>,
}

impl PrivyClient {
    /// Fetches the access-token verification key from Privy unless one is configured.
    pub async fn connect(config: &PrivyConfig) -> Result<Self> {
        let http = reqwest::Client::new();
        let pem = match &config.verification_key {
            Some(pem) => pem.clone(),
            None => fetch_verification_key(&http, &config.app_id, &config.app_secret).await?,
        };
        Ok(Self {
            http,
            app_id: config.app_id.clone(),
            app_secret: config.app_secret.clone(),
            verification_key: DecodingKey::from_ec_pem(pem.as_bytes())
                .context("invalid Privy verification key")?,
            signer: bot_signer(config)?,
        })
    }

    pub fn signer_id(&self) -> Option<&str> {
        self.signer.as_ref().map(|signer| signer.id.as_str())
    }

    /// Returns the user's Privy DID when the token is valid for this app.
    pub fn verify_access_token(&self, token: &str) -> Option<String> {
        let mut validation = Validation::new(Algorithm::ES256);
        validation.set_issuer(&[TOKEN_ISSUER]);
        validation.set_audience(&[&self.app_id]);
        jsonwebtoken::decode::<AccessTokenClaims>(token, &self.verification_key, &validation)
            .ok()
            .map(|data| data.claims.sub)
    }

    pub async fn get_user(&self, did: &str) -> Result<PrivyUser> {
        let user: UserResponse = self
            .send(Method::GET, &format!("users/{did}"), None)
            .await?;
        let x_account = user
            .linked_accounts
            .iter()
            .find(|a| a.kind == "twitter_oauth")
            .context("Privy user has no linked X account")?;
        let solana_wallet = user
            .linked_accounts
            .iter()
            .find(|a| {
                a.kind == "wallet"
                    && a.chain_type.as_deref() == Some("solana")
                    && a.wallet_client_type.as_deref() == Some("privy")
            })
            .and_then(|a| {
                Some(WalletRef {
                    id: a.id.clone()?,
                    address: a.address.clone()?,
                })
            });
        Ok(PrivyUser {
            did: user.id,
            x_user_id: x_account
                .subject
                .clone()
                .context("X account without subject")?,
            x_username: x_account.username.clone().unwrap_or_default(),
            solana_wallet,
        })
    }

    pub async fn wallet_signers(&self, wallet_id: &str) -> Result<Vec<WalletSigner>> {
        let wallet: Wallet = self
            .send(Method::GET, &format!("wallets/{wallet_id}"), None)
            .await?;
        Ok(wallet.additional_signers)
    }

    pub async fn create_policy(&self, name: &str, rules: Value) -> Result<String> {
        let body =
            json!({ "version": "1.0", "name": name, "chain_type": "solana", "rules": rules });
        let policy: Value = self.send(Method::POST, "policies", Some(body)).await?;
        policy["id"]
            .as_str()
            .map(str::to_owned)
            .context("policy response without id")
    }

    pub async fn update_policy(&self, policy_id: &str, rules: Value) -> Result<()> {
        self.send::<Value>(
            Method::PATCH,
            &format!("policies/{policy_id}"),
            Some(json!({ "rules": rules })),
        )
        .await?;
        Ok(())
    }

    /// Signs with the bot's authorization key; Privy only accepts it if the user added our signer
    /// and the transaction passes that signer's policy.
    pub async fn sign_and_send_solana(
        &self,
        wallet_id: &str,
        transaction_base64: &str,
        caip2: &str,
        sponsor: bool,
    ) -> Result<String> {
        let path = format!("wallets/{wallet_id}/rpc");
        let body = json!({
            "method": "signAndSendTransaction",
            "caip2": caip2,
            "sponsor": sponsor,
            "params": { "transaction": transaction_base64, "encoding": "base64" },
        });
        let signature =
            self.authorization_signature("POST", &format!("{API_URL}/{path}"), &body)?;
        let res = self
            .request(Method::POST, &path)
            .header("privy-authorization-signature", signature)
            .json(&body)
            .send()
            .await?;
        let response: Value = parse(res).await?;
        response["data"]["hash"]
            .as_str()
            .map(str::to_owned)
            .context("rpc response without transaction hash")
    }

    /// Signs (doesn't send) a Solana tx under the wallet's policy; returns the signed tx, base64.
    /// For txs another party submits, e.g. Jupiter Predict's `/execute`.
    pub async fn sign_solana(&self, wallet_id: &str, transaction_base64: &str) -> Result<String> {
        let path = format!("wallets/{wallet_id}/rpc");
        let body = json!({
            "method": "signTransaction",
            "params": { "transaction": transaction_base64, "encoding": "base64" },
        });
        let signature =
            self.authorization_signature("POST", &format!("{API_URL}/{path}"), &body)?;
        let res = self
            .request(Method::POST, &path)
            .header("privy-authorization-signature", signature)
            .json(&body)
            .send()
            .await?;
        let response: Value = parse(res).await?;
        response["data"]["signed_transaction"]
            .as_str()
            .map(str::to_owned)
            .context("rpc response without signed_transaction")
    }

    fn authorization_signature(&self, method: &str, url: &str, body: &Value) -> Result<String> {
        let signer = self
            .signer
            .as_ref()
            .context("PRIVY_SIGNER_PRIVATE_KEY not configured")?;
        let payload = authorization_payload(&self.app_id, method, url, body);
        let signature: Signature = signer.key.sign(payload.as_bytes());
        Ok(STANDARD.encode(signature.to_der().as_bytes()))
    }

    async fn send<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<T> {
        let mut request = self.request(method, path);
        if let Some(body) = body {
            request = request.json(&body);
        }
        parse(request.send().await?).await
    }

    fn request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        self.http
            .request(method, format!("{API_URL}/{path}"))
            .basic_auth(&self.app_id, Some(&self.app_secret))
            .header("privy-app-id", &self.app_id)
    }
}

/// RFC 8785 canonical JSON: serde_json's default map is ordered by key and output is compact,
/// which matches the spec for the strings and integers we send.
fn authorization_payload(app_id: &str, method: &str, url: &str, body: &Value) -> String {
    json!({
        "version": 1,
        "method": method,
        "url": url,
        "body": body,
        "headers": { "privy-app-id": app_id },
    })
    .to_string()
}

fn bot_signer(config: &PrivyConfig) -> Result<Option<BotSigner>> {
    let (Some(id), Some(private_key)) = (&config.signer_id, &config.signer_private_key) else {
        return Ok(None);
    };
    let der = STANDARD
        .decode(private_key.trim_start_matches(SIGNER_KEY_PREFIX))
        .context("PRIVY_SIGNER_PRIVATE_KEY is not base64")?;
    let key = SigningKey::from_pkcs8_der(&der)
        .context("PRIVY_SIGNER_PRIVATE_KEY is not a P-256 PKCS#8 key")?;
    Ok(Some(BotSigner {
        id: id.clone(),
        key,
    }))
}

async fn fetch_verification_key(
    http: &reqwest::Client,
    app_id: &str,
    app_secret: &str,
) -> Result<String> {
    let res = http
        .get(format!("{API_URL}/apps/{app_id}"))
        .basic_auth(app_id, Some(app_secret))
        .header("privy-app-id", app_id)
        .send()
        .await?;
    let app: Value = parse(res).await?;
    app["verification_key"]
        .as_str()
        .map(str::to_owned)
        .context("Privy app has no verification_key")
}

async fn parse<T: DeserializeOwned>(res: reqwest::Response) -> Result<T> {
    let status = res.status();
    let body = res.text().await?;
    if !status.is_success() {
        bail!("Privy API {status}: {body}");
    }
    Ok(serde_json::from_str(&body)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use p256::ecdsa::VerifyingKey;
    use p256::ecdsa::signature::Verifier;

    #[test]
    fn payload_is_canonical_with_sorted_keys() {
        let body = json!({ "z": 1, "a": { "y": "b", "x": "a" } });
        assert_eq!(
            authorization_payload("app", "POST", "https://api.privy.io/v1/x", &body),
            r#"{"body":{"a":{"x":"a","y":"b"},"z":1},"headers":{"privy-app-id":"app"},"method":"POST","url":"https://api.privy.io/v1/x","version":1}"#
        );
    }

    #[test]
    fn authorization_signature_verifies_with_public_key() {
        // Throwaway test key: openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt -outform DER | base64
        let private_key = "wallet-auth:MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgqbmZnpLz0T3yYnkXA1eSDktfem7t0FoQABrNEDZqIcShRANCAASK/O+jaL+/FXUn+FV7sIS4gIwPQmSiQMorkXM7ZEu70UTc5EDLTKRMe4kcqWDDHYfI8uNja6q5teq1AimiYzzQ";
        let config = PrivyConfig {
            app_id: "app".into(),
            app_secret: "secret".into(),
            verification_key: None,
            signer_id: Some("kq".into()),
            signer_private_key: Some(private_key.into()),
        };
        let signer = bot_signer(&config).unwrap().unwrap();
        let body = json!({ "method": "signAndSendTransaction" });
        let payload = authorization_payload(
            "app",
            "POST",
            "https://api.privy.io/v1/wallets/w/rpc",
            &body,
        );

        let signature: Signature = signer.key.sign(payload.as_bytes());
        let der = STANDARD
            .decode(STANDARD.encode(signature.to_der().as_bytes()))
            .unwrap();
        let parsed = Signature::from_der(&der).unwrap();
        assert!(
            VerifyingKey::from(&signer.key)
                .verify(payload.as_bytes(), &parsed)
                .is_ok()
        );
    }
}
