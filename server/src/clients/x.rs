use anyhow::{Result, bail};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use hmac::{Hmac, KeyInit, Mac};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::Sha256;

use crate::config::XConfig;

const TOKEN_URL: &str = "https://api.x.com/2/oauth2/token";
const API_URL: &str = "https://api.x.com/2";
const CRC_TOKEN_LEN: usize = 48;

pub const SIGNATURE_HEADER: &str = "x-twitter-webhooks-signature-oauth2";
pub const MENTION_EVENTS: [&str; 2] = ["post.mention.create", "post.reply.create"];

#[derive(Deserialize)]
pub struct Token {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_in: Option<i64>,
}

#[derive(Deserialize)]
pub struct User {
    pub id: String,
    pub username: String,
}

#[derive(Deserialize)]
pub struct Tweet {
    pub id: String,
    pub text: String,
    pub author_id: Option<String>,
    pub created_at: Option<String>,
    #[serde(default)]
    pub referenced_tweets: Vec<ReferencedTweet>,
}

impl Tweet {
    /// The post this one replies to.
    pub fn replied_to(&self) -> Option<&str> {
        self.referenced_tweets.iter().find(|r| r.kind == "replied_to").map(|r| r.id.as_str())
    }
}

#[derive(Deserialize)]
pub struct ReferencedTweet {
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
}

#[derive(Deserialize)]
pub struct Event {
    pub data: EventData,
}

#[derive(Deserialize)]
pub struct EventData {
    pub event_type: String,
    pub payload: Option<Tweet>,
}

#[derive(Deserialize)]
struct Created {
    id: String,
}

#[derive(Deserialize)]
pub struct Webhook {
    pub id: String,
    pub url: Option<String>,
}

#[derive(Deserialize)]
struct Data<T> {
    data: T,
}

#[derive(Deserialize)]
pub struct Subscription {
    pub subscription_id: String,
    pub webhook_id: String,
}

#[derive(Deserialize)]
struct List<T> {
    #[serde(default = "Vec::new")]
    data: Vec<T>,
}

#[derive(Clone)]
pub struct XClient {
    http: reqwest::Client,
    client_id: String,
    client_secret: String,
}

impl XClient {
    pub fn new(config: &XConfig) -> Self {
        Self {
            http: reqwest::Client::new(),
            client_id: config.client_id.clone(),
            client_secret: config.client_secret.clone(),
        }
    }

    pub async fn refresh(&self, refresh_token: &str) -> Result<Token> {
        let form = [
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token),
            ("client_id", &self.client_id),
        ];
        let res = self
            .http
            .post(TOKEN_URL)
            .basic_auth(&self.client_id, Some(&self.client_secret))
            .form(&form)
            .send()
            .await?;
        parse(res).await
    }

    pub async fn me(&self, access_token: &str) -> Result<User> {
        let res = self
            .http
            .get(format!("{API_URL}/users/me"))
            .bearer_auth(access_token)
            .send()
            .await?;
        Ok(parse::<Data<User>>(res).await?.data)
    }

    pub async fn list_webhooks(&self, bearer: &str) -> Result<Vec<Webhook>> {
        let res = self
            .http
            .get(format!("{API_URL}/webhooks"))
            .bearer_auth(bearer)
            .send()
            .await?;
        Ok(parse::<List<Webhook>>(res).await?.data)
    }

    pub async fn delete_webhook(&self, bearer: &str, id: &str) -> Result<()> {
        let res = self
            .http
            .delete(format!("{API_URL}/webhooks/{id}"))
            .bearer_auth(bearer)
            .send()
            .await?;
        parse::<Value>(res).await?;
        Ok(())
    }

    /// X sends a CRC check to `url` before accepting it, so the API must already be reachable there.
    pub async fn create_webhook(&self, bearer: &str, url: &str) -> Result<String> {
        let res = self
            .http
            .post(format!("{API_URL}/webhooks"))
            .bearer_auth(bearer)
            .json(&json!({ "url": url }))
            .send()
            .await?;
        Ok(parse::<Data<Webhook>>(res).await?.data.id)
    }

    pub async fn list_subscriptions(&self, bearer: &str) -> Result<Vec<Subscription>> {
        let res = self
            .http
            .get(format!("{API_URL}/activity/subscriptions"))
            .bearer_auth(bearer)
            .send()
            .await?;
        Ok(parse::<List<Subscription>>(res).await?.data)
    }

    pub async fn delete_subscription(&self, bearer: &str, id: &str) -> Result<()> {
        let res = self
            .http
            .delete(format!("{API_URL}/activity/subscriptions/{id}"))
            .bearer_auth(bearer)
            .send()
            .await?;
        parse::<Value>(res).await?;
        Ok(())
    }

    /// Private events like mentions require the subscribed account's own user token.
    pub async fn subscribe(
        &self,
        user_token: &str,
        event_type: &str,
        user_id: &str,
        webhook_id: &str,
    ) -> Result<Value> {
        let body = json!({
            "event_type": event_type,
            "filter": { "user_id": user_id },
            "webhook_id": webhook_id,
            "tag": event_type,
        });
        let res = self
            .http
            .post(format!("{API_URL}/activity/subscriptions"))
            .bearer_auth(user_token)
            .json(&body)
            .send()
            .await?;
        parse(res).await
    }

    /// Posts `text` as the bot, replying to `in_reply_to`. Replies must not contain URLs:
    /// X bills posts with links at a much higher rate.
    /// One post with its author and the post it replies to.
    pub async fn tweet(&self, token: &str, id: &str) -> Result<Tweet> {
        let res = self
            .http
            .get(format!("{API_URL}/tweets/{id}"))
            .query(&[("tweet.fields", "author_id,created_at,referenced_tweets")])
            .bearer_auth(token)
            .send()
            .await?;
        Ok(parse::<Data<Tweet>>(res).await?.data)
    }

    pub async fn reply(&self, user_token: &str, in_reply_to: &str, text: &str) -> Result<String> {
        let body = json!({ "text": text, "reply": { "in_reply_to_tweet_id": in_reply_to } });
        let res = self
            .http
            .post(format!("{API_URL}/tweets"))
            .bearer_auth(user_token)
            .json(&body)
            .send()
            .await?;
        Ok(parse::<Data<Created>>(res).await?.data.id)
    }

    /// `None` means a malformed token, which X's docs say to reject without signing.
    pub fn crc_response(&self, crc_token: &str) -> Option<String> {
        let is_valid = crc_token.len() == CRC_TOKEN_LEN
            && crc_token
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
        is_valid.then(|| {
            format!(
                "sha256={}",
                STANDARD.encode(self.hmac(crc_token.as_bytes()).finalize().into_bytes())
            )
        })
    }

    pub fn verify_signature(&self, body: &[u8], header: &str) -> bool {
        let Some(signature) = header
            .strip_prefix("sha256=")
            .and_then(|b64| STANDARD.decode(b64).ok())
        else {
            return false;
        };
        self.hmac(body).verify_slice(&signature).is_ok()
    }

    fn hmac(&self, data: &[u8]) -> Hmac<Sha256> {
        let mut mac = Hmac::<Sha256>::new_from_slice(self.client_secret.as_bytes())
            .expect("HMAC accepts any key length");
        mac.update(data);
        mac
    }
}

async fn parse<T: DeserializeOwned>(res: reqwest::Response) -> Result<T> {
    let status = res.status();
    let body = res.text().await?;
    if !status.is_success() {
        bail!("X API {status}: {body}");
    }
    Ok(serde_json::from_str(&body)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn client() -> XClient {
        XClient::new(&XConfig {
            client_id: "id".into(),
            client_secret: "secret".into(),
        })
    }

    #[test]
    fn crc_rejects_malformed_token() {
        assert!(client().crc_response("short").is_none());
        assert!(client().crc_response(&"a".repeat(47)).is_none());
        assert!(
            client()
                .crc_response(&format!("{}!", "a".repeat(47)))
                .is_none()
        );
    }

    #[test]
    fn crc_signs_valid_token() {
        // printf %s "$t" | openssl dgst -sha256 -hmac secret -binary | base64
        assert_eq!(
            client().crc_response(&"a".repeat(48)).unwrap(),
            "sha256=IXZicOA8BJU07ImcZ8i0Hf3jl9jdiP6YHpQY+PoiOss="
        );
    }

    #[test]
    fn signature_accepts_valid_and_rejects_tampered() {
        let client = client();
        let body = br#"{"data":{}}"#;
        let header = format!(
            "sha256={}",
            STANDARD.encode(client.hmac(body).finalize().into_bytes())
        );
        assert!(client.verify_signature(body, &header));
        assert!(!client.verify_signature(br#"{"data":{"x":1}}"#, &header));
        assert!(!client.verify_signature(body, "sha256=AAAA"));
        assert!(!client.verify_signature(body, ""));
    }
}
