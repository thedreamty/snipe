use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserPublic {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub is_admin: bool,
    pub dnd: bool,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub online: Option<bool>,
}

#[derive(Debug, Clone, FromRow)]
pub struct UserRow {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub password_hash: String,
    pub is_admin: i64,
    pub dnd: i64,
    pub created_at: String,
}

impl UserRow {
    pub fn to_public(&self, online: Option<bool>) -> UserPublic {
        UserPublic {
            id: self.id.clone(),
            username: self.username.clone(),
            display_name: self.display_name.clone(),
            is_admin: self.is_admin != 0,
            dnd: self.dnd != 0,
            created_at: self.created_at.clone(),
            online,
        }
    }
}

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct InviteRow {
    pub code: String,
    pub created_by: Option<String>,
    pub used_by: Option<String>,
    pub created_at: String,
    pub used_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MemePublic {
    pub id: String,
    pub hash: String,
    pub ext: String,
    pub mime_type: String,
    pub media_kind: String,
    pub size_bytes: i64,
    pub title: String,
    pub tags: String,
    pub uploaded_by: String,
    pub uploader_name: String,
    pub is_favorite: bool,
    pub media_url: String,
    pub thumb_url: Option<String>,
    pub delivery_count: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, FromRow)]
pub struct MemeQueryRow {
    pub id: String,
    pub hash: String,
    pub ext: String,
    pub mime_type: String,
    pub media_kind: String,
    pub size_bytes: i64,
    pub title: String,
    pub tags: String,
    pub uploaded_by: String,
    pub uploader_name: String,
    pub is_favorite: i64,
    pub has_thumb: i64,
    pub delivery_count: i64,
    pub created_at: String,
}

impl MemeQueryRow {
    pub fn into_public(self) -> MemePublic {
        let media_url = format!("/api/media/{}", self.hash);
        let thumb_url = if self.has_thumb != 0 {
            Some(format!("/api/media/{}/thumb", self.hash))
        } else {
            None
        };
        MemePublic {
            id: self.id,
            hash: self.hash,
            ext: self.ext,
            mime_type: self.mime_type,
            media_kind: self.media_kind,
            size_bytes: self.size_bytes,
            title: self.title,
            tags: self.tags,
            uploaded_by: self.uploaded_by,
            uploader_name: self.uploader_name,
            is_favorite: self.is_favorite != 0,
            media_url,
            thumb_url,
            delivery_count: self.delivery_count,
            created_at: self.created_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct DeliveryQueryRow {
    pub id: String,
    pub meme_id: String,
    pub meme_hash: String,
    pub meme_title: String,
    pub meme_kind: String,
    pub mime_type: String,
    pub sender_id: String,
    pub sender_name: String,
    pub target_user_id: Option<String>,
    pub target_name: Option<String>,
    pub target_room_id: Option<String>,
    pub target_room_name: Option<String>,
    pub caption: String,
    pub volume: f64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DeliveryPublic {
    pub id: String,
    pub meme_id: String,
    pub media_url: String,
    pub meme_title: String,
    pub media_kind: String,
    pub mime_type: String,
    pub sender_id: String,
    pub sender_name: String,
    pub target_user_id: Option<String>,
    pub target_name: Option<String>,
    pub target_room_id: Option<String>,
    pub target_room_name: Option<String>,
    pub caption: String,
    pub volume: f64,
    pub created_at: String,
}

impl DeliveryQueryRow {
    pub fn into_public(self) -> DeliveryPublic {
        let media_url = format!("/api/media/{}", self.meme_hash);
        DeliveryPublic {
            id: self.id,
            meme_id: self.meme_id,
            media_url,
            meme_title: self.meme_title,
            media_kind: self.meme_kind,
            mime_type: self.mime_type,
            sender_id: self.sender_id,
            sender_name: self.sender_name,
            target_user_id: self.target_user_id,
            target_name: self.target_name,
            target_room_id: self.target_room_id,
            target_room_name: self.target_room_name,
            caption: self.caption,
            volume: self.volume,
            created_at: self.created_at,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct RoomPublic {
    pub id: String,
    pub name: String,
    pub created_by: String,
    pub member_ids: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateRoomRequest {
    pub name: String,
    pub member_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
pub struct RoomMemberRequest {
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct LeaderEntry {
    pub id: String,
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TopMemeEntry {
    pub id: String,
    pub title: String,
    pub media_kind: String,
    pub media_url: String,
    pub thumb_url: Option<String>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct StatsResponse {
    pub total_memes: i64,
    pub total_deliveries: i64,
    pub total_bytes: i64,
    pub max_total_storage_bytes: i64,
    pub top_snipers: Vec<LeaderEntry>,
    pub top_targets: Vec<LeaderEntry>,
    pub top_memes: Vec<TopMemeEntry>,
}

#[derive(Debug, Deserialize)]
pub struct AdminUpdateSettingsRequest {
    pub max_total_storage_mb: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminSettingsResponse {
    pub max_total_storage_mb: i64,
    pub max_total_storage_bytes: i64,
    pub used_bytes: i64,
    pub meme_count: i64,
    pub max_upload_mb: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct RoomInvitePublic {
    pub id: String,
    pub room_id: String,
    pub room_name: String,
    pub invited_by: String,
    pub inviter_name: String,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct BlockUserRequest {
    pub user_id: String,
}

#[derive(Debug, Deserialize)]
pub struct SetBlocksRequest {
    pub blocked_user_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConnectedDevice {
    pub device_id: String,
    pub name: String,
    pub platform: String,
    pub can_receive: bool,
    pub muted: bool,
}

#[derive(Debug, Deserialize)]
pub struct SetDeviceMuteReq {
    pub device_id: String,
    pub muted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum WsEvent {
    Presence {
        online_user_ids: Vec<String>,
        dnd_user_ids: Vec<String>,
    },
    DevicesUpdated {
        devices: Vec<ConnectedDevice>,
    },
    Snipe {
        delivery: DeliveryPublic,
    },
    MemesUpdated,
    RoomsUpdated,
    CollectionsUpdated,
    UsersUpdated,
}

#[derive(Debug, Deserialize)]
pub struct AdminUpdateUserRequest {
    pub is_admin: Option<bool>,
    pub display_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SetDndRequest {
    pub dnd: bool,
}

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub username: String,
    pub display_name: Option<String>,
    pub password: String,
    pub invite_code: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct PatchMemeRequest {
    pub title: Option<String>,
    pub tags: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateSnipeRequest {
    pub meme_id: String,
    pub target_user_id: Option<String>,
    pub target_room_id: Option<String>,
    pub caption: Option<String>,
    pub volume: Option<f32>,
}

#[derive(Debug, Deserialize)]
pub struct MemeListQuery {
    pub q: Option<String>,
    pub kind: Option<String>,
    pub favorites: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CollectionPublic {
    pub id: String,
    pub name: String,
    pub description: String,
    pub is_public: bool,
    pub created_by: String,
    pub creator_name: String,
    pub meme_ids: Vec<String>,
    pub meme_count: usize,
    pub preview_urls: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateCollectionRequest {
    pub name: String,
    pub description: Option<String>,
    pub is_public: bool,
}

#[derive(Debug, Deserialize)]
pub struct PatchCollectionRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub is_public: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct CollectionMemeRequest {
    pub meme_id: String,
}

#[derive(Debug, Deserialize)]
pub struct ImportUrlRequest {
    pub url: String,
    pub title: Option<String>,
    pub tags: Option<String>,
    #[serde(default)]
    pub normalize_audio: bool,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileRequest {
    pub display_name: String,
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordRequest {
    pub current_password: String,
    pub new_password: String,
}
