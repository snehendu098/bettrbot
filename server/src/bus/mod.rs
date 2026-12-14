mod publisher;
mod subscriber;
pub mod ui;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub use publisher::Publisher;
pub use subscriber::Subscriber;

pub const POSTS_STREAM: &str = "stream:posts";
pub const TRADER_GROUP: &str = "trader";

const PAYLOAD_FIELD: &str = "payload";

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PostEvent {
    pub post_id: Uuid,
}
