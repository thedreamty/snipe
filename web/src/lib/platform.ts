import type {
  ActiveProcessInfo,
  HotkeyConfig,
  HotkeyStatus,
  LocalHostConfig,
  LocalHostStatus,
  MonitorInfo,
  OverlayPayload,
  OverlaySettings,
  ServerProfile,
  UpdateInfo,
} from '../types';

const TOKEN_KEY = 'snipe_token';
const SERVER_URL_KEY = 'snipe_server_url';
const SETTINGS_KEY = 'snipe_overlay_settings';
const GITHUB_REPO_KEY = 'snipe_github_repo';
const PROFILES_KEY = 'snipe_profiles';
const ACTIVE_PROFILE_KEY = 'snipe_active_profile_id';
const LOCAL_HOST_KEY = 'snipe_local_host_config';

export const DEFAULT_HOTKEYS: HotkeyConfig = {
  skip: 'Ctrl+Alt+X',
  stopAll: 'Ctrl+Alt+Backspace',
  toggleDnd: 'Ctrl+Alt+D',
  toggleWindow: 'Ctrl+Alt+S',
};

export const DEFAULT_SETTINGS: OverlaySettings = {
  position: 'top-right',
  monitorName: null,
  volume: 0.75,
  imageDurationMs: 5000,
  cooldownSec: 0,
  maxQueue: 10,
  scale: 1.0,
  opacity: 1.0,
  dnd: false,
  dndUntil: null,
  clickToClose: false,
  closeToTray: true,
  hotkeys: { ...DEFAULT_HOTKEYS },
  excludedProcesses: [],
};

export const SUPPORTED_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/ogg',
]);

export const SUPPORTED_MEDIA_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'webm',
  'mp3',
  'ogg',
]);

export function isSupportedMediaFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime && mime !== 'application/octet-stream') {
    return SUPPORTED_MEDIA_MIMES.has(mime);
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return SUPPORTED_MEDIA_EXTS.has(ext);
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getServerUrl(): string {
  const saved = localStorage.getItem(SERVER_URL_KEY);
  if (saved && saved.trim()) {
    return saved.trim().replace(/\/+$/, '');
  }
  if (isTauri()) {
    const envUrl = import.meta.env.VITE_DEFAULT_SERVER_URL?.trim();
    return envUrl ? envUrl.replace(/\/+$/, '') : '';
  }
  return window.location.origin;
}

export function setServerUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (cleaned) {
    localStorage.setItem(SERVER_URL_KEY, cleaned);
  } else {
    localStorage.removeItem(SERVER_URL_KEY);
  }
}

export const GITHUB_REPO_URL = 'https://github.com/thedreamty/snipe';

export function getGithubRepo(): string {
  const saved = localStorage.getItem(GITHUB_REPO_KEY);
  if (saved && saved.trim()) return saved.trim();
  return import.meta.env.VITE_GITHUB_REPO?.trim() || 'thedreamty/snipe';
}

export async function openGithubRepo(): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external_url', { url: GITHUB_REPO_URL });
    return;
  }
  window.open(GITHUB_REPO_URL, '_blank', 'noopener,noreferrer');
}

export function setGithubRepo(repo: string): void {
  const cleaned = repo.trim();
  if (cleaned) {
    localStorage.setItem(GITHUB_REPO_KEY, cleaned);
  } else {
    localStorage.removeItem(GITHUB_REPO_KEY);
  }
}

export function resolveMediaUrl(relativeOrAbs: string, base?: string): string {
  if (relativeOrAbs.startsWith('http://') || relativeOrAbs.startsWith('https://')) {
    return relativeOrAbs;
  }
  const root = (base ?? getServerUrl()).replace(/\/+$/, '');
  return `${root}${relativeOrAbs.startsWith('/') ? '' : '/'}${relativeOrAbs}`;
}

export function formatHostLabel(serverUrl: string): string {
  try {
    return new URL(serverUrl).host;
  } catch {
    return serverUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }
}

export function loadProfiles(): ServerProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is ServerProfile =>
        Boolean(p) &&
        typeof p.id === 'string' &&
        typeof p.serverUrl === 'string' &&
        typeof p.token === 'string' &&
        typeof p.username === 'string'
    );
  } catch {
    return [];
  }
}

export function saveProfiles(profiles: ServerProfile[]): void {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

export function getActiveProfileId(): string | null {
  return localStorage.getItem(ACTIVE_PROFILE_KEY);
}

export function setActiveProfileId(id: string | null): void {
  if (id) {
    localStorage.setItem(ACTIVE_PROFILE_KEY, id);
  } else {
    localStorage.removeItem(ACTIVE_PROFILE_KEY);
  }
}

export function upsertProfile(entry: {
  id?: string;
  label?: string;
  serverUrl: string;
  token: string;
  userId: string;
  username: string;
  displayName: string;
}): { profile: ServerProfile; profiles: ServerProfile[] } {
  const cleanUrl = entry.serverUrl.trim().replace(/\/+$/, '');
  const list = loadProfiles();
  const matchKey = `${cleanUrl.toLowerCase()}|${entry.username.toLowerCase()}`;
  const idx = list.findIndex(
    (p) =>
      (entry.id && p.id === entry.id) ||
      `${p.serverUrl.trim().replace(/\/+$/, '').toLowerCase()}|${p.username.toLowerCase()}` ===
        matchKey
  );
  const existing = idx >= 0 ? list[idx] : null;
  const profile: ServerProfile = {
    id:
      existing?.id ||
      entry.id ||
      (typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    label: entry.label?.trim() || existing?.label || formatHostLabel(cleanUrl),
    serverUrl: cleanUrl,
    token: entry.token,
    userId: entry.userId,
    username: entry.username,
    displayName: entry.displayName,
  };
  const next = idx >= 0 ? list.map((p, i) => (i === idx ? profile : p)) : [...list, profile];
  saveProfiles(next);
  setActiveProfileId(profile.id);
  setServerUrl(cleanUrl);
  setToken(entry.token);
  return { profile, profiles: next };
}

export function activateProfile(id: string): ServerProfile | null {
  const found = loadProfiles().find((p) => p.id === id) || null;
  if (!found) return null;
  setActiveProfileId(found.id);
  setServerUrl(found.serverUrl);
  setToken(found.token);
  return found;
}

export function removeProfile(id: string): {
  profiles: ServerProfile[];
  nextActive: ServerProfile | null;
} {
  const list = loadProfiles();
  const next = list.filter((p) => p.id !== id);
  saveProfiles(next);
  const activeId = getActiveProfileId();
  if (activeId === id) {
    const fallback = next[0] ?? null;
    if (fallback) {
      setActiveProfileId(fallback.id);
      setServerUrl(fallback.serverUrl);
      setToken(fallback.token);
    } else {
      setActiveProfileId(null);
      setToken(null);
    }
    return { profiles: next, nextActive: fallback };
  }
  const current = next.find((p) => p.id === activeId) ?? null;
  return { profiles: next, nextActive: current };
}

export function getWsUrl(token: string): string {
  const root = getServerUrl();
  const wsBase = root.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
  const client = isTauri() ? 'desktop' : 'web';
  return `${wsBase}/api/ws?token=${encodeURIComponent(token)}&client=${client}`;
}

export function loadOverlaySettings(): OverlaySettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, hotkeys: { ...DEFAULT_HOTKEYS } };
    const parsed = JSON.parse(raw) as Partial<OverlaySettings>;
    const rawDndUntil =
      typeof parsed.dndUntil === 'number' && Number.isFinite(parsed.dndUntil)
        ? parsed.dndUntil
        : null;
    const dndExpired = Boolean(parsed.dnd) && rawDndUntil !== null && rawDndUntil <= Date.now();
    return {
      position: parsed.position ?? DEFAULT_SETTINGS.position,
      monitorName:
        typeof parsed.monitorName === 'string' && parsed.monitorName.trim()
          ? parsed.monitorName
          : null,
      volume:
        typeof parsed.volume === 'number'
          ? Math.max(0, Math.min(1, parsed.volume))
          : DEFAULT_SETTINGS.volume,
      imageDurationMs:
        typeof parsed.imageDurationMs === 'number'
          ? Math.max(2000, Math.min(30000, parsed.imageDurationMs))
          : DEFAULT_SETTINGS.imageDurationMs,
      cooldownSec:
        typeof parsed.cooldownSec === 'number'
          ? Math.max(0, Math.min(120, parsed.cooldownSec))
          : DEFAULT_SETTINGS.cooldownSec,
      maxQueue:
        typeof parsed.maxQueue === 'number'
          ? Math.max(1, Math.min(50, Math.round(parsed.maxQueue)))
          : DEFAULT_SETTINGS.maxQueue,
      scale:
        typeof parsed.scale === 'number'
          ? Math.max(0.5, Math.min(1.5, parsed.scale))
          : DEFAULT_SETTINGS.scale,
      opacity:
        typeof parsed.opacity === 'number'
          ? Math.max(0.4, Math.min(1.0, parsed.opacity))
          : DEFAULT_SETTINGS.opacity,
      dnd: dndExpired ? false : Boolean(parsed.dnd),
      dndUntil: dndExpired || !parsed.dnd ? null : rawDndUntil,
      clickToClose: Boolean(parsed.clickToClose),
      closeToTray: parsed.closeToTray !== false,
      hotkeys: {
        skip: parsed.hotkeys?.skip ?? DEFAULT_HOTKEYS.skip,
        stopAll: parsed.hotkeys?.stopAll ?? DEFAULT_HOTKEYS.stopAll,
        toggleDnd: parsed.hotkeys?.toggleDnd ?? DEFAULT_HOTKEYS.toggleDnd,
        toggleWindow: parsed.hotkeys?.toggleWindow ?? DEFAULT_HOTKEYS.toggleWindow,
      },
      excludedProcesses: Array.isArray(parsed.excludedProcesses)
        ? parsed.excludedProcesses.filter((s): s is string => typeof s === 'string')
        : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS, hotkeys: { ...DEFAULT_HOTKEYS } };
  }
}

export function saveOverlaySettings(settings: OverlaySettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  tokenOverride?: string | null,
  baseOverride?: string
): Promise<T> {
  const base = (baseOverride ?? getServerUrl()).replace(/\/+$/, '');
  const token = tokenOverride === undefined ? getToken() : tokenOverride;
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
  });

  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && 'error' in data && String(data.error)) ||
      `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function triggerDesktopOverlay(
  payload: OverlayPayload,
  position: string
): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('trigger_overlay', { payload, position });
}

export async function overlayFinished(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('overlay_finished');
}

export async function skipDesktopOverlay(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('skip_overlay');
}

export async function hideDesktopOverlay(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('hide_overlay');
}

export async function resetDesktopOverlay(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('reset_overlay_state');
}

export async function syncDesktopDnd(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_dnd', { enabled });
}

export async function setDesktopClickToClose(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_click_to_close', { enabled });
}

export async function setDesktopCloseToTray(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_close_to_tray', { enabled });
}

export async function setDesktopMaxQueue(limit: number): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_max_queue', { limit: Math.max(1, Math.min(50, Math.round(limit))) });
}

export async function setDesktopOverlayVolume(volume: number): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_overlay_volume', { volume: Math.max(0, Math.min(1, volume)) });
}

export async function setDesktopOverlayAppearance(
  scale: number,
  opacity: number,
  position?: string
): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_overlay_appearance', {
    scale: Math.max(0.5, Math.min(1.5, scale)),
    opacity: Math.max(0.4, Math.min(1.0, opacity)),
    position: position ?? null,
  });
}

export async function listDesktopMonitors(): Promise<MonitorInfo[]> {
  if (!isTauri()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<MonitorInfo[]>('list_monitors');
}

export async function setDesktopOverlayMonitor(monitorName: string | null): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_overlay_monitor', { monitorName: monitorName || null });
}

export function loadLocalHostConfig(): LocalHostConfig {
  try {
    const raw = localStorage.getItem(LOCAL_HOST_KEY);
    if (!raw) return { port: 8090, maxUploadMb: 25, autoStart: false };
    const parsed = JSON.parse(raw) as Partial<LocalHostConfig>;
    return {
      port:
        typeof parsed.port === 'number' && parsed.port >= 1024 && parsed.port <= 65535
          ? Math.round(parsed.port)
          : 8090,
      maxUploadMb:
        typeof parsed.maxUploadMb === 'number'
          ? Math.max(5, Math.min(100, Math.round(parsed.maxUploadMb)))
          : 25,
      autoStart: Boolean(parsed.autoStart),
    };
  } catch {
    return { port: 8090, maxUploadMb: 25, autoStart: false };
  }
}

export function saveLocalHostConfig(cfg: LocalHostConfig): void {
  localStorage.setItem(LOCAL_HOST_KEY, JSON.stringify(cfg));
}

export async function getLocalHostStatus(): Promise<LocalHostStatus | null> {
  if (!isTauri()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<LocalHostStatus>('get_local_host_status');
}

export async function startLocalHost(
  port: number,
  maxUploadMb: number
): Promise<LocalHostStatus> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<LocalHostStatus>('start_local_host', { port, maxUploadMb });
}

export async function stopLocalHost(): Promise<LocalHostStatus> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<LocalHostStatus>('stop_local_host');
}

export async function openLocalHostDataDir(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_local_host_data_dir');
}

export async function setDesktopTrayLang(lang: 'ru' | 'en'): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_tray_lang', { lang });
}

export async function listActiveProcesses(): Promise<ActiveProcessInfo[]> {
  if (!isTauri()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ActiveProcessInfo[]>('list_active_processes');
}

export async function setDesktopExcludedProcesses(processesList: string[]): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_excluded_processes', { processesList });
}

export async function updateDesktopShortcuts(config: HotkeyConfig): Promise<HotkeyStatus | null> {
  if (!isTauri()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<HotkeyStatus>('update_shortcuts', { config });
}

export async function getDesktopAutostart(): Promise<boolean> {
  if (!isTauri()) return false;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<boolean>('get_autostart');
}

export async function setDesktopAutostart(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_autostart', { enabled });
}

export async function getDesktopVersion(): Promise<string> {
  if (!isTauri()) return 'web';
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('get_app_version');
}

export async function checkDesktopUpdate(repo: string): Promise<UpdateInfo> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<UpdateInfo>('check_update', { repo });
}

export async function installDesktopUpdate(downloadUrl: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('install_update', { downloadUrl });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatRelativeTime(iso: string, lang: 'ru' | 'en' = 'en'): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (lang === 'ru') {
    if (diffSec < 60) return `${diffSec} с назад`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} мин назад`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} ч назад`;
    const diffDay = Math.floor(diffHr / 24);
    return `${diffDay} д назад`;
  }
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
