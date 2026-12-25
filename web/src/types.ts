export type MediaKind = 'image' | 'video' | 'audio';

export type OverlayPosition =
  | 'top-right'
  | 'top-center'
  | 'top-left'
  | 'bottom-right'
  | 'bottom-center'
  | 'bottom-left'
  | 'center'
  | 'random';

export type LangSetting = 'auto' | 'ru' | 'en';
export type ResolvedLang = 'ru' | 'en';

export interface HotkeyConfig {
  skip: string;
  stopAll: string;
  toggleDnd: string;
  toggleWindow: string;
}

export interface HotkeyStatus {
  skipOk: boolean;
  stopAllOk: boolean;
  toggleDndOk: boolean;
  toggleWindowOk: boolean;
  errors: string[];
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  downloadUrl: string | null;
  releaseNotes: string;
  htmlUrl: string;
}

export interface User {
  id: string;
  username: string;
  display_name: string;
  is_admin: boolean;
  dnd?: boolean;
  created_at: string;
  online?: boolean;
}

export interface Invite {
  code: string;
  created_by: string | null;
  used_by: string | null;
  created_at: string;
  used_at: string | null;
}

export interface Room {
  id: string;
  name: string;
  created_by: string;
  member_ids: string[];
  created_at: string;
}

export interface RoomInvite {
  id: string;
  room_id: string;
  room_name: string;
  invited_by: string;
  inviter_name: string;
  created_at: string;
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  is_public: boolean;
  created_by: string;
  creator_name: string;
  meme_ids: string[];
  meme_count: number;
  preview_urls: string[];
  created_at: string;
}

export interface Meme {
  id: string;
  hash: string;
  ext: string;
  mime_type: string;
  media_kind: MediaKind;
  size_bytes: number;
  title: string;
  tags: string;
  uploaded_by: string;
  uploader_name: string;
  is_favorite: boolean;
  media_url: string;
  thumb_url: string | null;
  delivery_count?: number;
  created_at: string;
}

export interface Delivery {
  id: string;
  meme_id: string;
  media_url: string;
  meme_title: string;
  media_kind: MediaKind;
  mime_type: string;
  sender_id: string;
  sender_name: string;
  target_user_id: string | null;
  target_name: string | null;
  target_room_id: string | null;
  target_room_name: string | null;
  caption: string;
  volume: number;
  created_at: string;
}

export interface LeaderEntry {
  id: string;
  name: string;
  count: number;
}

export interface TopMemeEntry {
  id: string;
  title: string;
  media_kind: MediaKind;
  media_url: string;
  thumb_url: string | null;
  count: number;
}

export interface StatsResponse {
  total_memes: number;
  total_deliveries: number;
  total_bytes: number;
  max_total_storage_bytes?: number;
  top_snipers: LeaderEntry[];
  top_targets: LeaderEntry[];
  top_memes: TopMemeEntry[];
}

export interface AdminServerSettings {
  max_total_storage_mb: number;
  max_total_storage_bytes: number;
  used_bytes: number;
  meme_count: number;
  max_upload_mb: number;
}

export interface ActiveProcessInfo {
  exeName: string;
  windowTitle: string;
}

export interface ServerProfile {
  id: string;
  label: string;
  serverUrl: string;
  token: string;
  userId: string;
  username: string;
  displayName: string;
}

export interface HostAddress {
  label: string;
  url: string;
}

export interface LocalHostStatus {
  running: boolean;
  port: number;
  localUrl: string;
  addresses: HostAddress[];
  bootstrapInvite: string | null;
  dataDir: string;
}

export interface LocalHostConfig {
  port: number;
  maxUploadMb: number;
  autoStart: boolean;
}

export interface MonitorInfo {
  name: string;
  label: string;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface OverlaySettings {
  position: OverlayPosition;
  monitorName?: string | null;
  volume: number;
  imageDurationMs: number;
  cooldownSec: number;
  maxQueue: number;
  scale: number;
  opacity: number;
  dnd: boolean;
  dndUntil?: number | null;
  clickToClose: boolean;
  closeToTray: boolean;
  startMinimized?: boolean;
  backgroundService?: boolean;
  deviceMuted?: boolean;
  hotkeys: HotkeyConfig;
  excludedProcesses: string[];
}

export interface OverlayPayload {
  mediaUrl: string;
  mediaKind: MediaKind;
  senderName: string;
  title: string;
  caption: string;
  volume: number;
  imageDurationMs: number;
  scale?: number;
  opacity?: number;
}

export interface OverlayPlayEvent {
  payload: OverlayPayload;
  position: OverlayPosition;
  queueLen: number;
  clickToClose: boolean;
}

export type UpdateStage =
  | 'connecting'
  | 'downloading'
  | 'verifying'
  | 'preparing'
  | 'restarting';

export interface UpdateProgress {
  stage: UpdateStage;
  downloaded: number;
  total: number | null;
  percent: number | null;
}

export type DevicePlatform = 'windows' | 'linux' | 'android' | 'macos' | 'ios' | 'web';

export interface ConnectedDevice {
  device_id: string;
  name: string;
  platform: DevicePlatform;
  can_receive: boolean;
  muted: boolean;
}

export interface DeviceInfo {
  name: string;
  platform: DevicePlatform;
}

export type WsEvent =
  | { event: 'presence'; online_user_ids: string[]; dnd_user_ids?: string[] }
  | { event: 'devices_updated'; devices: ConnectedDevice[] }
  | { event: 'snipe'; delivery: Delivery }
  | { event: 'memes_updated' }
  | { event: 'rooms_updated' }
  | { event: 'collections_updated' }
  | { event: 'users_updated' };
