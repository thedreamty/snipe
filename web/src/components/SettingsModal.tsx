import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowDownToLine,
  Bell,
  Check,
  Copy,
  Dices,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Gamepad2,
  Globe,
  Hand,
  HardDrive,
  KeyRound,
  Keyboard,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Minimize2,
  Monitor,
  MousePointerClick,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Shield,
  ShieldOff,
  SlidersHorizontal,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import {
  ApiError,
  DEFAULT_HOTKEYS,
  apiFetch,
  canAndroidDrawOverlays,
  checkDesktopUpdate,
  formatBytes,
  getDesktopAutostart,
  getDesktopAutostartMinimized,
  getDesktopVersion,
  getGithubRepo,
  getServerUrl,
  hasAndroidNotificationPermission,
  hasAndroidOverlayBridge,
  installDesktopUpdate,
  isAndroidIgnoringBatteryOptimizations,
  isAndroidOverlayServiceRunning,
  isDesktopApp,
  isLinuxPlatform,
  isMobileApp,
  isTauri,
  listActiveProcesses,
  listDesktopMonitors,
  onUpdateProgress,
  openConfigDir,
  openGithubRepo,
  openReleasePage,
  requestAndroidIgnoreBatteryOptimizations,
  requestAndroidNotificationPermission,
  requestAndroidOverlayPermission,
  resolveMediaUrl,
  saveOverlaySettings,
  setDesktopAutostart,
  setDesktopClickToClose,
  setDesktopCloseToTray,
  setDesktopExcludedProcesses,
  setDesktopMaxQueue,
  setDesktopOverlayAppearance,
  setDesktopOverlayMonitor,
  setDesktopOverlayVolume,
  setGithubRepo,
  showAndroidTestOverlay,
  syncDesktopDnd,
  triggerDesktopOverlay,
  updateDesktopShortcuts,
} from '../lib/platform';
import { ReleaseNotes } from './ReleaseNotes';
import { LocalHostPanel } from './LocalHostPanel';
import { GithubIcon } from './TitleBar';
import type { I18nDict } from '../lib/i18n';
import type {
  ActiveProcessInfo,
  AdminServerSettings,
  HotkeyConfig,
  Invite,
  LangSetting,
  Meme,
  MonitorInfo,
  OverlayPosition,
  OverlaySettings,
  ResolvedLang,
  ServerProfile,
  UpdateInfo,
  UpdateProgress,
  UpdateStage,
  User,
} from '../types';

export type SettingsTab =
  | 'general'
  | 'host'
  | 'updates'
  | 'overlay'
  | 'hotkeys'
  | 'autodnd'
  | 'account'
  | 'privacy'
  | 'profiles'
  | 'users'
  | 'invites'
  | 'storage';
type InviteFilter = 'active' | 'used' | 'all';

interface Props {
  t: I18nDict;
  resolvedLang: ResolvedLang;
  langSetting: LangSetting;
  onLangChange: (next: LangSetting) => void;
  user: User;
  users: User[];
  onlineIds: Set<string>;
  onUsersMutated: () => void;
  onProfileUpdated?: (updated: User) => void;
  profiles: ServerProfile[];
  activeProfileId: string | null;
  onSwitchProfile: (profile: ServerProfile) => void;
  onAddProfile: () => void;
  onDeleteProfile: (id: string) => void;
  blockedIds: Set<string>;
  onToggleBlock: (userId: string) => void;
  onSetBlocks: (blockedUserIds: string[]) => void;
  settings: OverlaySettings;
  sampleMeme: Meme | null;
  onSettingsChange: (next: OverlaySettings) => void;
  onLogoutAll: () => void;
  onSignOut?: () => void;
  initialTab?: SettingsTab;
  initialUpdateInfo?: UpdateInfo | null;
  onUpdateInfoFound?: (info: UpdateInfo) => void;
  localHostRunning?: boolean;
  onLocalHostRunningChange?: (running: boolean) => void;
  onConnectLocalHost?: (url: string, inviteCode?: string | null) => void;
  onOpenWhatsNew: () => void;
  onClose: () => void;
}

function sliderStyle(value: number, min: number, max: number): CSSProperties {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return { '--pct': `${pct}%` } as CSSProperties;
}

const DESKTOP_POSITION_SQUARES: { id: OverlayPosition; className: string }[] = [
  { id: 'top-left', className: 'top-3 left-3' },
  { id: 'top-center', className: 'top-3 left-1/2 -translate-x-1/2' },
  { id: 'top-right', className: 'top-3 right-3' },
  { id: 'center', className: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2' },
  { id: 'bottom-left', className: 'bottom-3 left-3' },
  { id: 'bottom-center', className: 'bottom-3 left-1/2 -translate-x-1/2' },
  { id: 'bottom-right', className: 'bottom-3 right-3' },
];

const PHONE_TOP_POSITIONS: OverlayPosition[] = ['top-left', 'top-center', 'top-right'];
const PHONE_BOTTOM_POSITIONS: OverlayPosition[] = ['bottom-left', 'bottom-center', 'bottom-right'];

function positionLabel(t: I18nDict, pos: OverlayPosition): string {
  switch (pos) {
    case 'top-left':
      return t.posTopLeft;
    case 'top-center':
      return t.posTopCenter;
    case 'top-right':
      return t.posTopRight;
    case 'center':
      return t.posCenter;
    case 'bottom-left':
      return t.posBottomLeft;
    case 'bottom-center':
      return t.posBottomCenter;
    case 'bottom-right':
      return t.posBottomRight;
    case 'random':
      return t.posRandom;
  }
}

function keyEventToCombo(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let main = e.key;
  if (main === ' ') main = 'Space';
  else if (main.length === 1) main = main.toUpperCase();
  else if (main === 'Escape') return null;

  if (parts.length === 0) return null;
  parts.push(main);
  return parts.join('+');
}

export function SettingsModal({
  t,
  resolvedLang,
  langSetting,
  onLangChange,
  user,
  users,
  onlineIds,
  onUsersMutated,
  onProfileUpdated,
  profiles,
  activeProfileId,
  onSwitchProfile,
  onAddProfile,
  onDeleteProfile,
  blockedIds,
  onToggleBlock,
  onSetBlocks,
  settings,
  sampleMeme,
  onSettingsChange,
  onLogoutAll,
  onSignOut,
  initialTab: initialTabProp,
  initialUpdateInfo = null,
  onUpdateInfoFound,
  localHostRunning = false,
  onLocalHostRunningChange,
  onConnectLocalHost,
  onOpenWhatsNew,
  onClose,
}: Props) {
  const desktop = isDesktopApp();
  const mobile = isMobileApp();
  const linux = isLinuxPlatform();
  const nativeApp = isTauri();
  const lastFixedPosRef = useRef<OverlayPosition>(
    settings.position === 'random' ? 'top-right' : settings.position
  );
  if (settings.position !== 'random') {
    lastFixedPosRef.current = settings.position;
  }
  const defaultTab: SettingsTab = initialTabProp ?? (nativeApp ? 'overlay' : 'general');
  const [androidOverlayAllowed, setAndroidOverlayAllowed] = useState<boolean>(() =>
    mobile && hasAndroidOverlayBridge() ? canAndroidDrawOverlays() : false
  );
  const [androidNotifAllowed, setAndroidNotifAllowed] = useState<boolean>(() =>
    mobile && hasAndroidOverlayBridge() ? hasAndroidNotificationPermission() : false
  );
  const [androidBatteryFree, setAndroidBatteryFree] = useState<boolean>(() =>
    mobile && hasAndroidOverlayBridge() ? isAndroidIgnoringBatteryOptimizations() : false
  );
  const [androidServiceActive, setAndroidServiceActive] = useState<boolean>(() =>
    mobile && hasAndroidOverlayBridge() ? isAndroidOverlayServiceRunning() : false
  );

  useEffect(() => {
    if (!mobile || !hasAndroidOverlayBridge()) return;
    const syncPerm = () => {
      setAndroidOverlayAllowed(canAndroidDrawOverlays());
      setAndroidNotifAllowed(hasAndroidNotificationPermission());
      setAndroidBatteryFree(isAndroidIgnoringBatteryOptimizations());
      setAndroidServiceActive(isAndroidOverlayServiceRunning());
    };
    syncPerm();
    window.addEventListener('focus', syncPerm);
    document.addEventListener('visibilitychange', syncPerm);
    const timer = window.setInterval(syncPerm, 1500);
    return () => {
      window.removeEventListener('focus', syncPerm);
      document.removeEventListener('visibilitychange', syncPerm);
      window.clearInterval(timer);
    };
  }, [mobile]);
  const [activeTab, setActiveTab] = useState<SettingsTab>(defaultTab);

  // Invites
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteFilter, setInviteFilter] = useState<InviteFilter>('active');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Admin user management
  const [userSearch, setUserSearch] = useState('');
  const [userActionBusy, setUserActionBusy] = useState<string | null>(null);
  const [userActionMsg, setUserActionMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);

  // Account profile & password
  const [nickInput, setNickInput] = useState(user.display_name);
  const [nickBusy, setNickBusy] = useState(false);
  const [nickMsg, setNickMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showCurPw, setShowCurPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Admin storage settings
  const [storageSettings, setStorageSettings] = useState<AdminServerSettings | null>(null);
  const [storageInputMb, setStorageInputMb] = useState<string>('');
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageSaving, setStorageSaving] = useState(false);
  const [storageMsg, setStorageMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Desktop options
  const [autostart, setAutostart] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [recordingKey, setRecordingKey] = useState<keyof HotkeyConfig | null>(null);
  const [hotkeyErrors, setHotkeyErrors] = useState<string[]>([]);

  // Auto-DND process list
  const [activeApps, setActiveApps] = useState<ActiveProcessInfo[]>([]);
  const [manualProc, setManualProc] = useState('');
  const [loadingApps, setLoadingApps] = useState(false);

  // Updater
  const [appVersion, setAppVersion] = useState('1.3.0');
  const [repoInput, setRepoInput] = useState(getGithubRepo());
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(initialUpdateInfo);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  useEffect(() => {
    if (!nativeApp) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    onUpdateProgress((p) => {
      if (active) setUpdateProgress(p);
    })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, [nativeApp]);

  useEffect(() => {
    if (desktop) {
      Promise.all([getDesktopAutostart(), getDesktopAutostartMinimized()])
        .then(([autoOn, minOn]) => {
          setAutostart(autoOn);
          if (autoOn && minOn && !settings.startMinimized) {
            update({ startMinimized: true });
          }
        })
        .catch(() => {});
    }
    if (nativeApp) {
      getDesktopVersion()
        .then(setAppVersion)
        .catch(() => {});
    }
    if (!user.is_admin) return;
    apiFetch<{ invites: Invite[] }>('/api/invites')
      .then((res) => setInvites(res.invites))
      .catch(() => {});
  }, [desktop, nativeApp, user.is_admin]);

  useEffect(() => {
    if (!recordingKey) return;
    const onKeyDown = async (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingKey(null);
        return;
      }
      const combo = keyEventToCombo(e);
      if (!combo) return;

      const nextHotkeys = { ...settings.hotkeys, [recordingKey]: combo };
      const next = { ...settings, hotkeys: nextHotkeys };
      onSettingsChange(next);
      saveOverlaySettings(next);
      setRecordingKey(null);

      const status = await updateDesktopShortcuts(nextHotkeys).catch(() => null);
      if (status) {
        setHotkeyErrors(status.errors);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingKey, settings, onSettingsChange]);

  const hotkeyFields: { key: keyof HotkeyConfig; label: string }[] = [
    { key: 'skip', label: t.hkSkip },
    { key: 'stopAll', label: t.hkStopAll },
    { key: 'toggleDnd', label: t.hkToggleDnd },
    { key: 'toggleWindow', label: t.hkToggleWindow },
  ];

  useEffect(() => {
    setNickInput(user.display_name);
  }, [user.display_name]);

  async function handleSaveNickname() {
    const clean = nickInput.trim();
    if (clean.length < 2) {
      setNickMsg({ kind: 'err', text: t.nicknameMinError });
      return;
    }
    setNickBusy(true);
    setNickMsg(null);
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ display_name: clean }),
      });
      setNickInput(res.user.display_name);
      onProfileUpdated?.(res.user);
      setNickMsg({ kind: 'ok', text: t.profileSaved });
    } catch (err) {
      setNickMsg({
        kind: 'err',
        text:
          err instanceof ApiError && err.isUnsupported
            ? t.serverUpdateRequired
            : err instanceof Error
              ? err.message
              : 'Failed to update nickname',
      });
    } finally {
      setNickBusy(false);
    }
  }

  async function handleChangePassword() {
    setPwMsg(null);
    if (!curPw) {
      setPwMsg({ kind: 'err', text: t.currentPassword });
      return;
    }
    if (newPw.length < 8) {
      setPwMsg({ kind: 'err', text: t.passwordMinHint });
      return;
    }
    if (newPw !== confirmPw) {
      setPwMsg({ kind: 'err', text: t.passwordMismatch });
      return;
    }
    setPwBusy(true);
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: curPw,
          new_password: newPw,
        }),
      });
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
      setShowCurPw(false);
      setShowNewPw(false);
      setShowConfirmPw(false);
      setPwMsg({ kind: 'ok', text: t.passwordChanged });
    } catch (err) {
      setPwMsg({
        kind: 'err',
        text:
          err instanceof ApiError && err.isUnsupported
            ? t.serverUpdateRequired
            : err instanceof Error
              ? err.message
              : 'Failed to change password',
      });
    } finally {
      setPwBusy(false);
    }
  }

  useEffect(() => {
    if (desktop && activeTab === 'autodnd') {
      void refreshActiveApps();
    }
  }, [desktop, activeTab]);

  useEffect(() => {
    if (desktop && activeTab === 'overlay') {
      listDesktopMonitors()
        .then(setMonitors)
        .catch(() => {});
    }
  }, [desktop, activeTab]);

  useEffect(() => {
    if (!user.is_admin || activeTab !== 'storage') return;
    let cancelled = false;
    setStorageLoading(true);
    setStorageMsg(null);
    apiFetch<AdminServerSettings>('/api/admin/settings')
      .then((res) => {
        if (cancelled) return;
        setStorageSettings(res);
        setStorageInputMb(String(res.max_total_storage_mb));
      })
      .catch((err) => {
        if (cancelled) return;
        setStorageMsg({
          kind: 'err',
          text:
            err instanceof ApiError && err.isUnsupported
              ? t.serverUpdateRequired
              : err instanceof Error
                ? err.message
                : 'Failed to load settings',
        });
      })
      .finally(() => {
        if (!cancelled) setStorageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.is_admin, activeTab]);

  async function handleSaveStorageLimit() {
    const parsed = parseInt(storageInputMb.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 64 || parsed > 1_048_576) {
      setStorageMsg({ kind: 'err', text: t.storageLimitInvalid });
      return;
    }
    setStorageSaving(true);
    setStorageMsg(null);
    try {
      const res = await apiFetch<AdminServerSettings>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ max_total_storage_mb: parsed }),
      });
      setStorageSettings(res);
      setStorageInputMb(String(res.max_total_storage_mb));
      setStorageMsg({ kind: 'ok', text: t.storageLimitSaved });
    } catch (err) {
      setStorageMsg({
        kind: 'err',
        text:
          err instanceof ApiError && err.isUnsupported
            ? t.serverUpdateRequired
            : err instanceof Error
              ? err.message
              : 'Failed to save storage limit',
      });
    } finally {
      setStorageSaving(false);
    }
  }

  async function refreshActiveApps() {
    setLoadingApps(true);
    try {
      const list = await listActiveProcesses();
      setActiveApps(list);
    } finally {
      setLoadingApps(false);
    }
  }

  function addExcludedProcess(raw: string) {
    const clean = raw.trim().toLowerCase();
    if (!clean) return;
    if (settings.excludedProcesses.includes(clean)) return;
    const nextList = [...settings.excludedProcesses, clean];
    update({ excludedProcesses: nextList });
    setDesktopExcludedProcesses(nextList).catch(() => {});
  }

  function removeExcludedProcess(name: string) {
    const nextList = settings.excludedProcesses.filter((p) => p !== name);
    update({ excludedProcesses: nextList });
    setDesktopExcludedProcesses(nextList).catch(() => {});
  }

  const tabGroups: {
    label: string;
    items: { id: SettingsTab; label: string; icon: typeof Monitor }[];
  }[] = [
    {
      label: t.sgApp,
      items: [
        { id: 'general', label: t.stGeneral, icon: SlidersHorizontal },
        ...(desktop
          ? [{ id: 'host' as SettingsTab, label: t.stSelfHost, icon: Server }]
          : []),
        ...(nativeApp
          ? [{ id: 'updates' as SettingsTab, label: t.stUpdates, icon: Download }]
          : []),
      ],
    },
    ...(nativeApp
      ? [
          {
            label: t.sgOverlay,
            items: [
              { id: 'overlay' as SettingsTab, label: t.stOverlay, icon: Monitor },
              ...(desktop
                ? [
                    { id: 'hotkeys' as SettingsTab, label: t.stHotkeys, icon: Keyboard },
                    { id: 'autodnd' as SettingsTab, label: t.stAutoDnd, icon: Gamepad2 },
                  ]
                : []),
            ],
          },
        ]
      : []),
    {
      label: t.sgAccount,
      items: [
        { id: 'account' as SettingsTab, label: t.stAccount, icon: UserRound },
        { id: 'privacy', label: t.stPrivacy, icon: Shield },
        { id: 'profiles', label: t.stProfiles, icon: Server },
      ],
    },
    ...(user.is_admin
      ? [
          {
            label: t.sgAdmin,
            items: [
              { id: 'users' as SettingsTab, label: t.stUsers, icon: Users },
              { id: 'invites' as SettingsTab, label: t.stInvites, icon: KeyRound },
              { id: 'storage' as SettingsTab, label: t.stStorage, icon: HardDrive },
            ],
          },
        ]
      : []),
  ];

  const sortedAdminUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return [...users]
      .filter((u) => {
        if (!q) return true;
        return (
          u.display_name.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.is_admin !== b.is_admin) return a.is_admin ? -1 : 1;
        const ao = onlineIds.has(a.id) ? 1 : 0;
        const bo = onlineIds.has(b.id) ? 1 : 0;
        if (ao !== bo) return bo - ao;
        return a.display_name.localeCompare(b.display_name);
      });
  }, [users, onlineIds, userSearch]);

  function flashUserMsg(kind: 'ok' | 'err', text: string) {
    setUserActionMsg({ kind, text });
    window.setTimeout(() => {
      setUserActionMsg((cur) => (cur?.text === text ? null : cur));
    }, 2600);
  }

  async function handleAdminToggleAdmin(target: User) {
    setUserActionBusy(target.id);
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_admin: !target.is_admin }),
      });
      onUsersMutated();
      flashUserMsg('ok', t.userUpdated);
    } catch (err) {
      flashUserMsg('err', err instanceof Error ? err.message : 'Error');
    } finally {
      setUserActionBusy(null);
    }
  }

  async function handleAdminKickSessions(target: User) {
    setUserActionBusy(target.id);
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(target.id)}/revoke-sessions`, {
        method: 'POST',
      });
      onUsersMutated();
      flashUserMsg('ok', t.sessionsRevoked);
    } catch (err) {
      flashUserMsg('err', err instanceof Error ? err.message : 'Error');
    } finally {
      setUserActionBusy(null);
    }
  }

  async function handleAdminDeleteUser(target: User) {
    if (confirmDeleteUserId !== target.id) {
      setConfirmDeleteUserId(target.id);
      return;
    }
    setUserActionBusy(target.id);
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
      });
      setConfirmDeleteUserId(null);
      onUsersMutated();
      flashUserMsg('ok', t.userDeleted);
    } catch (err) {
      flashUserMsg('err', err instanceof Error ? err.message : 'Error');
    } finally {
      setUserActionBusy(null);
    }
  }

  const filteredInvites = useMemo(() => {
    return invites.filter((inv) => {
      if (inviteFilter === 'active') return !inv.used_by;
      if (inviteFilter === 'used') return Boolean(inv.used_by);
      return true;
    });
  }, [invites, inviteFilter]);

  const activeCount = useMemo(() => invites.filter((i) => !i.used_by).length, [invites]);
  const usedCount = invites.length - activeCount;

  function update(patch: Partial<OverlaySettings>) {
    const next = { ...settings, ...patch };
    onSettingsChange(next);
    saveOverlaySettings(next);
    if (patch.dnd !== undefined) {
      syncDesktopDnd(patch.dnd).catch(() => {});
    }
    if (patch.clickToClose !== undefined) {
      setDesktopClickToClose(patch.clickToClose).catch(() => {});
    }
    if (patch.closeToTray !== undefined) {
      setDesktopCloseToTray(patch.closeToTray).catch(() => {});
    }
    if (patch.maxQueue !== undefined) {
      setDesktopMaxQueue(patch.maxQueue).catch(() => {});
    }
    if (patch.volume !== undefined) {
      setDesktopOverlayVolume(patch.volume).catch(() => {});
    }
    if (patch.scale !== undefined || patch.opacity !== undefined || patch.position !== undefined) {
      setDesktopOverlayAppearance(next.scale, next.opacity, next.position).catch(() => {});
    }
  }

  async function handleResetHotkeys() {
    const nextHotkeys = { ...DEFAULT_HOTKEYS };
    const next = { ...settings, hotkeys: nextHotkeys };
    onSettingsChange(next);
    saveOverlaySettings(next);
    setRecordingKey(null);
    const status = await updateDesktopShortcuts(nextHotkeys).catch(() => null);
    setHotkeyErrors(status ? status.errors : []);
  }

  async function handleToggleAutostart() {
    setAutostartBusy(true);
    try {
      const next = !autostart;
      await setDesktopAutostart(next, Boolean(settings.startMinimized));
      setAutostart(next);
    } finally {
      setAutostartBusy(false);
    }
  }

  async function handleToggleStartMinimized() {
    const next = !settings.startMinimized;
    update({ startMinimized: next });
    if (!autostart) return;
    setAutostartBusy(true);
    try {
      await setDesktopAutostart(true, next);
    } finally {
      setAutostartBusy(false);
    }
  }

  async function handleGenerateInvite() {
    setCreatingInvite(true);
    setInviteError(null);
    try {
      const res = await apiFetch<{ invite: Invite }>('/api/invites', { method: 'POST' });
      setInvites((prev) => [res.invite, ...prev]);
      setInviteFilter('active');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Error');
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleRevokeInvite(code: string) {
    try {
      await apiFetch(`/api/invites/${encodeURIComponent(code)}`, { method: 'DELETE' });
      setInvites((prev) => prev.filter((i) => i.code !== code));
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleCopy(text: string, marker: string) {
    await navigator.clipboard.writeText(text);
    setCopiedKey(marker);
    window.setTimeout(() => setCopiedKey(null), 1300);
  }

  async function handleTestOverlay() {
    if (!sampleMeme) return;
    const payload = {
      mediaUrl: resolveMediaUrl(sampleMeme.media_url),
      mediaKind: sampleMeme.media_kind,
      senderName: user.display_name,
      title: sampleMeme.title,
      caption: 'Overlay test',
      volume: settings.volume,
      imageDurationMs: settings.imageDurationMs,
      scale: settings.scale,
      opacity: settings.opacity,
    };
    if (mobile && hasAndroidOverlayBridge()) {
      if (!canAndroidDrawOverlays()) {
        requestAndroidNotificationPermission();
        requestAndroidOverlayPermission();
        return;
      }
      showAndroidTestOverlay(payload);
      return;
    }
    await triggerDesktopOverlay(payload, settings.position);
  }

  function extractErrorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'string' && err.trim()) return err.trim();
    if (err instanceof Error && err.message.trim()) return err.message.trim();
    if (err && typeof err === 'object' && 'message' in err) {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.trim()) return msg.trim();
    }
    return fallback;
  }

  function updateStageLabel(stage: UpdateStage): string {
    switch (stage) {
      case 'connecting':
        return t.updateStageConnecting;
      case 'downloading':
        return t.updateStageDownloading;
      case 'verifying':
        return t.updateStageVerifying;
      case 'preparing':
        return t.updateStagePreparing;
      case 'restarting':
        return mobile ? t.updateStageRestartingMobile : t.updateStageRestarting;
    }
  }

  function updateStepIndex(stage: UpdateStage): number {
    switch (stage) {
      case 'connecting':
        return 0;
      case 'downloading':
        return 1;
      case 'verifying':
        return 2;
      case 'preparing':
      case 'restarting':
        return 3;
    }
  }

  async function handleCheckUpdates() {
    const repo = repoInput.trim();
    if (!repo) {
      setUpdateError(t.repoHint);
      return;
    }
    setGithubRepo(repo);
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const info = await checkDesktopUpdate(repo);
      setUpdateInfo(info);
      onUpdateInfoFound?.(info);
    } catch (err) {
      setUpdateError(extractErrorMessage(err, t.updateCheckFailed));
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleInstallUpdate() {
    if (!updateInfo?.downloadUrl) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    setUpdateProgress({
      stage: 'connecting',
      downloaded: 0,
      total: null,
      percent: null,
    });
    try {
      await installDesktopUpdate(updateInfo.downloadUrl);
      if (mobile) {
        window.setTimeout(() => {
          setInstallingUpdate(false);
          setUpdateProgress(null);
        }, 1200);
      }
    } catch (err) {
      setUpdateError(extractErrorMessage(err, t.updateInstallFailed));
      setInstallingUpdate(false);
      setUpdateProgress(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-full sm:max-w-[760px] sm:h-[590px] sm:max-h-[88vh] flex flex-col bg-[#0A0A0A] sm:border border-[#262626] rounded-none sm:rounded-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#1E1E1E] shrink-0 modal-safe-top">
          <span className="text-[15px] font-semibold text-white">{t.settings}</span>
          <button
            type="button"
            onClick={onClose}
            className="text-[#777777] hover:text-white transition-colors duration-75"
            aria-label={t.close}
          >
            <X className="w-5 h-5" strokeWidth={2.2} />
          </button>
        </div>

        {/* Fixed 2-column body: Grouped sidebar + Right scrolling pane */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          <nav className="sm:w-52 shrink-0 bg-[#050505] border-b sm:border-b-0 sm:border-r border-[#1A1A1A] px-3 py-2 sm:p-3 flex sm:flex-col gap-1.5 sm:gap-3.5 overflow-x-auto sm:overflow-y-auto no-scrollbar">
            {tabGroups.map((group) => (
              <div key={group.label} className="flex sm:flex-col gap-1 shrink-0">
                <div className="hidden sm:block text-[10px] font-mono-ui uppercase tracking-[0.14em] text-[#555555] px-2.5 pb-0.5">
                  {group.label}
                </div>
                {group.items.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`h-9 px-2.5 rounded-lg text-[13px] font-medium shrink-0 flex items-center justify-between gap-2 transition-all duration-75 ${
                        active
                          ? 'bg-white text-black font-semibold'
                          : 'text-[#888888] hover:text-white hover:bg-[#141414]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                        <span className="truncate">{tab.label}</span>
                      </span>
                      {tab.id === 'host' && localHostRunning && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            active ? 'bg-black' : 'bg-white'
                          }`}
                        />
                      )}
                      {tab.id === 'updates' && updateInfo?.updateAvailable && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            active ? 'bg-black' : 'bg-white'
                          }`}
                        />
                      )}
                      {tab.id === 'users' && users.length > 0 && (
                        <span
                          className={`text-[11px] font-mono-ui px-1.5 py-0.5 rounded shrink-0 leading-none ${
                            active ? 'bg-black/15 text-black' : 'bg-[#1A1A1A] text-[#AAAAAA]'
                          }`}
                        >
                          {users.length}
                        </span>
                      )}
                      {tab.id === 'invites' && activeCount > 0 && (
                        <span
                          className={`text-[11px] font-mono-ui px-1.5 py-0.5 rounded shrink-0 leading-none ${
                            active ? 'bg-black/15 text-black' : 'bg-[#1A1A1A] text-[#AAAAAA]'
                          }`}
                        >
                          {activeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Tab body */}
          <div className="flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto overflow-x-hidden modal-safe-bottom">
          <div key={activeTab} className="animate-tab-enter space-y-5">
          {activeTab === 'overlay' && nativeApp && (
            <>
              {mobile && hasAndroidOverlayBridge() && (
                <div className="bg-black border border-[#262626] rounded-xl overflow-hidden divide-y divide-[#1A1A1A]">
                  <button
                    type="button"
                    onClick={() => update({ backgroundService: settings.backgroundService === false })}
                    className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[#0D0D0D] transition-colors duration-75"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-semibold text-white">
                          {t.androidServiceTitle}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono-ui uppercase tracking-wider border ${
                            androidServiceActive
                              ? 'bg-white/10 border-white/30 text-white'
                              : 'bg-[#111111] border-[#262626] text-[#777777]'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              androidServiceActive ? 'bg-white' : 'bg-[#555555]'
                            }`}
                          />
                          {androidServiceActive ? t.androidServiceActive : t.androidServiceStopped}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#777777] mt-1">
                        {t.androidServiceHint}
                      </div>
                    </div>
                    <span
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
                        settings.backgroundService !== false
                          ? 'bg-white justify-end'
                          : 'bg-[#222222] justify-start'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full ${
                          settings.backgroundService !== false ? 'bg-black' : 'bg-[#888888]'
                        }`}
                      />
                    </span>
                  </button>

                  <div className="p-3.5 sm:px-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#EDEDED]">
                        {t.androidOverlayPermTitle}
                      </div>
                      <div className="text-[11px] text-[#777777] mt-0.5">
                        {t.androidOverlayPermHint}
                      </div>
                    </div>
                    {androidOverlayAllowed ? (
                      <span className="h-8 px-3 rounded-lg bg-[#141414] border border-[#2E2E2E] text-[12px] font-mono-ui text-white inline-flex items-center gap-1.5 shrink-0">
                        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                        <span>{t.androidOverlayPermGranted}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requestAndroidOverlayPermission()}
                        className="h-8 px-3.5 rounded-lg bg-white hover:bg-[#E5E5E5] text-black text-[12px] font-semibold shrink-0 transition-all duration-75"
                      >
                        {t.androidOverlayPermGrant}
                      </button>
                    )}
                  </div>

                  <div className="p-3.5 sm:px-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#EDEDED] inline-flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-[#AAAAAA]" strokeWidth={2.2} />
                        <span>{t.androidNotifPermTitle}</span>
                      </div>
                      <div className="text-[11px] text-[#777777] mt-0.5">
                        {t.androidNotifPermHint}
                      </div>
                    </div>
                    {androidNotifAllowed ? (
                      <span className="h-8 px-3 rounded-lg bg-[#141414] border border-[#2E2E2E] text-[12px] font-mono-ui text-white inline-flex items-center gap-1.5 shrink-0">
                        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                        <span>{t.androidOverlayPermGranted}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requestAndroidNotificationPermission()}
                        className="h-8 px-3.5 rounded-lg bg-white hover:bg-[#E5E5E5] text-black text-[12px] font-semibold shrink-0 transition-all duration-75"
                      >
                        {t.androidOverlayPermGrant}
                      </button>
                    )}
                  </div>

                  <div className="p-3.5 sm:px-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#EDEDED] inline-flex items-center gap-1.5">
                        <Power className="w-3.5 h-3.5 text-[#AAAAAA]" strokeWidth={2.2} />
                        <span>{t.androidBatteryTitle}</span>
                      </div>
                      <div className="text-[11px] text-[#777777] mt-0.5">
                        {t.androidBatteryHint}
                      </div>
                    </div>
                    {androidBatteryFree ? (
                      <span className="h-8 px-3 rounded-lg bg-[#141414] border border-[#2E2E2E] text-[12px] font-mono-ui text-white inline-flex items-center gap-1.5 shrink-0">
                        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                        <span>{t.androidBatteryOk}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requestAndroidIgnoreBatteryOptimizations()}
                        className="h-8 px-3.5 rounded-lg border border-[#333333] hover:border-[#666666] bg-[#141414] text-white text-[12px] font-medium shrink-0 transition-all duration-75"
                      >
                        {t.androidBatteryAllow}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {desktop && monitors.length > 1 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                    <Monitor className="w-4 h-4" strokeWidth={2.2} />
                    <span>{t.overlayMonitor}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        update({ monitorName: null });
                        setDesktopOverlayMonitor(null).catch(() => {});
                      }}
                      className={`h-9 px-3 rounded-lg text-[12px] font-mono-ui border transition-all duration-75 ${
                        !settings.monitorName
                          ? 'bg-white text-black border-white font-semibold'
                          : 'bg-black text-[#AAAAAA] border-[#262626] hover:border-[#4A4A4A] hover:text-white'
                      }`}
                    >
                      {t.primaryMonitor}
                    </button>
                    {monitors.map((m) => {
                      const active = settings.monitorName === m.name;
                      return (
                        <button
                          key={m.name}
                          type="button"
                          onClick={() => {
                            update({ monitorName: m.name });
                            setDesktopOverlayMonitor(m.name).catch(() => {});
                          }}
                          className={`h-9 px-3 rounded-lg text-[12px] font-mono-ui border transition-all duration-75 ${
                            active
                              ? 'bg-white text-black border-white font-semibold'
                              : 'bg-black text-[#AAAAAA] border-[#262626] hover:border-[#4A4A4A] hover:text-white'
                          }`}
                        >
                          {m.label}
                          {m.isPrimary ? ` · ${t.primaryMonitor}` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] shrink-0">
                    {t.screenCorner}
                  </span>
                  <span className="text-[11px] font-mono-ui px-2 py-0.5 rounded bg-[#141414] border border-[#2A2A2A] text-white truncate">
                    {positionLabel(t, settings.position)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleTestOverlay}
                  disabled={!sampleMeme}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-[12px] font-semibold bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-40 text-black rounded-lg shrink-0 transition-all duration-75"
                >
                  <Play className="w-3.5 h-3.5" strokeWidth={2} />
                  <span>{t.testOverlay}</span>
                </button>
              </div>

              {mobile ? (
                /* Vertical Smartphone Position Picker (7 zones) */
                <div className="flex justify-center py-1">
                  <div className="relative w-[224px] aspect-[9/16] bg-black border-2 border-[#2C2C2C] rounded-[30px] overflow-hidden shadow-[0_0_40px_rgba(0,0,0,0.65)]">
                    {/* Top camera pill */}
                    <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-14 h-3 rounded-full bg-[#161616] border border-[#262626] pointer-events-none" />
                    {/* Watermark */}
                    {settings.position === 'random' ? (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-black text-[11px] font-mono-ui font-semibold shadow-[0_0_24px_rgba(255,255,255,0.2)]">
                          <Dices className="w-3.5 h-3.5" strokeWidth={2.3} />
                          <span>{t.posRandom}</span>
                        </span>
                      </div>
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <span className="text-[10px] font-mono-ui uppercase tracking-[0.22em] text-[#222222]">
                          {t.phonePreview}
                        </span>
                      </div>
                    )}

                    {/* Top row */}
                    <div
                      className={`absolute top-8 inset-x-3 grid grid-cols-3 gap-1.5 transition-opacity duration-100 ${
                        settings.position === 'random' ? 'opacity-45 hover:opacity-100' : ''
                      }`}
                    >
                      {PHONE_TOP_POSITIONS.map((pos) => {
                        const active = settings.position === pos;
                        return (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => update({ position: pos })}
                            aria-label={positionLabel(t, pos)}
                            style={
                              active
                                ? {
                                    opacity: settings.opacity,
                                    transform: `scale(${Math.max(0.85, Math.min(1.12, settings.scale))})`,
                                  }
                                : undefined
                            }
                            className={`h-11 rounded-lg border transition-all duration-75 flex items-center justify-center ${
                              active
                                ? 'bg-white border-white shadow-[0_0_20px_rgba(255,255,255,0.22)] z-10'
                                : 'bg-[#111111] border-[#303030] hover:border-[#666666]'
                            }`}
                          >
                            <span
                              className={`w-5 h-1 rounded-full ${
                                active ? 'bg-black/70' : 'bg-[#333333]'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>

                    {/* Center zone */}
                    <button
                      type="button"
                      onClick={() => update({ position: 'center' })}
                      aria-label={positionLabel(t, 'center')}
                      style={
                        settings.position === 'center'
                          ? {
                              opacity: settings.opacity,
                              transform: `scale(${Math.max(0.8, Math.min(1.18, settings.scale))})`,
                            }
                          : undefined
                      }
                      className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[112px] h-14 rounded-xl border transition-all duration-75 flex items-center justify-center ${
                        settings.position === 'center'
                          ? 'bg-white border-white shadow-[0_0_24px_rgba(255,255,255,0.22)] z-10'
                          : settings.position === 'random'
                            ? 'bg-[#111111] border-[#303030] opacity-25 hover:opacity-100'
                            : 'bg-[#111111] border-[#303030] hover:border-[#666666]'
                      }`}
                    >
                      <span
                        className={`w-8 h-1 rounded-full ${
                          settings.position === 'center' ? 'bg-black/70' : 'bg-[#333333]'
                        }`}
                      />
                    </button>

                    {/* Bottom row */}
                    <div
                      className={`absolute bottom-7 inset-x-3 grid grid-cols-3 gap-1.5 transition-opacity duration-100 ${
                        settings.position === 'random' ? 'opacity-45 hover:opacity-100' : ''
                      }`}
                    >
                      {PHONE_BOTTOM_POSITIONS.map((pos) => {
                        const active = settings.position === pos;
                        return (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => update({ position: pos })}
                            aria-label={positionLabel(t, pos)}
                            style={
                              active
                                ? {
                                    opacity: settings.opacity,
                                    transform: `scale(${Math.max(0.85, Math.min(1.12, settings.scale))})`,
                                  }
                                : undefined
                            }
                            className={`h-11 rounded-lg border transition-all duration-75 flex items-center justify-center ${
                              active
                                ? 'bg-white border-white shadow-[0_0_20px_rgba(255,255,255,0.22)] z-10'
                                : 'bg-[#111111] border-[#303030] hover:border-[#666666]'
                            }`}
                          >
                            <span
                              className={`w-5 h-1 rounded-full ${
                                active ? 'bg-black/70' : 'bg-[#333333]'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>

                    {/* Home indicator bar */}
                    <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 w-16 h-1 rounded-full bg-[#333333] pointer-events-none" />
                  </div>
                </div>
              ) : (
                /* Visual 16:9 Monitor Position Picker (7 zones) */
                <div className="relative aspect-video w-full bg-black border border-[#2A2A2A] rounded-xl overflow-hidden">
                  {settings.position === 'random' ? (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-black text-[12px] font-mono-ui font-semibold shadow-[0_0_24px_rgba(255,255,255,0.2)]">
                        <Dices className="w-4 h-4" strokeWidth={2.3} />
                        <span>{t.posRandom}</span>
                      </span>
                    </div>
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="text-[11px] font-mono-ui uppercase tracking-[0.2em] text-[#2A2A2A]">
                        {t.screenPreview}
                      </span>
                    </div>
                  )}
                  {DESKTOP_POSITION_SQUARES.map((sq) => {
                    const active = settings.position === sq.id;
                    return (
                      <button
                        key={sq.id}
                        type="button"
                        onClick={() => update({ position: sq.id })}
                        aria-label={positionLabel(t, sq.id)}
                        title={positionLabel(t, sq.id)}
                        style={
                          active
                            ? {
                                opacity: settings.opacity,
                                transform: `scale(${Math.max(0.7, Math.min(1.25, settings.scale))})`,
                              }
                            : undefined
                        }
                        className={`absolute w-16 h-11 rounded-lg border transition-all duration-75 flex items-center justify-center ${sq.className} ${
                          active
                            ? 'bg-white border-white shadow-[0_0_24px_rgba(255,255,255,0.2)]'
                            : settings.position === 'random'
                              ? 'bg-[#111111] border-[#333333] opacity-40 hover:opacity-100 hover:border-[#666666]'
                              : 'bg-[#111111] border-[#333333] hover:border-[#666666] hover:bg-[#1A1A1A]'
                        }`}
                      >
                        <span
                          className={`w-6 h-1 rounded-full ${
                            active ? 'bg-black/70' : 'bg-[#333333]'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  update({
                    position: settings.position === 'random' ? lastFixedPosRef.current : 'random',
                  })
                }
                className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75 text-left gap-3"
              >
                <div>
                  <div className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                    <Dices className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                    <span>{t.randomPositionTitle}</span>
                  </div>
                  <div className="text-[11px] text-[#666666] mt-0.5 pl-6">
                    {t.randomPositionHint}
                  </div>
                </div>
                <span
                  className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
                    settings.position === 'random'
                      ? 'bg-white justify-end'
                      : 'bg-[#222222] justify-start'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full ${
                      settings.position === 'random' ? 'bg-black' : 'bg-[#888888]'
                    }`}
                  />
                </span>
              </button>

              <div className="bg-black border border-[#1E1E1E] rounded-xl p-4 space-y-3.5">
                <div className="text-[11px] font-mono-ui uppercase tracking-wider text-[#777777]">
                  {t.appearanceSection}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-[#DDDDDD] truncate">{t.scale}</span>
                      <span className="font-mono-ui tabular-nums text-[12px] text-white bg-[#111111] border border-[#262626] rounded px-1.5 py-0.5 shrink-0">
                        {Math.round(settings.scale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.05}
                      value={settings.scale}
                      style={sliderStyle(settings.scale, 0.5, 1.5)}
                      onChange={(e) => update({ scale: parseFloat(e.target.value) })}
                      className="snipe-slider"
                    />
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-[#DDDDDD] truncate">{t.opacity}</span>
                      <span className="font-mono-ui tabular-nums text-[12px] text-white bg-[#111111] border border-[#262626] rounded px-1.5 py-0.5 shrink-0">
                        {Math.round(settings.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={1.0}
                      step={0.05}
                      value={settings.opacity}
                      style={sliderStyle(settings.opacity, 0.4, 1.0)}
                      onChange={(e) => update({ opacity: parseFloat(e.target.value) })}
                      className="snipe-slider"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-black border border-[#1E1E1E] rounded-xl p-4 space-y-3.5">
                <div className="text-[11px] font-mono-ui uppercase tracking-wider text-[#777777]">
                  {t.playbackSection}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-[#DDDDDD] truncate">{t.maxVolume}</span>
                      <span className="font-mono-ui tabular-nums text-[12px] text-white bg-[#111111] border border-[#262626] rounded px-1.5 py-0.5 shrink-0">
                        {Math.round(settings.volume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.volume}
                      style={sliderStyle(settings.volume, 0, 1)}
                      onChange={(e) => update({ volume: parseFloat(e.target.value) })}
                      className="snipe-slider"
                    />
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-[#DDDDDD] truncate">{t.imageDuration}</span>
                      <span className="font-mono-ui tabular-nums text-[12px] text-white bg-[#111111] border border-[#262626] rounded px-1.5 py-0.5 shrink-0">
                        {Math.round(settings.imageDurationMs / 1000)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={3000}
                      max={15000}
                      step={1000}
                      value={settings.imageDurationMs}
                      style={sliderStyle(settings.imageDurationMs, 3000, 15000)}
                      onChange={(e) =>
                        update({ imageDurationMs: parseInt(e.target.value, 10) })
                      }
                      className="snipe-slider"
                    />
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-[#DDDDDD] truncate">{t.cooldown}</span>
                      <span className="font-mono-ui tabular-nums text-[12px] text-white bg-[#111111] border border-[#262626] rounded px-1.5 py-0.5 shrink-0">
                        {settings.cooldownSec === 0 ? t.queueAll : `${settings.cooldownSec}s`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={1}
                      value={settings.cooldownSec}
                      style={sliderStyle(settings.cooldownSec, 0, 60)}
                      onChange={(e) => update({ cooldownSec: parseInt(e.target.value, 10) })}
                      className="snipe-slider"
                    />
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="text-[#DDDDDD] truncate">{t.maxQueue}</span>
                      <span className="font-mono-ui tabular-nums text-[12px] text-white bg-[#111111] border border-[#262626] rounded px-1.5 py-0.5 shrink-0">
                        {settings.maxQueue === 1 ? `1 (${t.noQueue})` : settings.maxQueue}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={30}
                      step={1}
                      value={settings.maxQueue}
                      style={sliderStyle(settings.maxQueue, 1, 30)}
                      onChange={(e) => update({ maxQueue: parseInt(e.target.value, 10) })}
                      className="snipe-slider"
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => update({ clickToClose: !settings.clickToClose })}
                className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75 text-left gap-3"
              >
                <div>
                  <div className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                    {mobile ? (
                      <Hand className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                    ) : (
                      <MousePointerClick className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                    )}
                    <span>{mobile ? t.clickToDismissMobile : t.clickToDismiss}</span>
                  </div>
                  <div className="text-[11px] text-[#666666] mt-0.5 pl-6">
                    {mobile ? t.clickToDismissHintMobile : t.clickToDismissHint}
                  </div>
                </div>
                <span
                  className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
                    settings.clickToClose ? 'bg-white justify-end' : 'bg-[#222222] justify-start'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full ${
                      settings.clickToClose ? 'bg-black' : 'bg-[#888888]'
                    }`}
                  />
                </span>
              </button>
            </>
          )}

          {activeTab === 'hotkeys' && desktop && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <Keyboard className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.globalHotkeys}</span>
                </div>
                <button
                  type="button"
                  onClick={handleResetHotkeys}
                  className="inline-flex items-center gap-1.5 text-[12px] font-mono-ui text-[#888888] hover:text-white transition-colors duration-75"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>{t.reset}</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {hotkeyFields.map(({ key, label }) => {
                  const isRec = recordingKey === key;
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-3 py-3 px-4 bg-black border border-[#1E1E1E] rounded-lg"
                    >
                      <span className="text-[13px] text-[#DDDDDD]">{label}</span>
                      <button
                        type="button"
                        onClick={() => setRecordingKey(isRec ? null : key)}
                        className={`h-9 px-3.5 rounded-md text-[12px] font-mono-ui border transition-all duration-75 ${
                          isRec
                            ? 'bg-white text-black border-white font-semibold'
                            : 'bg-[#0F0F0F] text-white border-[#333333] hover:border-[#666666]'
                        }`}
                      >
                        {isRec ? t.pressCombo : settings.hotkeys[key]}
                      </button>
                    </div>
                  );
                })}
              </div>

              {hotkeyErrors.length > 0 && (
                <div className="text-[12px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-4 py-2.5 space-y-1">
                  {hotkeyErrors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'autodnd' && desktop && (
            <div className="space-y-5">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <Gamepad2 className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.autoDndTitle}</span>
                </div>
                <div className="text-[12px] text-[#777777] mt-1">{t.autoDndHint}</div>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualProc}
                  onChange={(e) => setManualProc(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addExcludedProcess(manualProc);
                      setManualProc('');
                    }
                  }}
                  placeholder={linux ? t.addProcessPlaceholderLinux : t.addProcessPlaceholder}
                  className="flex-1 h-10 px-3.5 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[13px] font-mono-ui text-white outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    addExcludedProcess(manualProc);
                    setManualProc('');
                  }}
                  disabled={!manualProc.trim()}
                  className="h-10 px-4 bg-white hover:bg-[#E5E5E5] disabled:opacity-40 text-black text-[13px] font-semibold rounded-lg inline-flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.addBtn}</span>
                </button>
              </div>

              {settings.excludedProcesses.length === 0 ? (
                <div className="text-[12px] text-[#666666] py-3 px-4 border border-[#1E1E1E] rounded-lg bg-black">
                  {t.noExcluded}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {settings.excludedProcesses.map((proc) => (
                    <span
                      key={proc}
                      className="inline-flex items-center gap-2 h-8 px-3 rounded-lg bg-white text-black text-[12px] font-mono-ui font-semibold"
                    >
                      <span>{proc}</span>
                      <button
                        type="button"
                        onClick={() => removeExcludedProcess(proc)}
                        className="text-black/60 hover:text-black"
                        aria-label={t.delete}
                      >
                        <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="pt-4 border-t border-[#1E1E1E] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                    {t.activeApps}
                  </span>
                  <button
                    type="button"
                    onClick={() => void refreshActiveApps()}
                    className="inline-flex items-center gap-1.5 text-[11px] font-mono-ui text-[#888888] hover:text-white"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingApps ? 'animate-spin' : ''}`}
                      strokeWidth={2.2}
                    />
                    <span>{t.refresh}</span>
                  </button>
                </div>

                {activeApps.length === 0 ? (
                  <div className="text-[12px] text-[#666666] py-4 text-center border border-[#1E1E1E] rounded-lg bg-black">
                    {t.noActiveApps}
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {activeApps.map((proc) => {
                      const lower = proc.exeName.toLowerCase();
                      const excluded = settings.excludedProcesses.includes(lower);
                      return (
                        <button
                          key={lower}
                          type="button"
                          onClick={() =>
                            excluded ? removeExcludedProcess(lower) : addExcludedProcess(lower)
                          }
                          className={`w-full px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3 text-left transition-all duration-75 ${
                            excluded
                              ? 'bg-[#141414] border-white text-white'
                              : 'bg-black border-[#1E1E1E] hover:border-[#444444] text-[#CCCCCC]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-mono-ui font-semibold text-white truncate">
                              {proc.exeName}
                            </div>
                            <div className="text-[11px] text-[#666666] truncate">
                              {proc.windowTitle}
                            </div>
                          </div>
                          <span
                            className={`h-7 w-7 rounded-md border flex items-center justify-center shrink-0 ${
                              excluded
                                ? 'bg-white text-black border-white'
                                : 'border-[#333333] text-[#888888]'
                            }`}
                          >
                            {excluded ? (
                              <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                            ) : (
                              <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'host' && desktop && (
            <LocalHostPanel
              t={t}
              onStatusChange={(st) => onLocalHostRunningChange?.(st.running)}
              onConnectLocal={onConnectLocalHost}
            />
          )}

          {activeTab === 'updates' && nativeApp && (
            <div className="space-y-4">
              <div className="flex items-center justify-between py-3 px-4 bg-black border border-[#1E1E1E] rounded-lg gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-[13px] text-[#AAAAAA]">{t.currentVersion}</span>
                  <span className="text-[13px] font-mono-ui text-white">v{appVersion}</span>
                </div>
                <button
                  type="button"
                  onClick={onOpenWhatsNew}
                  className="h-7 px-3 rounded-md border border-[#2A2A2A] hover:border-[#555555] text-[11px] font-mono-ui text-[#DDDDDD] hover:text-white transition-all duration-75"
                >
                  {t.whatsNew}
                </button>
              </div>

              <div>
                <label className="block text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-2">
                  {t.githubRepo}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={repoInput}
                    onChange={(e) => setRepoInput(e.target.value)}
                    placeholder="owner/snipe"
                    className="flex-1 h-10 px-3.5 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[13px] font-mono-ui text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCheckUpdates}
                    disabled={checkingUpdate}
                    className="h-10 px-4 bg-white hover:bg-[#E5E5E5] disabled:opacity-50 text-black text-[13px] font-semibold rounded-lg inline-flex items-center gap-2 shrink-0 transition-all duration-75"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${checkingUpdate ? 'animate-spin' : ''}`}
                      strokeWidth={2}
                    />
                    <span>{checkingUpdate ? t.checking : t.checkUpdates}</span>
                  </button>
                </div>
                <div className="text-[11px] text-[#666666] mt-2">{t.repoHint}</div>
              </div>

              {updateError && (
                <div className="text-[13px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-4 py-2.5 space-y-2">
                  <div className="break-words">{updateError}</div>
                  {updateInfo?.htmlUrl && (
                    <button
                      type="button"
                      onClick={() => openReleasePage(updateInfo.htmlUrl).catch(() => {})}
                      className="inline-flex items-center gap-1.5 text-[12px] font-mono-ui text-[#DDDDDD] hover:text-white underline underline-offset-2 transition-colors duration-75"
                    >
                      <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} />
                      <span>{t.openReleaseGithub}</span>
                    </button>
                  )}
                </div>
              )}

              {updateInfo && (
                <div className="p-4 bg-black border border-[#262626] rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[13px] font-medium text-white">
                      {updateInfo.updateAvailable ? t.updateAvailable : t.upToDate}
                    </span>
                    <span className="text-[12px] font-mono-ui px-2 py-0.5 rounded bg-[#141414] border border-[#2E2E2E] text-white">
                      v{updateInfo.latestVersion}
                    </span>
                  </div>

                  {updateInfo.releaseNotes && (
                    <div className="max-h-44 overflow-y-auto pr-1 pt-2 border-t border-[#1E1E1E]">
                      <ReleaseNotes markdown={updateInfo.releaseNotes} lang={resolvedLang} />
                    </div>
                  )}

                  {updateInfo.updateAvailable &&
                    (updateInfo.downloadUrl ? (
                      installingUpdate && updateProgress ? (
                        <div className="pt-3 border-t border-[#1E1E1E] space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[12px] font-medium text-white">
                              {updateStageLabel(updateProgress.stage)}
                            </span>
                            <span className="text-[11px] font-mono-ui text-[#AAAAAA] shrink-0">
                              {updateProgress.downloaded > 0
                                ? `${formatBytes(updateProgress.downloaded)}${
                                    updateProgress.total
                                      ? ` / ${formatBytes(updateProgress.total)}`
                                      : ''
                                  }${
                                    updateProgress.percent !== null
                                      ? ` · ${updateProgress.percent}%`
                                      : ''
                                  }`
                                : updateProgress.percent !== null
                                  ? `${updateProgress.percent}%`
                                  : ''}
                            </span>
                          </div>

                          <div className="h-1.5 w-full rounded-full bg-[#1A1A1A] overflow-hidden">
                            {updateProgress.percent !== null ? (
                              <div
                                className="h-full bg-white rounded-full transition-[width] duration-150 ease-out"
                                style={{ width: `${updateProgress.percent}%` }}
                              />
                            ) : (
                              <div className="h-full w-1/3 bg-white/80 rounded-full animate-pulse" />
                            )}
                          </div>

                          <div className="space-y-1.5">
                            {(
                              [
                                t.updateStageConnecting,
                                t.updateStageDownloading,
                                t.updateStageVerifying,
                                updateProgress.stage === 'restarting'
                                  ? mobile
                                    ? t.updateStageRestartingMobile
                                    : t.updateStageRestarting
                                  : mobile
                                    ? t.updateStepInstallMobile
                                    : t.updateStepInstall,
                              ] as string[]
                            ).map((label, idx) => {
                              const currentIdx = updateStepIndex(updateProgress.stage);
                              const done = idx < currentIdx;
                              const active = idx === currentIdx;
                              return (
                                <div
                                  key={idx}
                                  className={`flex items-center gap-2 text-[12px] ${
                                    active
                                      ? 'text-white'
                                      : done
                                        ? 'text-[#AAAAAA]'
                                        : 'text-[#555555]'
                                  }`}
                                >
                                  <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                                    {done ? (
                                      <Check className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />
                                    ) : active ? (
                                      <Loader2
                                        className="w-3.5 h-3.5 text-white animate-spin"
                                        strokeWidth={2.2}
                                      />
                                    ) : (
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#3A3A3A]" />
                                    )}
                                  </span>
                                  <span>{label}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={handleInstallUpdate}
                          disabled={installingUpdate}
                          className="w-full h-10 bg-white hover:bg-[#E5E5E5] disabled:opacity-50 text-black text-[13px] font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-all duration-75"
                        >
                          <Download className="w-4 h-4" strokeWidth={2} />
                          <span>{installingUpdate ? t.installing : t.downloadInstall}</span>
                        </button>
                      )
                    ) : (
                      <div className="text-[12px] text-[#888888]">{t.noExeAsset}</div>
                    ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'general' && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <Globe className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.language}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['auto', t.langAuto],
                      ['ru', 'Русский'],
                      ['en', 'English'],
                    ] as [LangSetting, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onLangChange(val)}
                      className={`h-10 px-3 rounded-lg text-[13px] border transition-all duration-75 ${
                        langSetting === val
                          ? 'bg-white text-black border-white font-semibold'
                          : 'bg-black text-[#AAAAAA] border-[#262626] hover:border-[#4A4A4A] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {desktop && (
                <div className="pt-5 border-t border-[#1E1E1E] space-y-2.5">
                  <div className="text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-1">
                    {t.systemBehavior}
                  </div>
                  <button
                    type="button"
                    onClick={() => update({ closeToTray: !settings.closeToTray })}
                    className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75 text-left gap-3"
                  >
                    <div>
                      <div className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                        <ArrowDownToLine className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                        <span>{t.closeToTray}</span>
                      </div>
                      <div className="text-[11px] text-[#666666] mt-0.5 pl-6">
                        {t.closeToTrayHint}
                      </div>
                    </div>
                    <span
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
                        settings.closeToTray ? 'bg-white justify-end' : 'bg-[#222222] justify-start'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full ${
                          settings.closeToTray ? 'bg-black' : 'bg-[#888888]'
                        }`}
                      />
                    </span>
                  </button>

                  <div className="bg-black border border-[#222222] rounded-lg divide-y divide-[#1A1A1A] overflow-hidden">
                    <button
                      type="button"
                      onClick={handleToggleAutostart}
                      disabled={autostartBusy}
                      className="w-full flex items-center justify-between py-3 px-4 hover:bg-[#0D0D0D] transition-colors duration-75"
                    >
                      <span className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                        <Power className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                        <span>{linux ? t.autostartLinux : t.autostart}</span>
                      </span>
                      <span
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center ${
                          autostart ? 'bg-white justify-end' : 'bg-[#222222] justify-start'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full ${autostart ? 'bg-black' : 'bg-[#888888]'}`}
                        />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleStartMinimized}
                      disabled={autostartBusy || !autostart}
                      className={`w-full flex items-center justify-between py-3 px-4 text-left gap-3 transition-colors duration-75 ${
                        autostart
                          ? 'hover:bg-[#0D0D0D]'
                          : 'opacity-45 cursor-not-allowed'
                      }`}
                    >
                      <div>
                        <div className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                          <Minimize2 className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                          <span>{t.startMinimized}</span>
                        </div>
                        <div className="text-[11px] text-[#666666] mt-0.5 pl-6">
                          {t.startMinimizedHint}
                        </div>
                      </div>
                      <span
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
                          settings.startMinimized && autostart
                            ? 'bg-white justify-end'
                            : 'bg-[#222222] justify-start'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full ${
                            settings.startMinimized && autostart ? 'bg-black' : 'bg-[#888888]'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void openConfigDir().catch(() => {})}
                    className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75"
                  >
                    <span className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                      <FolderOpen className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                      <span>{t.settingsFolder}</span>
                    </span>
                    <span className="text-[11px] font-mono-ui uppercase tracking-wider text-[#AAAAAA]">
                      {t.openFolder}
                    </span>
                  </button>
                </div>
              )}

              <div className="sm:hidden pt-5 border-t border-[#1E1E1E] space-y-2.5">
                <button
                  type="button"
                  onClick={() => openGithubRepo().catch(() => {})}
                  className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75"
                >
                  <span className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                    <GithubIcon className="w-4 h-4 text-[#AAAAAA]" />
                    <span>GitHub</span>
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#777777]" strokeWidth={2.2} />
                </button>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSignOut();
                    }}
                    className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#3B1515] hover:bg-[#160B0B] rounded-lg transition-colors duration-75"
                  >
                    <span className="inline-flex items-center gap-2 text-[13px] text-[#FF7A7A]">
                      <LogOut className="w-4 h-4" strokeWidth={2.2} />
                      <span>{t.signOut}</span>
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {activeTab === 'account' && (
            <div className="space-y-5">
              {/* Display name / nickname */}
              <div className="p-5 bg-black border border-[#1E1E1E] rounded-xl space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                    <UserRound className="w-4 h-4" strokeWidth={2.2} />
                    <span>{t.displayName}</span>
                  </div>
                  <span className="text-[11px] font-mono-ui text-[#666666]">@{user.username}</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={nickInput}
                    onChange={(e) => {
                      setNickInput(e.target.value);
                      setNickMsg(null);
                    }}
                    maxLength={32}
                    className="flex-1 min-w-0 h-10 px-3.5 bg-[#0A0A0A] border border-[#262626] focus:border-[#666666] rounded-lg text-[13px] text-white outline-none transition-colors duration-75"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveNickname()}
                    disabled={nickBusy || nickInput.trim() === user.display_name}
                    className="h-10 px-5 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-40 text-black text-[13px] font-semibold rounded-lg shrink-0 transition-all duration-75"
                  >
                    {nickBusy ? t.loading : t.save}
                  </button>
                </div>
                <div className="text-[11px] text-[#666666]">{t.displayNameHint}</div>

                {nickMsg && (
                  <div
                    className={`text-[12px] rounded-lg px-3.5 py-2 border ${
                      nickMsg.kind === 'ok'
                        ? 'text-white bg-[#111111] border-[#333333]'
                        : 'text-[#FF5F5F] bg-[#1A0909] border-[#3B1515]'
                    }`}
                  >
                    {nickMsg.text}
                  </div>
                )}
              </div>

              {/* Password change */}
              <div className="p-5 bg-black border border-[#1E1E1E] rounded-xl space-y-3.5">
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <Lock className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.changePassword}</span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-mono-ui uppercase tracking-wider text-[#666666] mb-1">
                      {t.currentPassword}
                    </label>
                    <div className="relative">
                      <input
                        type={showCurPw ? 'text' : 'password'}
                        value={curPw}
                        onChange={(e) => {
                          setCurPw(e.target.value);
                          setPwMsg(null);
                        }}
                        autoComplete="current-password"
                        className="w-full h-10 pl-3.5 pr-10 bg-[#0A0A0A] border border-[#262626] focus:border-[#666666] rounded-lg text-[13px] text-white outline-none transition-colors duration-75"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurPw((v) => !v)}
                        aria-label={showCurPw ? t.hidePassword : t.showPassword}
                        title={showCurPw ? t.hidePassword : t.showPassword}
                        className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-[#777777] hover:text-white transition-colors duration-75"
                      >
                        {showCurPw ? (
                          <EyeOff className="w-4 h-4" strokeWidth={2.2} />
                        ) : (
                          <Eye className="w-4 h-4" strokeWidth={2.2} />
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-mono-ui uppercase tracking-wider text-[#666666] mb-1">
                        {t.newPassword}
                      </label>
                      <div className="relative">
                        <input
                          type={showNewPw ? 'text' : 'password'}
                          value={newPw}
                          onChange={(e) => {
                            setNewPw(e.target.value);
                            setPwMsg(null);
                          }}
                          autoComplete="new-password"
                          minLength={8}
                          className="w-full h-10 pl-3.5 pr-10 bg-[#0A0A0A] border border-[#262626] focus:border-[#666666] rounded-lg text-[13px] text-white outline-none transition-colors duration-75"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPw((v) => !v)}
                          aria-label={showNewPw ? t.hidePassword : t.showPassword}
                          title={showNewPw ? t.hidePassword : t.showPassword}
                          className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-[#777777] hover:text-white transition-colors duration-75"
                        >
                          {showNewPw ? (
                            <EyeOff className="w-4 h-4" strokeWidth={2.2} />
                          ) : (
                            <Eye className="w-4 h-4" strokeWidth={2.2} />
                          )}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-mono-ui uppercase tracking-wider text-[#666666] mb-1">
                        {t.confirmPassword}
                      </label>
                      <div className="relative">
                        <input
                          type={showConfirmPw ? 'text' : 'password'}
                          value={confirmPw}
                          onChange={(e) => {
                            setConfirmPw(e.target.value);
                            setPwMsg(null);
                          }}
                          autoComplete="new-password"
                          minLength={8}
                          className="w-full h-10 pl-3.5 pr-10 bg-[#0A0A0A] border border-[#262626] focus:border-[#666666] rounded-lg text-[13px] text-white outline-none transition-colors duration-75"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPw((v) => !v)}
                          aria-label={showConfirmPw ? t.hidePassword : t.showPassword}
                          title={showConfirmPw ? t.hidePassword : t.showPassword}
                          className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-[#777777] hover:text-white transition-colors duration-75"
                        >
                          {showConfirmPw ? (
                            <EyeOff className="w-4 h-4" strokeWidth={2.2} />
                          ) : (
                            <Eye className="w-4 h-4" strokeWidth={2.2} />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#666666]">{t.changePasswordHint}</span>
                  <button
                    type="button"
                    onClick={() => void handleChangePassword()}
                    disabled={pwBusy || !curPw || !newPw || !confirmPw}
                    className="h-10 px-5 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-40 text-black text-[13px] font-semibold rounded-lg shrink-0 transition-all duration-75"
                  >
                    {pwBusy ? t.loading : t.save}
                  </button>
                </div>

                {pwMsg && (
                  <div
                    className={`text-[12px] rounded-lg px-3.5 py-2 border ${
                      pwMsg.kind === 'ok'
                        ? 'text-white bg-[#111111] border-[#333333]'
                        : 'text-[#FF5F5F] bg-[#1A0909] border-[#3B1515]'
                    }`}
                  >
                    {pwMsg.text}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                    <Users className="w-4 h-4" strokeWidth={2.2} />
                    <span>{t.receiveFrom}</span>
                  </div>
                  {users.filter((u) => u.id !== user.id).length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSetBlocks([])}
                        className="h-7 px-2.5 rounded-md border border-[#2A2A2A] hover:border-[#555555] text-[11px] font-mono-ui text-[#DDDDDD] hover:text-white transition-all duration-75"
                      >
                        {t.enableAll}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSetBlocks(users.filter((u) => u.id !== user.id).map((u) => u.id))
                        }
                        className="h-7 px-2.5 rounded-md border border-[#2A2A2A] hover:border-[#555555] text-[11px] font-mono-ui text-[#AAAAAA] hover:text-white transition-all duration-75"
                      >
                        {t.disableAll}
                      </button>
                    </div>
                  )}
                </div>
                <div className="text-[12px] text-[#777777]">{t.receiveFromHint}</div>
                {users.filter((u) => u.id !== user.id).length === 0 ? (
                  <div className="text-[13px] text-[#666666] py-4 text-center border border-[#1E1E1E] rounded-lg bg-black">
                    {t.noFriendsYet}
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {users
                      .filter((u) => u.id !== user.id)
                      .map((u) => {
                        const allowed = !blockedIds.has(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => onToggleBlock(u.id)}
                            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 bg-black border border-[#1E1E1E] hover:border-[#3A3A3A] rounded-lg text-left transition-colors duration-75"
                          >
                            <div className="min-w-0">
                              <span className="text-[13px] font-medium text-white truncate block">
                                {u.display_name}
                              </span>
                              <span className="text-[11px] font-mono-ui text-[#666666]">
                                @{u.username}
                              </span>
                            </div>
                            <span
                              className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
                                allowed ? 'bg-white justify-end' : 'bg-[#222222] justify-start'
                              }`}
                            >
                              <span
                                className={`w-4 h-4 rounded-full ${
                                  allowed ? 'bg-black' : 'bg-[#888888]'
                                }`}
                              />
                            </span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              <div className="pt-5 border-t border-[#1E1E1E] space-y-3">
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <Shield className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.security}</span>
                </div>
                <div className="flex items-center justify-between gap-3 p-4 bg-black border border-[#1E1E1E] rounded-lg">
                  <div>
                    <div className="text-[13px] font-medium text-white">{t.logoutAll}</div>
                    <div className="text-[11px] text-[#777777] mt-0.5">{t.logoutAllHint}</div>
                  </div>
                  <button
                    type="button"
                    onClick={onLogoutAll}
                    className="h-9 px-3.5 rounded-lg border border-[#3B1515] text-[#FF5F5F] hover:bg-[#1A0909] text-[12px] font-medium shrink-0 transition-all duration-75"
                  >
                    {t.signOut}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'profiles' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <Server className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.profiles}</span>
                </div>
                <button
                  type="button"
                  onClick={onAddProfile}
                  className="h-8 px-3 rounded-lg bg-white hover:bg-[#E5E5E5] text-black text-[12px] font-semibold inline-flex items-center gap-1.5 transition-all duration-75"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2.4} />
                  <span>{t.addProfile}</span>
                </button>
              </div>
              <div className="text-[12px] text-[#777777]">{t.profilesHint}</div>
              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {profiles.map((p) => {
                  const isActive = p.id === activeProfileId;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-2 px-4 py-3 rounded-lg border bg-black transition-colors duration-75 ${
                        isActive ? 'border-white' : 'border-[#1E1E1E] hover:border-[#3A3A3A]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!isActive) onSwitchProfile(p);
                        }}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[13px] font-medium text-white truncate">
                            {p.displayName}
                          </span>
                          <span className="text-[11px] font-mono-ui text-[#666666] truncate">
                            @{p.username}
                          </span>
                          {isActive && (
                            <span className="text-[10px] font-mono-ui uppercase px-1.5 py-0.5 rounded bg-white text-black font-semibold shrink-0">
                              {t.activeProfile}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono-ui text-[#777777] truncate mt-0.5">
                          {p.label}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteProfile(p.id)}
                        className="h-8 w-8 rounded-lg border border-[#262626] hover:border-[#3B1515] text-[#666666] hover:text-[#FF5F5F] flex items-center justify-center shrink-0 transition-colors duration-75"
                        aria-label={t.delete}
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'users' && user.is_admin && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <Users className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.manageUsers}</span>
                </div>
                <div className="text-[12px] text-[#777777] mt-1">{t.manageUsersHint}</div>
              </div>

              {users.length > 6 && (
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={2.2}
                  />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder={t.searchUsers}
                    className="w-full h-9 pl-9 pr-3 bg-black border border-[#262626] focus:border-[#555555] rounded-lg text-[13px] text-white outline-none"
                  />
                </div>
              )}

              {userActionMsg && (
                <div
                  className={`text-[12px] px-3.5 py-2 rounded-lg border ${
                    userActionMsg.kind === 'err'
                      ? 'text-[#FF5F5F] bg-[#1A0909] border-[#3B1515]'
                      : 'text-white bg-[#141414] border-[#333333]'
                  }`}
                >
                  {userActionMsg.text}
                </div>
              )}

              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {sortedAdminUsers.map((u) => {
                  const isSelf = u.id === user.id;
                  const isOnline = onlineIds.has(u.id);
                  const busy = userActionBusy === u.id;
                  const confirming = confirmDeleteUserId === u.id;
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-black border border-[#1E1E1E] rounded-lg"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isOnline ? 'bg-white' : 'bg-[#3A3A3A]'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[13px] font-medium text-white truncate">
                              {u.display_name}
                            </span>
                            {u.is_admin && (
                              <span className="text-[10px] font-mono-ui uppercase px-1.5 py-0.5 rounded bg-white text-black font-semibold shrink-0 leading-none">
                                {t.adminBadge}
                              </span>
                            )}
                            {isSelf && (
                              <span className="text-[10px] font-mono-ui uppercase px-1.5 py-0.5 rounded bg-[#1A1A1A] border border-[#333333] text-[#AAAAAA] shrink-0 leading-none">
                                {t.youBadge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono-ui text-[#666666] truncate">
                            @{u.username}
                          </div>
                        </div>
                      </div>

                      {!isSelf && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAdminToggleAdmin(u)}
                            title={u.is_admin ? t.revokeAdmin : t.grantAdmin}
                            aria-label={u.is_admin ? t.revokeAdmin : t.grantAdmin}
                            className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-all duration-75 disabled:opacity-40 ${
                              u.is_admin
                                ? 'bg-white text-black border-white hover:bg-[#E5E5E5]'
                                : 'border-[#262626] text-[#999999] hover:text-white hover:border-[#4A4A4A]'
                            }`}
                          >
                            {u.is_admin ? (
                              <ShieldOff className="w-3.5 h-3.5" strokeWidth={2.2} />
                            ) : (
                              <Shield className="w-3.5 h-3.5" strokeWidth={2.2} />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAdminKickSessions(u)}
                            title={t.kickSessions}
                            aria-label={t.kickSessions}
                            className="h-8 w-8 rounded-lg border border-[#262626] text-[#999999] hover:text-white hover:border-[#4A4A4A] flex items-center justify-center transition-all duration-75 disabled:opacity-40"
                          >
                            <LogOut className="w-3.5 h-3.5" strokeWidth={2.2} />
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAdminDeleteUser(u)}
                            title={confirming ? t.confirmDelete : t.delete}
                            aria-label={t.delete}
                            className={`h-8 rounded-lg border flex items-center justify-center transition-all duration-75 disabled:opacity-40 ${
                              confirming
                                ? 'px-2.5 bg-[#2A1010] border-[#FF5F5F] text-[#FF5F5F] text-[11px] font-mono-ui font-semibold'
                                : 'w-8 border-[#262626] text-[#666666] hover:text-[#FF5F5F] hover:border-[#3B1515]'
                            }`}
                          >
                            {confirming ? (
                              <span>{t.confirmDelete}</span>
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'storage' && user.is_admin && (
            <div className="space-y-5">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <HardDrive className="w-4 h-4" strokeWidth={2.2} />
                  <span>{t.storageLimitTitle}</span>
                </div>
                <p className="text-[12px] text-[#666666] mt-1">{t.storageLimitHint}</p>
              </div>

              {storageLoading && !storageSettings ? (
                <div className="py-10 text-center text-[13px] font-mono-ui text-[#666666] border border-[#1E1E1E] rounded-xl bg-black">
                  {t.loading}
                </div>
              ) : (
                <>
                  {storageSettings && (() => {
                    const used = storageSettings.used_bytes;
                    const limit = Math.max(1, storageSettings.max_total_storage_bytes);
                    const pct = Math.min(100, (used / limit) * 100);
                    const remaining = Math.max(0, storageSettings.max_total_storage_bytes - used);
                    const high = pct >= 90 || used > storageSettings.max_total_storage_bytes;
                    return (
                      <div className="p-4 bg-black border border-[#1E1E1E] rounded-xl space-y-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[20px] font-semibold font-mono-ui text-white">
                            {formatBytes(used)}
                          </span>
                          <span className="text-[12px] font-mono-ui text-[#888888]">
                            {t.storageOfLimit} {formatBytes(storageSettings.max_total_storage_bytes)} ({pct.toFixed(pct >= 10 ? 0 : 1)}%)
                          </span>
                        </div>
                        <div className="h-2 w-full bg-[#181818] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-150 ${
                              high ? 'bg-[#FF5F5F]' : 'bg-white'
                            }`}
                            style={{ width: `${Math.max(used > 0 ? 1 : 0, pct)}%` }}
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono-ui">
                          <div>
                            <div className="text-[#666666] uppercase">{t.storageRemaining}</div>
                            <div className="text-[#DDDDDD] mt-0.5">{formatBytes(remaining)}</div>
                          </div>
                          <div>
                            <div className="text-[#666666] uppercase">{t.storageFiles}</div>
                            <div className="text-[#DDDDDD] mt-0.5">{storageSettings.meme_count}</div>
                          </div>
                          <div>
                            <div className="text-[#666666] uppercase">{t.storageMaxFile}</div>
                            <div className="text-[#DDDDDD] mt-0.5">{storageSettings.max_upload_mb} MB</div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {[512, 1024, 2048, 5120, 10240, 25600, 51200].map((presetMb) => {
                        const label =
                          presetMb >= 1024
                            ? `${presetMb / 1024} GB`
                            : `${presetMb} MB`;
                        const active = parseInt(storageInputMb, 10) === presetMb;
                        return (
                          <button
                            key={presetMb}
                            type="button"
                            onClick={() => {
                              setStorageInputMb(String(presetMb));
                              setStorageMsg(null);
                            }}
                            className={`h-8 px-3 rounded-lg text-[12px] font-mono-ui border transition-all duration-75 ${
                              active
                                ? 'bg-white text-black border-white font-semibold'
                                : 'bg-black text-[#AAAAAA] border-[#262626] hover:border-[#4A4A4A] hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <label className="flex items-center justify-between text-[11px] font-mono-ui uppercase tracking-wider text-[#777777] mb-1.5">
                          <span>{t.storageLimitMb}</span>
                          {(() => {
                            const n = parseInt(storageInputMb, 10);
                            if (!Number.isFinite(n) || n <= 0) return null;
                            return (
                              <span className="text-[#AAAAAA]">
                                ≈ {n >= 1024 ? `${(n / 1024).toFixed(n % 1024 === 0 ? 0 : 2)} GB` : `${n} MB`}
                              </span>
                            );
                          })()}
                        </label>
                        <input
                          type="number"
                          min={64}
                          max={1048576}
                          step={64}
                          value={storageInputMb}
                          onChange={(e) => {
                            setStorageInputMb(e.target.value);
                            setStorageMsg(null);
                          }}
                          className="w-full h-10 px-3.5 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[13px] font-mono-ui text-white outline-none"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleSaveStorageLimit()}
                        disabled={storageSaving}
                        className="h-10 px-5 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-50 text-black text-[13px] font-semibold rounded-lg shrink-0 transition-all duration-75"
                      >
                        {storageSaving ? t.loading : t.save}
                      </button>
                    </div>
                  </div>

                  {storageSettings &&
                    Number.isFinite(parseInt(storageInputMb, 10)) &&
                    parseInt(storageInputMb, 10) >= 64 &&
                    parseInt(storageInputMb, 10) * 1024 * 1024 < storageSettings.used_bytes && (
                      <div className="text-[12px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-4 py-2.5">
                        {t.storageLimitWarning}
                      </div>
                    )}

                  {storageMsg && (
                    <div
                      className={`text-[13px] rounded-lg px-4 py-2.5 border ${
                        storageMsg.kind === 'ok'
                          ? 'text-white bg-[#111111] border-[#333333]'
                          : 'text-[#FF5F5F] bg-[#1A0909] border-[#3B1515]'
                      }`}
                    >
                      {storageMsg.text}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'invites' && user.is_admin && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ['active', `${t.active} (${activeCount})`],
                      ['used', `${t.used} (${usedCount})`],
                      ['all', `${t.all} (${invites.length})`],
                    ] as [InviteFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setInviteFilter(key)}
                      className={`h-8 px-3 rounded-lg text-[12px] font-mono-ui border transition-all duration-75 ${
                        inviteFilter === key
                          ? 'bg-[#1A1A1A] border-white text-white'
                          : 'bg-black border-[#222222] text-[#888888] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleGenerateInvite}
                  disabled={creatingInvite}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 text-[12px] font-semibold bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-50 text-black rounded-lg transition-all duration-75"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                  <span>{t.generate}</span>
                </button>
              </div>

              {inviteError && <div className="text-[13px] text-[#FF5F5F]">{inviteError}</div>}

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {filteredInvites.length === 0 ? (
                  <div className="text-[13px] text-[#666666] py-8 text-center border border-[#1A1A1A] rounded-lg">
                    <KeyRound className="w-5 h-5 mx-auto mb-2 text-[#444444]" strokeWidth={2.2} />
                    {t.noInvites}
                  </div>
                ) : (
                  filteredInvites.map((inv) => {
                    const link = `${getServerUrl()}/?invite=${encodeURIComponent(inv.code)}`;
                    return (
                      <div
                        key={inv.code}
                        className="flex items-center justify-between gap-2 px-4 py-2.5 bg-black border border-[#1E1E1E] rounded-lg"
                      >
                        <span
                          className={`text-[13px] font-mono-ui tracking-wider truncate ${
                            inv.used_by ? 'text-[#555555] line-through' : 'text-white'
                          }`}
                        >
                          {inv.code}
                        </span>
                        {inv.used_by ? (
                          <span className="text-[11px] font-mono-ui uppercase text-[#555555] shrink-0">
                            {t.used}
                          </span>
                        ) : (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopy(inv.code, `code:${inv.code}`)}
                              className="h-7 px-2.5 rounded border border-[#262626] hover:border-[#555555] inline-flex items-center gap-1 text-[11px] font-mono-ui text-[#BBBBBB] hover:text-white transition-colors duration-75"
                            >
                              {copiedKey === `code:${inv.code}` ? (
                                <Check className="w-3 h-3 text-white" strokeWidth={2.25} />
                              ) : (
                                <Copy className="w-3 h-3" strokeWidth={2.2} />
                              )}
                              <span>{copiedKey === `code:${inv.code}` ? t.copied : t.copy}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(link, `link:${inv.code}`)}
                              className="h-7 px-2.5 rounded border border-[#262626] hover:border-[#555555] inline-flex items-center gap-1 text-[11px] font-mono-ui text-[#BBBBBB] hover:text-white transition-colors duration-75"
                              title={t.linkCopied}
                            >
                              {copiedKey === `link:${inv.code}` ? (
                                <Check className="w-3 h-3 text-white" strokeWidth={2.25} />
                              ) : (
                                <Link2 className="w-3 h-3" strokeWidth={2.2} />
                              )}
                              <span>{t.copyLink}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.code)}
                              className="h-7 w-7 rounded border border-[#262626] hover:border-[#3B1515] text-[#666666] hover:text-[#FF5F5F] flex items-center justify-center transition-colors duration-75"
                              aria-label={t.delete}
                            >
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
