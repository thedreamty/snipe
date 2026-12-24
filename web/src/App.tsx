import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  Clock,
  Crosshair,
  Film,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Layers,
  Lock,
  LogOut,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SkipForward,
  Star,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { SnipeLogo } from './components/SnipeLogo';
import { GithubIcon, TitleBar } from './components/TitleBar';
import { SplashIntro } from './components/SplashIntro';
import { AuthView } from './components/AuthView';
import { OverlayView } from './components/OverlayView';
import { UploadModal } from './components/UploadModal';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { WhatsNewModal } from './components/WhatsNewModal';
import { getLastSeenVersion, setLastSeenVersion } from './lib/changelog';
import { RoomModal } from './components/RoomModal';
import { CollectionAssignModal, CollectionCreateModal } from './components/CollectionModal';
import { EditMemeModal } from './components/EditMemeModal';
import {
  getDict,
  getLangSetting,
  resolveLang,
  saveLangSetting,
  type I18nDict,
} from './lib/i18n';
import {
  activateProfile,
  apiFetch,
  checkDesktopUpdate,
  formatBytes,
  formatRelativeTime,
  getActiveProfileId,
  getDesktopVersion,
  getGithubRepo,
  getLocalHostStatus,
  getServerUrl,
  getToken,
  getWsUrl,
  isTauri,
  loadLocalHostConfig,
  loadOverlaySettings,
  loadProfiles,
  openGithubRepo,
  removeProfile,
  resetDesktopOverlay,
  resolveMediaUrl,
  saveOverlaySettings,
  setDesktopClickToClose,
  setDesktopCloseToTray,
  setDesktopExcludedProcesses,
  setDesktopMaxQueue,
  setDesktopTrayLang,
  setToken,
  skipDesktopOverlay,
  startLocalHost,
  syncDesktopDnd,
  triggerDesktopOverlay,
  updateDesktopShortcuts,
  upsertProfile,
} from './lib/platform';
import type {
  Collection,
  Delivery,
  LangSetting,
  Meme,
  OverlaySettings,
  Room,
  RoomInvite,
  ServerProfile,
  StatsResponse,
  UpdateInfo,
  User,
  WsEvent,
} from './types';

type Tab = 'all' | 'favorites' | 'video' | 'gif' | 'image' | 'audio' | 'collections' | 'feed' | 'stats';

type SelectedTarget =
  | { kind: 'all' }
  | { kind: 'user'; id: string; name: string }
  | { kind: 'room'; id: string; name: string };

export function App() {
  if (
    window.location.pathname === '/overlay' ||
    new URLSearchParams(window.location.search).get('overlay') === '1'
  ) {
    return <OverlayView />;
  }
  return <MainApp />;
}

function MemePreview({ meme }: { meme: Meme }) {
  const [hovering, setHovering] = useState(false);
  const mediaUrl = resolveMediaUrl(meme.media_url);
  const thumbUrl = meme.thumb_url ? resolveMediaUrl(meme.thumb_url) : null;

  return (
    <div
      className="relative aspect-video bg-black flex items-center justify-center overflow-hidden"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
    >
      {meme.media_kind === 'image' && (
        <img src={mediaUrl} alt={meme.title} loading="lazy" className="w-full h-full object-cover" />
      )}

      {meme.media_kind === 'video' &&
        (thumbUrl && !hovering ? (
          <img
            src={thumbUrl}
            alt={meme.title}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        ) : (
          <video
            src={mediaUrl}
            muted
            loop
            autoPlay={hovering}
            preload="metadata"
            playsInline
            className="w-full h-full object-cover"
          />
        ))}

      {meme.media_kind === 'audio' && (
        <div className="flex flex-col items-center gap-2.5 text-[#888888]">
          <div className="w-12 h-12 rounded-full border border-[#2A2A2A] bg-[#0D0D0D] flex items-center justify-center">
            <Volume2 className="w-6 h-6 text-white" strokeWidth={2.2} />
          </div>
          <span className="text-[11px] font-mono-ui uppercase tracking-wider">AUDIO</span>
        </div>
      )}

      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/85 border border-[#2A2A2A] text-[11px] font-mono-ui uppercase text-[#DDDDDD] inline-flex items-center gap-1.5">
        {meme.media_kind === 'video' ? (
          <Film className="w-3 h-3" strokeWidth={2.2} />
        ) : meme.media_kind === 'audio' ? (
          <Volume2 className="w-3 h-3" strokeWidth={2.2} />
        ) : (
          <ImageIcon className="w-3 h-3" strokeWidth={2.2} />
        )}
        {meme.ext}
      </span>
    </div>
  );
}

function LeaderCard({
  title,
  entries,
  emptyText,
}: {
  title: string;
  entries: { id: string; name: string; count: number }[];
  emptyText: string;
}) {
  const max = Math.max(1, ...entries.map((e) => e.count));
  return (
    <div className="bg-[#0A0A0A] border border-[#222222] rounded-xl p-5 space-y-4">
      <div className="text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
        {title}
      </div>
      {entries.length === 0 ? (
        <div className="text-[13px] text-[#666666] py-6 text-center">{emptyText}</div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry, idx) => (
            <div key={entry.id} className="space-y-1.5">
              <div className="flex items-center justify-between text-[13px] gap-2">
                <span className="text-white truncate">
                  <span className="font-mono-ui text-[#666666] mr-2">#{idx + 1}</span>
                  {entry.name}
                </span>
                <span className="font-mono-ui text-[#CCCCCC] shrink-0">{entry.count}</span>
              </div>
              <div className="h-1.5 w-full bg-[#181818] rounded-full overflow-hidden">
                <div
                  className="h-full bg-white rounded-full"
                  style={{ width: `${Math.round((entry.count / max) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MemeCard({
  t,
  meme,
  user,
  targetLabel,
  targetIsDnd,
  isSent,
  onSnipe,
  onFav,
  onDelete,
  onEdit,
  onAssignCollection,
  onRemoveFromCollection,
}: {
  t: I18nDict;
  meme: Meme;
  user: User;
  targetLabel: string;
  targetIsDnd: boolean;
  isSent: boolean;
  onSnipe: () => void;
  onFav: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onAssignCollection: () => void;
  onRemoveFromCollection?: () => void;
}) {
  const canDelete = meme.uploaded_by === user.id || user.is_admin;
  const [favAnim, setFavAnim] = useState(false);

  function handleFavClick() {
    if (!meme.is_favorite) {
      setFavAnim(true);
      window.setTimeout(() => setFavAnim(false), 430);
    }
    onFav();
  }

  return (
    <article className="bg-[#0A0A0A] border border-[#222222] hover:border-[#404040] rounded-xl overflow-hidden flex flex-col transition-colors duration-75">
      <MemePreview meme={meme} />

      <div className="p-4 flex flex-col gap-3.5 flex-1">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-white truncate">{meme.title}</h3>
          <div className="text-[12px] font-mono-ui text-[#777777] truncate mt-1">
            {meme.uploader_name} · {formatBytes(meme.size_bytes)}
            {meme.tags ? ` · ${meme.tags}` : ''}
          </div>
        </div>

        <div className="mt-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSnipe}
            disabled={targetIsDnd}
            className={`flex-1 h-10 px-3 text-[12px] font-semibold font-mono-ui tracking-wide rounded-lg inline-flex items-center justify-center gap-1.5 min-w-0 transition-all duration-75 ${
              targetIsDnd
                ? 'bg-[#141414] border border-[#262626] text-[#666666] cursor-not-allowed'
                : 'bg-white hover:bg-[#E5E5E5] active:scale-[0.98] text-black'
            }`}
          >
            {isSent ? (
              <>
                <Check className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>{t.sent}</span>
              </>
            ) : targetIsDnd ? (
              <span className="truncate">{targetLabel} (DND)</span>
            ) : (
              <span className="truncate">
                {t.snipeTo} {targetLabel}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onAssignCollection}
            className="h-10 w-9 rounded-lg border border-[#262626] text-[#777777] hover:text-white hover:border-[#4A4A4A] flex items-center justify-center shrink-0 transition-all duration-75"
            aria-label={t.addToCollection}
            title={t.addToCollection}
          >
            <FolderPlus className="w-4 h-4" strokeWidth={2.2} />
          </button>

          <button
            type="button"
            onClick={handleFavClick}
            className={`relative overflow-hidden h-10 w-9 rounded-lg border flex items-center justify-center shrink-0 transition-all duration-150 ${
              meme.is_favorite
                ? 'border-white text-white bg-[#141414]'
                : 'border-[#262626] text-[#777777] hover:text-white hover:border-[#4A4A4A]'
            }`}
            aria-label={t.tabFavorites}
          >
            {favAnim && (
              <span className="absolute inset-0 rounded-lg border border-white/80 pointer-events-none animate-fav-ring" />
            )}
            <Star
              className={`w-4 h-4 ${favAnim ? 'animate-fav-pop' : ''}`}
              strokeWidth={2.2}
              fill={meme.is_favorite ? 'currentColor' : 'none'}
            />
          </button>

          {onRemoveFromCollection ? (
            <button
              type="button"
              onClick={onRemoveFromCollection}
              className="h-10 w-9 rounded-lg border border-[#262626] text-[#777777] hover:text-[#FF5F5F] hover:border-[#3B1515] flex items-center justify-center shrink-0 transition-all duration-75"
              aria-label={t.removeFromCollection}
              title={t.removeFromCollection}
            >
              <X className="w-4 h-4" strokeWidth={2.2} />
            </button>
          ) : (
            canDelete && (
              <>
                <button
                  type="button"
                  onClick={onEdit}
                  className="h-10 w-9 rounded-lg border border-[#262626] text-[#777777] hover:text-white hover:border-[#4A4A4A] flex items-center justify-center shrink-0 transition-all duration-75"
                  aria-label={t.editMeme}
                  title={t.editMeme}
                >
                  <Pencil className="w-4 h-4" strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="h-10 w-9 rounded-lg border border-[#262626] text-[#777777] hover:text-[#FF5F5F] hover:border-[#3B1515] flex items-center justify-center shrink-0 transition-all duration-75"
                  aria-label={t.delete}
                  title={t.delete}
                >
                  <Trash2 className="w-4 h-4" strokeWidth={2.2} />
                </button>
              </>
            )
          )}
        </div>
      </div>
    </article>
  );
}

function MainApp() {
  const [langSetting, setLangSetting] = useState<LangSetting>(() => getLangSetting());
  const resolvedLang = useMemo(() => resolveLang(langSetting), [langSetting]);
  const t = useMemo(() => getDict(resolvedLang), [resolvedLang]);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profiles, setProfiles] = useState<ServerProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileIdState] = useState<string | null>(() =>
    getActiveProfileId()
  );
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [addingProfile, setAddingProfile] = useState(false);
  const [authPrefill, setAuthPrefill] = useState<{
    serverUrl?: string;
    username?: string;
    inviteCode?: string;
  } | null>(null);
  const [localHostRunning, setLocalHostRunning] = useState(false);
  const [sessionSeq, setSessionSeq] = useState(0);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const [showSplash, setShowSplash] = useState(() => {
    if (!isTauri()) return false;
    try {
      return sessionStorage.getItem('snipe_splash_done') !== '1';
    } catch {
      return false;
    }
  });
  const [users, setUsers] = useState<User[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [pendingRoomInvites, setPendingRoomInvites] = useState<RoomInvite[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [memes, setMemes] = useState<Meme[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [dndIds, setDndIds] = useState<Set<string>>(new Set());
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [wsConnected, setWsConnected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [tab, setTab] = useState<Tab>('all');
  const [openCollectionId, setOpenCollectionId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<SelectedTarget>({ kind: 'all' });
  const [usersExpanded, setUsersExpanded] = useState(false);
  const [targetSearch, setTargetSearch] = useState('');

  const [sentFlash, setSentFlash] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [createCollectionOpen, setCreateCollectionOpen] = useState(false);
  const [assignMeme, setAssignMeme] = useState<Meme | null>(null);
  const [editMeme, setEditMeme] = useState<Meme | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab | undefined>(undefined);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('1.1.1');
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);

  const [settings, setSettings] = useState<OverlaySettings>(() => loadOverlaySettings());
  const settingsRef = useRef(settings);
  const tRef = useRef(t);
  const lastPlayedRef = useRef<number>(0);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const handleLangChange = useCallback((next: LangSetting) => {
    setLangSetting(next);
    saveLangSetting(next);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const refreshMemes = useCallback(async () => {
    try {
      const mRes = await apiFetch<{ memes: Meme[] }>('/api/memes');
      setMemes(mRes.memes);
    } catch {
      // ignore
    }
  }, []);

  const refreshRooms = useCallback(async () => {
    try {
      const rRes = await apiFetch<{ rooms: Room[]; pending_invites?: RoomInvite[] }>('/api/rooms');
      setRooms(rRes.rooms);
      setPendingRoomInvites(rRes.pending_invites ?? []);
    } catch {
      // ignore
    }
  }, []);

  const refreshCollections = useCallback(async () => {
    try {
      const cRes = await apiFetch<{ collections: Collection[] }>('/api/collections');
      setCollections(cRes.collections);
    } catch {
      // ignore
    }
  }, []);

  const refreshUsersAndMe = useCallback(async () => {
    try {
      const [uRes, meRes] = await Promise.all([
        apiFetch<{ users: User[] }>('/api/users'),
        apiFetch<{ user: User }>('/api/auth/me'),
      ]);
      setUsers(uRes.users);
      setOnlineIds(new Set(uRes.users.filter((u) => u.online).map((u) => u.id)));
      setDndIds(new Set(uRes.users.filter((u) => u.dnd).map((u) => u.id)));
      setUser(meRes.user);
    } catch {
      // ignore
    }
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [uRes, rRes, cRes, mRes, sRes, bRes] = await Promise.all([
        apiFetch<{ users: User[] }>('/api/users'),
        apiFetch<{ rooms: Room[]; pending_invites?: RoomInvite[] }>('/api/rooms'),
        apiFetch<{ collections: Collection[] }>('/api/collections'),
        apiFetch<{ memes: Meme[] }>('/api/memes'),
        apiFetch<{ deliveries: Delivery[] }>('/api/snipes'),
        apiFetch<{ blocked_user_ids: string[] }>('/api/users/me/blocks'),
      ]);
      setUsers(uRes.users);
      setRooms(rRes.rooms);
      setPendingRoomInvites(rRes.pending_invites ?? []);
      setCollections(cRes.collections);
      setMemes(mRes.memes);
      setDeliveries(sRes.deliveries);
      setOnlineIds(new Set(uRes.users.filter((u) => u.online).map((u) => u.id)));
      setDndIds(new Set(uRes.users.filter((u) => u.dnd).map((u) => u.id)));
      setBlockedIds(new Set(bRes.blocked_user_ids ?? []));
    } catch {
      // ignore
    }
  }, []);

  const wsReconnectRef = useRef<(() => void) | null>(null);

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true);
    const startedAt = Date.now();
    try {
      await refreshData();
      if (!wsConnected && wsReconnectRef.current) {
        wsReconnectRef.current();
      }
    } finally {
      const elapsed = Date.now() - startedAt;
      const waitMs = Math.max(0, 240 - elapsed);
      window.setTimeout(() => {
        setRefreshing(false);
      }, waitMs);
    }
  }, [refreshData, wsConnected]);

  const refreshStats = useCallback(async () => {
    try {
      const data = await apiFetch<StatsResponse>('/api/stats');
      setStats(data);
    } catch {
      // ignore
    }
  }, []);

  // Bootstrap existing session (and auto-start embedded local host if enabled)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (isTauri()) {
        const lhCfg = loadLocalHostConfig();
        if (lhCfg.autoStart) {
          try {
            const st = await startLocalHost(lhCfg.port, lhCfg.maxUploadMb);
            if (!cancelled) setLocalHostRunning(st.running);
          } catch {
            // ignore auto-start error
          }
        } else {
          getLocalHostStatus()
            .then((st) => {
              if (!cancelled && st) setLocalHostRunning(st.running);
            })
            .catch(() => {});
        }
      }

      const savedActiveId = getActiveProfileId();
      if (savedActiveId) {
        activateProfile(savedActiveId);
      }
      const token = getToken();
      const serverUrl = getServerUrl();
      if (!token || !serverUrl) {
        if (!cancelled) setAuthReady(true);
        return;
      }
      try {
        const res = await apiFetch<{ user: User }>('/api/auth/me');
        if (cancelled) return;
        const synced = upsertProfile({
          id: savedActiveId ?? undefined,
          serverUrl,
          token,
          userId: res.user.id,
          username: res.user.username,
          displayName: res.user.display_name,
        });
        setProfiles(synced.profiles);
        setActiveProfileIdState(synced.profile.id);
        setUser(res.user);
        setSessionSeq((s) => s + 1);
        if (typeof res.user.dnd === 'boolean') {
          setSettings((prev) => {
            const next = { ...prev, dnd: Boolean(res.user.dnd) };
            saveOverlaySettings(next);
            return next;
          });
          syncDesktopDnd(Boolean(res.user.dnd)).catch(() => {});
        }
      } catch {
        setToken(null);
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Close profile dropdown on outside click or Escape
  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen]);

  // Handle PWA Web Share Target handoff (?shared=1)
  useEffect(() => {
    if (!user || !('caches' in window)) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('shared') !== '1') return;

    (async () => {
      try {
        const cache = await caches.open('snipe-share-v1');
        const resp = await cache.match('/__shared_media__');
        if (resp) {
          const blob = await resp.blob();
          const rawName = resp.headers.get('X-File-Name');
          const fileName = rawName ? decodeURIComponent(rawName) : 'shared-media';
          const file = new File([blob], fileName, {
            type: resp.headers.get('Content-Type') || blob.type || 'application/octet-stream',
          });
          await cache.delete('/__shared_media__');
          setUploadFile(file);
          setUploadOpen(true);
        }
      } catch {
        // ignore
      } finally {
        window.history.replaceState({}, '', window.location.pathname);
      }
    })();
  }, [user]);

  // Sync DND, close-to-tray, hotkeys, click-to-close, and reset any stale overlay queue on reload
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | null = null;
    resetDesktopOverlay().catch(() => {});
    syncDesktopDnd(settingsRef.current.dnd).catch(() => {});
    setDesktopCloseToTray(settingsRef.current.closeToTray).catch(() => {});
    setDesktopMaxQueue(settingsRef.current.maxQueue).catch(() => {});
    setDesktopClickToClose(settingsRef.current.clickToClose).catch(() => {});
    setDesktopExcludedProcesses(settingsRef.current.excludedProcesses).catch(() => {});
    updateDesktopShortcuts(settingsRef.current.hotkeys).catch(() => {});
    import('@tauri-apps/api/event').then(async ({ listen }) => {
      unlisten = await listen<boolean>('snipe:dnd-changed', (ev) => {
        setSettings((prev) => {
          const next = { ...prev, dnd: ev.payload };
          saveOverlaySettings(next);
          return next;
        });
        apiFetch('/api/users/me/dnd', {
          method: 'POST',
          body: JSON.stringify({ dnd: ev.payload }),
        }).catch(() => {});
      });
    });
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (isTauri()) {
      setDesktopTrayLang(resolvedLang).catch(() => {});
    }
  }, [resolvedLang]);

  // Show "What's new" automatically once after updating
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    (async () => {
      const ver = isTauri() ? await getDesktopVersion().catch(() => '1.1.1') : '1.1.1';
      if (cancelled) return;
      setAppVersion(ver);
      const lastSeen = getLastSeenVersion();
      if (lastSeen !== null && lastSeen !== ver) {
        setWhatsNewOpen(true);
        setLastSeenVersion(ver);
      } else if (lastSeen === null) {
        if (user) {
          setWhatsNewOpen(true);
        }
        setLastSeenVersion(ver);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Silent background update check on desktop (3s after start + every 30 minutes)
  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const runCheck = () => {
      const repo = getGithubRepo().trim();
      if (!repo) return;
      checkDesktopUpdate(repo)
        .then((info) => {
          if (!cancelled) setAvailableUpdate(info);
        })
        .catch(() => {
          // ignore silent background errors
        });
    };
    const t0 = window.setTimeout(runCheck, 3000);
    const interval = window.setInterval(runCheck, 30 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(t0);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (user && tab === 'stats') {
      refreshStats();
    }
  }, [user, tab, refreshStats]);

  // Fetch data & maintain WebSocket once logged in
  useEffect(() => {
    if (!user) return;
    refreshData();

    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const token = getToken();
      if (!token) return;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }

      ws = new WebSocket(getWsUrl(token));
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as WsEvent;
          if (msg.event === 'presence') {
            setOnlineIds(new Set(msg.online_user_ids));
            if (Array.isArray(msg.dnd_user_ids)) {
              setDndIds(new Set(msg.dnd_user_ids));
            }
          } else if (msg.event === 'memes_updated') {
            void refreshMemes();
          } else if (msg.event === 'rooms_updated') {
            void refreshRooms();
          } else if (msg.event === 'collections_updated') {
            void refreshCollections();
          } else if (msg.event === 'users_updated') {
            void refreshUsersAndMe();
          } else if (msg.event === 'snipe') {
            const d = msg.delivery;
            setDeliveries((prev) => [d, ...prev].slice(0, 50));

            const cur = settingsRef.current;
            const now = Date.now();
            const isSelfTest = d.sender_id === user.id && d.target_user_id === user.id;
            const shouldPlay = (d.sender_id !== user.id || isSelfTest) && !cur.dnd;
            const cooldownOk =
              isSelfTest ||
              cur.cooldownSec === 0 ||
              now - lastPlayedRef.current >= cur.cooldownSec * 1000;

            if (shouldPlay && cooldownOk) {
              lastPlayedRef.current = now;
              if (isTauri()) {
                triggerDesktopOverlay(
                  {
                    mediaUrl: resolveMediaUrl(d.media_url),
                    mediaKind: d.media_kind,
                    senderName: d.sender_name,
                    title: d.meme_title,
                    caption: d.caption,
                    volume: Math.min(cur.volume, d.volume),
                    imageDurationMs: cur.imageDurationMs,
                    scale: cur.scale,
                    opacity: cur.opacity,
                  },
                  cur.position
                ).catch(() => {});
              } else {
                showToast(`${d.sender_name}: ${d.meme_title}`);
              }
            }
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
      ws.onerror = () => ws?.close();
    };

    wsReconnectRef.current = connect;
    const onBeforeUnload = () => {
      closed = true;
      ws?.close();
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    connect();
    return () => {
      closed = true;
      wsReconnectRef.current = null;
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [user, sessionSeq, refreshData, refreshMemes, refreshRooms, refreshCollections, refreshUsersAndMe, showToast]);

  // Intercept Ctrl+R / F5 on desktop to do a safe in-app refresh without breaking WebView2/overlay
  useEffect(() => {
    if (!user || !isTauri()) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key.toLowerCase() === 'r') || e.key === 'F5') {
        e.preventDefault();
        void handleManualRefresh();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, handleManualRefresh]);

  // Lock background page scroll whenever any modal is open
  const anyModalOpen =
    uploadOpen ||
    roomModalOpen ||
    createCollectionOpen ||
    Boolean(assignMeme) ||
    Boolean(editMeme) ||
    settingsOpen ||
    whatsNewOpen;
  useEffect(() => {
    if (!anyModalOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [anyModalOpen]);

  // Reliable window-level drag-and-drop (works seamlessly on web and Tauri with dragDropEnabled: false)
  useEffect(() => {
    if (!user) return;
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types || []).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounterRef.current += 1;
      if (!uploadOpen) setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDragging(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);
      const f = e.dataTransfer?.files?.[0];
      if (f && /^(image|video|audio)\//.test(f.type)) {
        setUploadFile(f);
        setUploadOpen(true);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [user, uploadOpen]);

  // Global clipboard paste upload (Ctrl+V)
  useEffect(() => {
    if (!user) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f && /^(image|video|audio)\//.test(f.type)) {
            setUploadFile(f);
            setUploadOpen(true);
            e.preventDefault();
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [user]);

  const filteredMemes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memes.filter((m) => {
      const isGif = m.ext.toLowerCase() === 'gif' || m.mime_type === 'image/gif';
      if (tab === 'favorites' && !m.is_favorite) return false;
      if (tab === 'gif' && !isGif) return false;
      if (tab === 'image' && (m.media_kind !== 'image' || isGif)) return false;
      if ((tab === 'video' || tab === 'audio') && m.media_kind !== tab) return false;
      if (q) {
        const hay = `${m.title} ${m.tags} ${m.uploader_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [memes, tab, search]);

  const openCollection = useMemo(
    () => collections.find((c) => c.id === openCollectionId) || null,
    [collections, openCollectionId]
  );

  const openCollectionMemes = useMemo(() => {
    if (!openCollection) return [];
    const set = new Set(openCollection.meme_ids);
    return memes.filter((m) => set.has(m.id));
  }, [openCollection, memes]);

  const editableCollections = useMemo(
    () => collections.filter((c) => c.created_by === user?.id || user?.is_admin),
    [collections, user]
  );

  const otherUsers = useMemo(() => {
    return users
      .filter((u) => u.id !== user?.id)
      .sort((a, b) => {
        const aDnd = dndIds.has(a.id);
        const bDnd = dndIds.has(b.id);
        const aOn = onlineIds.has(a.id);
        const bOn = onlineIds.has(b.id);
        const rank = (on: boolean, dnd: boolean) => (on && !dnd ? 0 : dnd ? 1 : 2);
        const diff = rank(aOn, aDnd) - rank(bOn, bDnd);
        if (diff !== 0) return diff;
        return a.display_name.localeCompare(b.display_name);
      });
  }, [users, user?.id, onlineIds, dndIds]);

  const MAX_VISIBLE_USERS = 8;
  const manyUsers = otherUsers.length > MAX_VISIBLE_USERS;
  const displayedUsers = useMemo(() => {
    if (!manyUsers) return otherUsers;
    if (usersExpanded) {
      const q = targetSearch.trim().toLowerCase();
      if (!q) return otherUsers;
      return otherUsers.filter(
        (u) =>
          u.display_name.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q)
      );
    }
    const top = otherUsers.slice(0, MAX_VISIBLE_USERS);
    if (target.kind === 'user' && target.id !== user?.id && !top.some((u) => u.id === target.id)) {
      const selected = otherUsers.find((u) => u.id === target.id);
      if (selected) return [...top, selected];
    }
    return top;
  }, [otherUsers, manyUsers, usersExpanded, targetSearch, target, user?.id]);
  const hiddenUsersCount = manyUsers && !usersExpanded ? Math.max(0, otherUsers.length - displayedUsers.length) : 0;

  const targetLabel = target.kind === 'all' ? t.all : target.name;
  const targetIsDnd = target.kind === 'user' && target.id !== user?.id && dndIds.has(target.id);

  async function handleSnipe(meme: Meme) {
    if (targetIsDnd) {
      showToast(`${targetLabel} ${t.userInDnd}`);
      return;
    }
    try {
      const res = await apiFetch<{ delivery: Delivery; delivered_to_online_count: number }>(
        '/api/snipes',
        {
          method: 'POST',
          body: JSON.stringify({
            meme_id: meme.id,
            target_user_id: target.kind === 'user' ? target.id : null,
            target_room_id: target.kind === 'room' ? target.id : null,
            caption: '',
            volume: 1.0,
          }),
        }
      );
      setDeliveries((prev) => [res.delivery, ...prev].slice(0, 50));
      setSentFlash((prev) => ({ ...prev, [meme.id]: true }));
      window.setTimeout(() => {
        setSentFlash((prev) => ({ ...prev, [meme.id]: false }));
      }, 900);
      showToast(
        res.delivered_to_online_count > 0
          ? `${t.deliveredOnline} ${targetLabel} (${res.delivered_to_online_count} ${t.online})`
          : `${t.queuedOffline} ${targetLabel} (${t.offline})`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleDeleteRoom(room: Room) {
    try {
      const canDelete = room.created_by === user?.id || user?.is_admin;
      if (canDelete) {
        await apiFetch(`/api/rooms/${room.id}`, { method: 'DELETE' });
      } else {
        await apiFetch(`/api/rooms/${room.id}/leave`, { method: 'POST' });
      }
      setRooms((prev) => prev.filter((r) => r.id !== room.id));
      if (target.kind === 'room' && target.id === room.id) {
        setTarget({ kind: 'all' });
      }
      showToast(t.squadDeleted);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleAcceptRoomInvite(inv: RoomInvite) {
    try {
      await apiFetch(`/api/rooms/invites/${inv.id}/accept`, { method: 'POST' });
      setPendingRoomInvites((prev) => prev.filter((i) => i.id !== inv.id));
      await refreshRooms();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleDeclineRoomInvite(inv: RoomInvite) {
    try {
      await apiFetch(`/api/rooms/invites/${inv.id}/decline`, { method: 'POST' });
      setPendingRoomInvites((prev) => prev.filter((i) => i.id !== inv.id));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleToggleBlock(targetUserId: string) {
    try {
      const isBlocked = blockedIds.has(targetUserId);
      const res = isBlocked
        ? await apiFetch<{ blocked_user_ids: string[] }>(`/api/users/me/blocks/${targetUserId}`, {
            method: 'DELETE',
          })
        : await apiFetch<{ blocked_user_ids: string[] }>('/api/users/me/blocks', {
            method: 'POST',
            body: JSON.stringify({ user_id: targetUserId }),
          });
      setBlockedIds(new Set(res.blocked_user_ids));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleSetBlocks(blockedUserIds: string[]) {
    try {
      const res = await apiFetch<{ blocked_user_ids: string[] }>('/api/users/me/blocks', {
        method: 'PUT',
        body: JSON.stringify({ blocked_user_ids: blockedUserIds }),
      });
      setBlockedIds(new Set(res.blocked_user_ids));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleToggleCollectionPrivacy(col: Collection) {
    try {
      const res = await apiFetch<{ collection: Collection }>(`/api/collections/${col.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_public: !col.is_public }),
      });
      setCollections((prev) => prev.map((c) => (c.id === col.id ? res.collection : c)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleDeleteCollection(col: Collection) {
    try {
      await apiFetch(`/api/collections/${col.id}`, { method: 'DELETE' });
      setCollections((prev) => prev.filter((c) => c.id !== col.id));
      if (openCollectionId === col.id) setOpenCollectionId(null);
      showToast(t.deleted);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleRemoveMemeFromCollection(colId: string, memeId: string) {
    try {
      const res = await apiFetch<{ collection: Collection }>(
        `/api/collections/${colId}/memes/${memeId}`,
        { method: 'DELETE' }
      );
      setCollections((prev) => prev.map((c) => (c.id === colId ? res.collection : c)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleToggleFavorite(meme: Meme) {
    try {
      const res = await apiFetch<{ is_favorite: boolean }>(`/api/memes/${meme.id}/favorite`, {
        method: 'POST',
      });
      setMemes((prev) =>
        prev.map((m) => (m.id === meme.id ? { ...m, is_favorite: res.is_favorite } : m))
      );
    } catch {
      // ignore
    }
  }

  async function handleDeleteMeme(meme: Meme) {
    try {
      await apiFetch(`/api/memes/${meme.id}`, { method: 'DELETE' });
      setMemes((prev) => prev.filter((m) => m.id !== meme.id));
      setCollections((prev) =>
        prev.map((c) => ({
          ...c,
          meme_ids: c.meme_ids.filter((id) => id !== meme.id),
          meme_count: c.meme_ids.includes(meme.id) ? Math.max(0, c.meme_count - 1) : c.meme_count,
        }))
      );
      showToast(t.deleted);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  }

  function clearServerState() {
    setMemes([]);
    setUsers([]);
    setRooms([]);
    setPendingRoomInvites([]);
    setCollections([]);
    setDeliveries([]);
    setStats(null);
    setBlockedIds(new Set());
    setOnlineIds(new Set());
    setDndIds(new Set());
    setTarget({ kind: 'all' });
    setOpenCollectionId(null);
  }

  function handleAuthenticated(u: User, token: string, serverUrl: string) {
    const synced = upsertProfile({
      serverUrl,
      token,
      userId: u.id,
      username: u.username,
      displayName: u.display_name,
    });
    clearServerState();
    setProfiles(synced.profiles);
    setActiveProfileIdState(synced.profile.id);
    setAddingProfile(false);
    setAuthPrefill(null);
    setProfileMenuOpen(false);
    setUser(u);
    setSessionSeq((s) => s + 1);
    if (typeof u.dnd === 'boolean') {
      setSettings((prev) => {
        const next = { ...prev, dnd: Boolean(u.dnd) };
        saveOverlaySettings(next);
        return next;
      });
      syncDesktopDnd(Boolean(u.dnd)).catch(() => {});
    }
  }

  async function handleSwitchProfile(profile: ServerProfile) {
    setProfileMenuOpen(false);
    setSettingsOpen(false);
    setAddingProfile(false);
    setAuthPrefill(null);
    activateProfile(profile.id);
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/me', {}, profile.token, profile.serverUrl);
      const synced = upsertProfile({
        id: profile.id,
        label: profile.label,
        serverUrl: profile.serverUrl,
        token: profile.token,
        userId: res.user.id,
        username: res.user.username,
        displayName: res.user.display_name,
      });
      clearServerState();
      setProfiles(synced.profiles);
      setActiveProfileIdState(synced.profile.id);
      setUser(res.user);
      setSessionSeq((s) => s + 1);
      if (typeof res.user.dnd === 'boolean') {
        setSettings((prev) => {
          const next = { ...prev, dnd: Boolean(res.user.dnd) };
          saveOverlaySettings(next);
          return next;
        });
        syncDesktopDnd(Boolean(res.user.dnd)).catch(() => {});
      }
      showToast(`${tRef.current.switchedProfile} ${res.user.display_name} (${synced.profile.label})`);
    } catch {
      const res = removeProfile(profile.id);
      setProfiles(res.profiles);
      setActiveProfileIdState(res.nextActive?.id ?? null);
      setAuthPrefill({ serverUrl: profile.serverUrl, username: profile.username });
      setUser(null);
      clearServerState();
      showToast(tRef.current.sessionExpired);
    }
  }

  function handleDeleteProfile(id: string) {
    const wasActive = id === activeProfileId;
    const res = removeProfile(id);
    setProfiles(res.profiles);
    setActiveProfileIdState(res.nextActive?.id ?? null);
    showToast(tRef.current.profileRemoved);
    if (wasActive) {
      setProfileMenuOpen(false);
      setSettingsOpen(false);
      if (res.nextActive) {
        void handleSwitchProfile(res.nextActive);
      } else {
        setUser(null);
        clearServerState();
      }
    }
  }

  function handleStartAddProfile() {
    setProfileMenuOpen(false);
    setSettingsOpen(false);
    setAuthPrefill(null);
    setAddingProfile(true);
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setProfileMenuOpen(false);
    if (activeProfileId) {
      const res = removeProfile(activeProfileId);
      setProfiles(res.profiles);
      setActiveProfileIdState(res.nextActive?.id ?? null);
      clearServerState();
      if (res.nextActive) {
        void handleSwitchProfile(res.nextActive);
        return;
      }
    } else {
      setToken(null);
      clearServerState();
    }
    setUser(null);
  }

  async function handleLogoutAll() {
    try {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
    } catch {
      // ignore
    }
    setSettingsOpen(false);
    setProfileMenuOpen(false);
    if (activeProfileId) {
      const res = removeProfile(activeProfileId);
      setProfiles(res.profiles);
      setActiveProfileIdState(res.nextActive?.id ?? null);
    } else {
      setToken(null);
    }
    setUser(null);
    clearServerState();
    showToast(tRef.current.allSessionsRevoked);
  }

  function handleToggleDnd() {
    const enabled = !settings.dnd;
    const next = { ...settings, dnd: enabled };
    setSettings(next);
    saveOverlaySettings(next);
    syncDesktopDnd(enabled).catch(() => {});
    apiFetch('/api/users/me/dnd', {
      method: 'POST',
      body: JSON.stringify({ dnd: enabled }),
    }).catch(() => {});
    showToast(enabled ? t.dndEnabledToast : t.dndDisabledToast);
  }

  function handleReplay(d: Delivery) {
    if (isTauri()) {
      triggerDesktopOverlay(
        {
          mediaUrl: resolveMediaUrl(d.media_url),
          mediaKind: d.media_kind,
          senderName: d.sender_name,
          title: d.meme_title,
          caption: d.caption,
          volume: Math.min(settings.volume, d.volume),
          imageDurationMs: settings.imageDurationMs,
          scale: settings.scale,
          opacity: settings.opacity,
        },
        settings.position
      ).catch(() => {});
    } else {
      window.open(resolveMediaUrl(d.media_url), '_blank', 'noopener,noreferrer');
    }
  }

  const handleSplashDone = useCallback(() => {
    try {
      sessionStorage.setItem('snipe_splash_done', '1');
    } catch {
      // ignore
    }
    setShowSplash(false);
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-black">
        {showSplash && <SplashIntro onDone={handleSplashDone} />}
      </div>
    );
  }

  if (!user || addingProfile) {
    return (
      <>
        {showSplash && <SplashIntro onDone={handleSplashDone} />}
        <AuthView
          t={t}
          profiles={profiles}
          prefill={authPrefill}
          canCancel={Boolean(user && addingProfile)}
          onCancel={() => {
            setAddingProfile(false);
            setAuthPrefill(null);
          }}
          onSelectProfile={(p) => void handleSwitchProfile(p)}
          onDeleteProfile={handleDeleteProfile}
          onAuthenticated={handleAuthenticated}
        />
      </>
    );
  }

  const desktop = isTauri();
  const onlineFriendsCount = otherUsers.filter((u) => onlineIds.has(u.id)).length;
  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? null;

  return (
    <div
      className={
        desktop
          ? 'h-screen overflow-hidden bg-black text-[#EDEDED] flex flex-col'
          : 'min-h-screen bg-black text-[#EDEDED] flex flex-col'
      }
    >
      {showSplash && <SplashIntro onDone={handleSplashDone} />}
      <TitleBar
        wsConnected={wsConnected}
        showStatus
        updateVersion={availableUpdate?.updateAvailable ? availableUpdate.latestVersion : null}
        updateLabel={t.updateBadge}
        updateTitle={t.updateBadgeTitle}
        onOpenUpdate={() => {
          setSettingsInitialTab('updates');
          setSettingsOpen(true);
        }}
      />

      {isDragging && (
        <div className="fixed inset-0 z-40 bg-black/90 border-2 border-dashed border-white m-5 rounded-xl flex flex-col items-center justify-center gap-3 pointer-events-none">
          <Upload className="w-10 h-10 text-white" strokeWidth={2.2} />
          <span className="text-[16px] font-medium text-white">{t.dropMedia}</span>
        </div>
      )}

      <div
        className={
          desktop
            ? `flex-1 min-h-0 flex flex-col ${anyModalOpen ? 'overflow-hidden' : 'overflow-y-auto'}`
            : 'flex-1 flex flex-col'
        }
      >
      {/* Header */}
      <header
        className={
          desktop
            ? 'bg-black border-b border-[#1E1E1E] h-16 shrink-0'
            : 'sticky top-0 z-30 bg-black/95 border-b border-[#1E1E1E] h-16'
        }
      >
        <div className="w-full max-w-[1280px] mx-auto px-5 sm:px-8 h-full flex items-center justify-between gap-4">
          {!desktop ? (
            <div className="flex items-center gap-3 min-w-0">
              <SnipeLogo size={22} className="text-white shrink-0" />
              <span className="text-[16px] font-semibold tracking-[0.16em] text-white leading-none">
                SNIPE
              </span>
              <div className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono-ui uppercase tracking-wider text-[#888888] border border-[#222222] rounded-full px-2.5 py-1 leading-none">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-white' : 'bg-[#444444]'}`}
                />
                <span>{wsConnected ? 'LIVE' : 'SYNC'}</span>
              </div>
            </div>
          ) : (
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2.5 h-10 px-3.5 rounded-lg bg-[#0A0A0A] border border-[#222222] hover:border-[#444444] min-w-0 max-w-[280px] transition-colors duration-75"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${wsConnected ? 'bg-white' : 'bg-[#444444]'}`}
                />
                <div className="min-w-0 text-left leading-tight">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13px] font-semibold text-white truncate">
                      {user.display_name}
                    </span>
                    <span className="text-[11px] font-mono-ui text-[#777777] hidden sm:inline truncate">
                      @{user.username}
                    </span>
                  </div>
                  {activeProfile && (
                    <div className="text-[10px] font-mono-ui text-[#666666] truncate">
                      {activeProfile.label}
                    </div>
                  )}
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#777777] shrink-0 transition-transform duration-100 ${
                    profileMenuOpen ? 'rotate-180 text-white' : ''
                  }`}
                  strokeWidth={2.2}
                />
              </button>

              {profileMenuOpen && (
                <div className="absolute left-0 top-12 z-50 w-72 bg-[#0A0A0A] border border-[#2A2A2A] rounded-xl p-2 shadow-2xl space-y-1">
                  <div className="px-2.5 py-1.5 text-[10px] font-mono-ui uppercase tracking-wider text-[#666666]">
                    {t.profiles}
                  </div>
                  <div className="space-y-1 max-h-60 overflow-y-auto">
                    {profiles.map((p) => {
                      const isActive = p.id === activeProfileId;
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg transition-colors duration-75 ${
                            isActive ? 'bg-[#161616] border border-[#333333]' : 'hover:bg-[#121212] border border-transparent'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (!isActive) void handleSwitchProfile(p);
                              else setProfileMenuOpen(false);
                            }}
                            className="flex-1 min-w-0 text-left flex items-center gap-2"
                          >
                            <Check
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? 'text-white' : 'text-transparent'
                              }`}
                              strokeWidth={2.5}
                            />
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium text-white truncate">
                                {p.displayName}{' '}
                                <span className="text-[11px] font-mono-ui text-[#666666]">
                                  @{p.username}
                                </span>
                              </div>
                              <div className="text-[10px] font-mono-ui text-[#777777] truncate">
                                {p.label}
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProfile(p.id)}
                            className="h-6 w-6 rounded hover:bg-[#241010] text-[#666666] hover:text-[#FF5F5F] flex items-center justify-center shrink-0 transition-colors duration-75"
                            aria-label={t.delete}
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="pt-1 border-t border-[#1E1E1E]">
                    <button
                      type="button"
                      onClick={handleStartAddProfile}
                      className="w-full h-9 px-2.5 rounded-lg hover:bg-[#161616] text-[#DDDDDD] hover:text-white text-[12px] font-medium flex items-center gap-2 transition-colors duration-75"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
                      <span>{t.addProfile}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
          {/* Desktop-only SKIP & Do Not Disturb buttons */}
          {desktop && (
            <>
              <button
                type="button"
                onClick={() => skipDesktopOverlay().catch(() => {})}
                title={`${t.hkSkip} (${settings.hotkeys.skip})`}
                className="h-10 px-3 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#AAAAAA] hover:text-white inline-flex items-center gap-1.5 text-[12px] font-mono-ui transition-all duration-75"
              >
                <SkipForward className="w-4 h-4" strokeWidth={2.2} />
                <span className="hidden md:inline">{t.skip}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleDnd}
                title={`${t.hkToggleDnd} (${settings.hotkeys.toggleDnd})`}
                className={`h-10 px-3.5 rounded-lg border text-[12px] font-mono-ui inline-flex items-center gap-2 transition-all duration-75 ${
                  settings.dnd
                    ? 'bg-white text-black border-white font-semibold'
                    : 'border-[#262626] text-[#AAAAAA] hover:text-white hover:border-[#4A4A4A]'
                }`}
              >
                {settings.dnd ? (
                  <BellOff className="w-4 h-4" strokeWidth={2} />
                ) : (
                  <Bell className="w-4 h-4" strokeWidth={2.2} />
                )}
                <span className="hidden sm:inline">{settings.dnd ? t.dndOn : t.doNotDisturb}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setUploadFile(null);
              setUploadOpen(true);
            }}
            className="h-10 px-4 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] text-black text-[13px] font-semibold rounded-lg inline-flex items-center gap-2 transition-all duration-75"
          >
            <Plus className="w-4 h-4" strokeWidth={2.25} />
            <span>{t.upload}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsInitialTab(undefined);
              setSettingsOpen(true);
            }}
            className="h-10 w-10 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#AAAAAA] hover:text-white flex items-center justify-center transition-all duration-75"
            aria-label={t.settings}
          >
            <Settings className="w-4 h-4" strokeWidth={2.2} />
          </button>

          {!desktop && (
            <button
              type="button"
              onClick={() => openGithubRepo().catch(() => {})}
              className="h-10 w-10 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#AAAAAA] hover:text-white flex items-center justify-center transition-all duration-75"
              aria-label="GitHub"
              title="GitHub — thedreamty/snipe"
            >
              <GithubIcon className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="h-10 w-10 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#AAAAAA] hover:text-white flex items-center justify-center transition-all duration-75"
            aria-label={t.signOut}
            title={`${t.signOut} (${user.display_name})`}
          >
            <LogOut className="w-4 h-4" strokeWidth={2.2} />
          </button>
        </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-5 sm:px-8 py-6 space-y-6">
        {/* Target & Fire Control Panel */}
        <section className="bg-[#080808] border border-[#222222] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Crosshair className="w-4 h-4 text-white" strokeWidth={2.2} />
              <span className="text-[12px] font-mono-ui uppercase tracking-wider text-[#999999]">
                {t.target}
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-[#141414] border border-[#2E2E2E] text-[12px] font-mono-ui text-white">
                {targetLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRoomModalOpen(true)}
                className="h-8 px-3 rounded-lg border border-[#2A2A2A] hover:border-[#555555] text-[12px] font-medium text-[#CCCCCC] hover:text-white inline-flex items-center gap-1.5 transition-all duration-75"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                <span>{t.newSquad}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pendingRoomInvites.length > 0 && (
              <div className="w-full mb-2 space-y-2">
                {pendingRoomInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#0D0D0D] border border-[#333333]"
                  >
                    <div className="text-[13px] text-white min-w-0">
                      <span className="font-mono-ui uppercase text-[11px] text-[#888888] mr-2">
                        {t.squadInvites}
                      </span>
                      <span className="font-semibold">{inv.room_name}</span>
                      <span className="text-[#777777] ml-2">
                        ({t.invitedBy}: {inv.inviter_name})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAcceptRoomInvite(inv)}
                        className="h-8 px-3 rounded-md bg-white hover:bg-[#E5E5E5] text-black text-[12px] font-semibold"
                      >
                        {t.accept}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeclineRoomInvite(inv)}
                        className="h-8 px-3 rounded-md border border-[#333333] hover:border-[#555555] text-[#CCCCCC] hover:text-white text-[12px]"
                      >
                        {t.decline}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setTarget({ kind: 'all' })}
              className={`h-10 px-4 rounded-lg text-[13px] font-mono-ui border inline-flex items-center gap-2 transition-all duration-75 ${
                target.kind === 'all'
                  ? 'bg-white text-black border-white font-semibold'
                  : 'bg-black text-[#BBBBBB] border-[#262626] hover:border-[#4A4A4A] hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" strokeWidth={2.2} />
              <span>
                {t.allOnline} ({onlineFriendsCount})
              </span>
            </button>

            {rooms.map((room) => {
              const active = target.kind === 'room' && target.id === room.id;
              const isOwnerOrAdmin = room.created_by === user.id || user.is_admin;
              return (
                <div key={room.id} className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => setTarget({ kind: 'room', id: room.id, name: room.name })}
                    className={`h-10 px-4 text-[13px] border inline-flex items-center gap-2 transition-all duration-75 rounded-l-lg border-r-0 ${
                      active
                        ? 'bg-white text-black border-white font-semibold'
                        : 'bg-black text-[#DDDDDD] border-[#262626] hover:border-[#4A4A4A] hover:text-white'
                    }`}
                  >
                    <Layers className="w-4 h-4" strokeWidth={2.2} />
                    <span>{room.name}</span>
                    <span
                      className={`text-[11px] font-mono-ui ${
                        active ? 'text-[#444444]' : 'text-[#666666]'
                      }`}
                    >
                      {room.member_ids.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRoom(room)}
                    title={isOwnerOrAdmin ? t.delete : t.leaveSquad}
                    className={`h-10 w-8 rounded-r-lg border flex items-center justify-center transition-all duration-75 ${
                      active
                        ? 'bg-white text-[#555555] hover:text-black border-white border-l-[#DDDDDD]'
                        : 'bg-black text-[#666666] hover:text-[#FF5F5F] border-[#262626] hover:border-[#3B1515]'
                    }`}
                    aria-label={isOwnerOrAdmin ? t.delete : t.leaveSquad}
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={2.2} />
                  </button>
                </div>
              );
            })}

            {manyUsers && usersExpanded && (
              <div className="w-full flex items-center gap-2 mb-1">
                <div className="relative flex-1 max-w-xs">
                  <Search
                    className="w-3.5 h-3.5 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={2.2}
                  />
                  <input
                    type="text"
                    value={targetSearch}
                    onChange={(e) => setTargetSearch(e.target.value)}
                    placeholder={t.searchUsers}
                    className="w-full h-8 pl-8 pr-3 bg-black border border-[#262626] focus:border-[#555555] rounded-lg text-[12px] text-white outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUsersExpanded(false);
                    setTargetSearch('');
                  }}
                  className="h-8 px-3 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[12px] font-mono-ui text-[#AAAAAA] hover:text-white shrink-0"
                >
                  {t.collapseUsers}
                </button>
              </div>
            )}

            <div
              className={`flex flex-wrap items-center gap-2 ${
                manyUsers && usersExpanded ? 'w-full max-h-36 overflow-y-auto pr-1' : 'contents'
              }`}
            >
            {displayedUsers.map((u) => {
              const isOnline = onlineIds.has(u.id);
              const isDnd = dndIds.has(u.id);
              const active = target.kind === 'user' && target.id === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    if (isDnd) {
                      showToast(`${u.display_name} ${t.userInDnd}`);
                      return;
                    }
                    setTarget({ kind: 'user', id: u.id, name: u.display_name });
                  }}
                  className={`h-10 px-4 rounded-lg text-[13px] border inline-flex items-center gap-2.5 transition-all duration-75 ${
                    isDnd
                      ? 'bg-[#080808] text-[#666666] border-[#1E1E1E] cursor-not-allowed'
                      : active
                      ? 'bg-white text-black border-white font-semibold'
                      : 'bg-black text-[#DDDDDD] border-[#262626] hover:border-[#4A4A4A] hover:text-white'
                  }`}
                >
                  {isDnd ? (
                    <BellOff className="w-3.5 h-3.5 text-[#555555] shrink-0" strokeWidth={2.2} />
                  ) : (
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        active
                          ? isOnline
                            ? 'bg-black'
                            : 'bg-[#777777]'
                          : isOnline
                          ? 'bg-white'
                          : 'bg-[#3A3A3A]'
                      }`}
                    />
                  )}
                  <span>{u.display_name}</span>
                  {isDnd && (
                    <span className="text-[10px] font-mono-ui uppercase px-1.5 py-0.5 rounded bg-[#141414] border border-[#262626] text-[#777777]">
                      DND
                    </span>
                  )}
                </button>
              );
            })}
            </div>

            {hiddenUsersCount > 0 && (
              <button
                type="button"
                onClick={() => setUsersExpanded(true)}
                className="h-10 px-3.5 rounded-lg text-[12px] font-mono-ui border border-[#262626] hover:border-[#4A4A4A] bg-[#0A0A0A] text-[#BBBBBB] hover:text-white transition-all duration-75"
              >
                +{hiddenUsersCount} {t.showMoreUsers}
              </button>
            )}

            <button
              type="button"
              onClick={() => setTarget({ kind: 'user', id: user.id, name: t.meTest })}
              className={`h-10 px-3.5 rounded-lg text-[12px] font-mono-ui border transition-all duration-75 ${
                target.kind === 'user' && target.id === user.id
                  ? 'bg-white text-black border-white font-semibold'
                  : 'bg-black text-[#777777] border-[#222222] hover:border-[#444444] hover:text-white'
              }`}
            >
              {t.meTest}
            </button>
          </div>
        </section>

        {/* Controls row: Tabs + Search */}
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
            {(
              [
                ['all', t.tabAll],
                ['favorites', t.tabFavorites],
                ['video', t.tabVideo],
                ['gif', t.tabGif],
                ['image', t.tabImage],
                ['audio', t.tabAudio],
                ['collections', t.tabCollections],
                ['feed', t.tabFeed],
                ['stats', t.tabStats],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setTab(key);
                  if (key !== 'collections') setOpenCollectionId(null);
                }}
                className={`h-9 px-3.5 text-[13px] rounded-lg border shrink-0 inline-flex items-center gap-1.5 transition-all duration-75 ${
                  tab === key
                    ? 'bg-[#141414] border-[#4A4A4A] text-white font-medium'
                    : 'border-transparent text-[#888888] hover:text-white'
                }`}
              >
                {key === 'favorites' && (
                  <Star
                    className="w-3.5 h-3.5"
                    strokeWidth={2.2}
                    fill={tab === 'favorites' ? 'currentColor' : 'none'}
                  />
                )}
                {key === 'stats' && <BarChart3 className="w-3.5 h-3.5" strokeWidth={2.2} />}
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {tab !== 'feed' && tab !== 'stats' && tab !== 'collections' && (
              <div className="relative w-full md:w-64">
                <Search
                  className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={2.2}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="w-full h-10 pl-10 pr-4 bg-[#0A0A0A] border border-[#222222] focus:border-[#555555] rounded-lg text-[13px] text-white outline-none transition-colors duration-75"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing}
              title={t.refresh}
              aria-label={t.refresh}
              className="h-10 w-10 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#AAAAAA] hover:text-white flex items-center justify-center shrink-0 transition-all duration-75"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                strokeWidth={2.2}
              />
            </button>

            {tab === 'collections' && !openCollection && (
              <button
                type="button"
                onClick={() => setCreateCollectionOpen(true)}
                className="h-10 px-4 bg-white hover:bg-[#E5E5E5] text-black text-[13px] font-semibold rounded-lg inline-flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" strokeWidth={2.25} />
                <span>{t.newCollection}</span>
              </button>
            )}
          </div>
        </section>

        {/* Main View */}
        {tab === 'collections' ? (
          openCollection ? (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0A0A0A] border border-[#222222] rounded-xl p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setOpenCollectionId(null)}
                    className="h-9 px-3 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#CCCCCC] hover:text-white inline-flex items-center gap-1.5 text-[12px]"
                  >
                    <ArrowLeft className="w-4 h-4" strokeWidth={2.2} />
                    <span>{t.allCollections}</span>
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[16px] font-semibold text-white truncate">
                        {openCollection.name}
                      </h2>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono-ui px-2 py-0.5 rounded bg-black border border-[#2A2A2A] text-[#BBBBBB]">
                        {openCollection.is_public ? (
                          <Globe className="w-3 h-3" strokeWidth={2.2} />
                        ) : (
                          <Lock className="w-3 h-3" strokeWidth={2.2} />
                        )}
                        {openCollection.is_public ? t.publicCollection : t.privateCollection}
                      </span>
                    </div>
                    {openCollection.description && (
                      <div className="text-[12px] text-[#777777] truncate">
                        {openCollection.description}
                      </div>
                    )}
                  </div>
                </div>

                {(openCollection.created_by === user.id || user.is_admin) && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleCollectionPrivacy(openCollection)}
                      className="h-9 px-3 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[12px] text-[#CCCCCC] hover:text-white inline-flex items-center gap-1.5"
                    >
                      {openCollection.is_public ? (
                        <Lock className="w-3.5 h-3.5" strokeWidth={2.2} />
                      ) : (
                        <Globe className="w-3.5 h-3.5" strokeWidth={2.2} />
                      )}
                      <span>
                        {openCollection.is_public ? t.privateCollection : t.publicCollection}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCollection(openCollection)}
                      className="h-9 w-9 rounded-lg border border-[#262626] hover:border-[#3B1515] text-[#777777] hover:text-[#FF5F5F] flex items-center justify-center"
                      aria-label={t.delete}
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={2.2} />
                    </button>
                  </div>
                )}
              </div>

              {openCollectionMemes.length === 0 ? (
                <div className="border border-dashed border-[#2A2A2A] rounded-xl py-20 text-center text-[14px] text-[#777777]">
                  {t.collectionEmpty}
                </div>
              ) : (
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 transition-all duration-200 ease-out ${
                    refreshing ? 'opacity-35 translate-y-1 pointer-events-none' : 'opacity-100 translate-y-0'
                  }`}
                >
                  {openCollectionMemes.map((meme) => (
                    <MemeCard
                      key={meme.id}
                      t={t}
                      meme={meme}
                      user={user}
                      targetLabel={targetLabel}
                      targetIsDnd={targetIsDnd}
                      isSent={Boolean(sentFlash[meme.id])}
                      onSnipe={() => handleSnipe(meme)}
                      onFav={() => handleToggleFavorite(meme)}
                      onDelete={() => handleDeleteMeme(meme)}
                      onEdit={() => setEditMeme(meme)}
                      onAssignCollection={() => setAssignMeme(meme)}
                      onRemoveFromCollection={
                        openCollection.created_by === user.id || user.is_admin
                          ? () => handleRemoveMemeFromCollection(openCollection.id, meme.id)
                          : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </section>
          ) : collections.length === 0 ? (
            <section className="border border-dashed border-[#2A2A2A] rounded-xl py-24 flex flex-col items-center justify-center gap-4 text-center px-4">
              <FolderPlus className="w-8 h-8 text-[#555555]" strokeWidth={2.2} />
              <div className="text-[15px] text-[#AAAAAA] max-w-md">{t.noCollections}</div>
              <button
                type="button"
                onClick={() => setCreateCollectionOpen(true)}
                className="h-10 px-5 bg-white hover:bg-[#E5E5E5] text-black text-[13px] font-semibold rounded-lg"
              >
                {t.newCollection}
              </button>
            </section>
          ) : (
            <section
              className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 transition-all duration-200 ease-out ${
                refreshing ? 'opacity-35 translate-y-1 pointer-events-none' : 'opacity-100 translate-y-0'
              }`}
            >
              {collections.map((col) => {
                const canManage = col.created_by === user.id || user.is_admin;
                return (
                  <article
                    key={col.id}
                    onClick={() => setOpenCollectionId(col.id)}
                    className="bg-[#0A0A0A] border border-[#222222] hover:border-[#4A4A4A] rounded-xl overflow-hidden cursor-pointer flex flex-col transition-colors duration-75"
                  >
                    <div className="aspect-video bg-black grid grid-cols-2 grid-rows-2 gap-[1px] overflow-hidden">
                      {[0, 1, 2, 3].map((i) => {
                        const url = col.preview_urls[i];
                        return url ? (
                          <img
                            key={i}
                            src={resolveMediaUrl(url)}
                            alt=""
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div key={i} className="bg-[#0C0C0C]" />
                        );
                      })}
                    </div>

                    <div className="p-4 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {col.is_public ? (
                            <Globe className="w-3.5 h-3.5 text-[#888888] shrink-0" strokeWidth={2.2} />
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-[#888888] shrink-0" strokeWidth={2.2} />
                          )}
                          <h3 className="text-[15px] font-semibold text-white truncate">
                            {col.name}
                          </h3>
                        </div>
                        <div className="text-[12px] font-mono-ui text-[#777777] mt-1">
                          {col.creator_name} · {col.meme_count} {t.itemsCount}
                        </div>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCollection(col);
                          }}
                          className="h-8 w-8 rounded-lg border border-[#262626] hover:border-[#3B1515] text-[#666666] hover:text-[#FF5F5F] flex items-center justify-center shrink-0"
                          aria-label={t.delete}
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          )
        ) : tab === 'stats' ? (
          <section
            className={`space-y-5 transition-all duration-200 ease-out ${
              refreshing ? 'opacity-35 translate-y-1 pointer-events-none' : 'opacity-100 translate-y-0'
            }`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-[#0A0A0A] border border-[#222222] rounded-xl p-5">
                <div className="text-[11px] font-mono-ui uppercase tracking-wider text-[#777777]">
                  {t.vaultMemes}
                </div>
                <div className="text-[32px] font-semibold text-white mt-1.5 font-mono-ui">
                  {stats ? stats.total_memes : '—'}
                </div>
              </div>
              <div className="bg-[#0A0A0A] border border-[#222222] rounded-xl p-5">
                <div className="text-[11px] font-mono-ui uppercase tracking-wider text-[#777777]">
                  {t.totalSnipes}
                </div>
                <div className="text-[32px] font-semibold text-white mt-1.5 font-mono-ui">
                  {stats ? stats.total_deliveries : '—'}
                </div>
              </div>
              <div className="bg-[#0A0A0A] border border-[#222222] rounded-xl p-5">
                <div className="text-[11px] font-mono-ui uppercase tracking-wider text-[#777777]">
                  {t.storageUsed}
                </div>
                <div className="text-[32px] font-semibold text-white mt-1.5 font-mono-ui">
                  {stats ? formatBytes(stats.total_bytes) : '—'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <LeaderCard
                title={t.topSnipers}
                entries={stats?.top_snipers ?? []}
                emptyText={t.noDataYet}
              />
              <LeaderCard
                title={t.mostSniped}
                entries={stats?.top_targets ?? []}
                emptyText={t.noDataYet}
              />
              <LeaderCard
                title={t.mostFiredMemes}
                entries={(stats?.top_memes ?? []).map((m) => ({
                  id: m.id,
                  name: m.title,
                  count: m.count,
                }))}
                emptyText={t.noDataYet}
              />
            </div>
          </section>
        ) : tab === 'feed' ? (
          <section
            className={`border border-[#222222] rounded-xl divide-y divide-[#1A1A1A] bg-[#060606] transition-all duration-200 ease-out ${
              refreshing ? 'opacity-35 translate-y-1 pointer-events-none' : 'opacity-100 translate-y-0'
            }`}
          >
            {deliveries.length === 0 ? (
              <div className="py-20 text-center text-[14px] text-[#777777]">{t.noSnipesYet}</div>
            ) : (
              deliveries.map((d) => {
                const dest = d.target_name || d.target_room_name || t.all;
                return (
                  <div
                    key={d.id}
                    className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#0D0D0D] transition-colors duration-75"
                  >
                    <div className="min-w-0 flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-lg bg-[#111111] border border-[#262626] flex items-center justify-center shrink-0">
                        {d.media_kind === 'video' ? (
                          <Film className="w-5 h-5 text-[#CCCCCC]" strokeWidth={2.2} />
                        ) : d.media_kind === 'audio' ? (
                          <Volume2 className="w-5 h-5 text-[#CCCCCC]" strokeWidth={2.2} />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-[#CCCCCC]" strokeWidth={2.2} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] text-white truncate">
                          <span className="font-semibold">{d.sender_name}</span>
                          <span className="text-[#666666]"> → </span>
                          <span className="font-medium">{dest}</span>
                          <span className="text-[#666666]"> · </span>
                          <span className="text-[#DDDDDD]">{d.meme_title}</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-[12px] font-mono-ui text-[#777777] mt-0.5">
                          <Clock className="w-3.5 h-3.5" strokeWidth={2.2} />
                          <span>{formatRelativeTime(d.created_at, resolvedLang)}</span>
                          {d.caption && (
                            <span className="truncate max-w-[260px] text-[#AAAAAA]">
                              "{d.caption}"
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleReplay(d)}
                      className="h-9 px-3.5 border border-[#2E2E2E] hover:border-[#666666] text-[#EDEDED] text-[12px] font-mono-ui rounded-lg inline-flex items-center gap-1.5 shrink-0 transition-all duration-75"
                    >
                      <Play className="w-3.5 h-3.5" strokeWidth={2.2} />
                      <span>{t.play}</span>
                    </button>
                  </div>
                );
              })
            )}
          </section>
        ) : filteredMemes.length === 0 ? (
          <section className="border border-dashed border-[#2A2A2A] rounded-xl py-24 flex flex-col items-center justify-center gap-4 text-center px-4">
            <Upload className="w-8 h-8 text-[#555555]" strokeWidth={2.2} />
            <div className="text-[15px] text-[#AAAAAA]">
              {memes.length === 0 ? t.vaultEmpty : t.noFilterMatch}
            </div>
            {memes.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  setUploadFile(null);
                  setUploadOpen(true);
                }}
                className="h-10 px-5 bg-white hover:bg-[#E5E5E5] text-black text-[13px] font-semibold rounded-lg transition-all duration-75"
              >
                {t.uploadMeme}
              </button>
            )}
          </section>
        ) : (
          <section
            className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 transition-all duration-200 ease-out ${
              refreshing ? 'opacity-35 translate-y-1 pointer-events-none' : 'opacity-100 translate-y-0'
            }`}
          >
            {filteredMemes.map((meme) => (
              <MemeCard
                key={meme.id}
                t={t}
                meme={meme}
                user={user}
                targetLabel={targetLabel}
                targetIsDnd={targetIsDnd}
                isSent={Boolean(sentFlash[meme.id])}
                onSnipe={() => handleSnipe(meme)}
                onFav={() => handleToggleFavorite(meme)}
                onDelete={() => handleDeleteMeme(meme)}
                onEdit={() => setEditMeme(meme)}
                onAssignCollection={() => setAssignMeme(meme)}
              />
            ))}
          </section>
        )}
      </main>
      </div>

      {/* Modals */}
      {uploadOpen && (
        <UploadModal
          t={t}
          initialFile={uploadFile}
          onClose={() => {
            setUploadOpen(false);
            setUploadFile(null);
          }}
          onUploaded={(meme, deduplicated) => {
            setMemes((prev) => [meme, ...prev.filter((m) => m.id !== meme.id)]);
            showToast(deduplicated ? t.deduplicated : t.uploadedVault);
          }}
        />
      )}

      {roomModalOpen && (
        <RoomModal
          t={t}
          users={users}
          currentUserId={user.id}
          onClose={() => setRoomModalOpen(false)}
          onCreated={(room) => {
            setRooms((prev) => [room, ...prev]);
            setTarget({ kind: 'room', id: room.id, name: room.name });
            showToast(t.squadCreated);
          }}
        />
      )}

      {createCollectionOpen && (
        <CollectionCreateModal
          t={t}
          onClose={() => setCreateCollectionOpen(false)}
          onCreated={(col) => {
            setCollections((prev) => [col, ...prev]);
            setTab('collections');
            setOpenCollectionId(col.id);
          }}
        />
      )}

      {assignMeme && (
        <CollectionAssignModal
          t={t}
          memeId={assignMeme.id}
          memeTitle={assignMeme.title}
          editableCollections={editableCollections}
          onClose={() => setAssignMeme(null)}
          onUpdated={(updated) => {
            setCollections((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
          onRequestCreate={() => setCreateCollectionOpen(true)}
        />
      )}

      {editMeme && (
        <EditMemeModal
          t={t}
          meme={editMeme}
          onClose={() => setEditMeme(null)}
          onSaved={(updated) => {
            setMemes((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
            showToast(t.updated);
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          t={t}
          resolvedLang={resolvedLang}
          langSetting={langSetting}
          onLangChange={handleLangChange}
          user={user}
          users={users}
          onlineIds={onlineIds}
          onUsersMutated={() => void refreshUsersAndMe()}
          profiles={profiles}
          activeProfileId={activeProfileId}
          onSwitchProfile={(p) => void handleSwitchProfile(p)}
          onAddProfile={handleStartAddProfile}
          onDeleteProfile={handleDeleteProfile}
          blockedIds={blockedIds}
          onToggleBlock={handleToggleBlock}
          onSetBlocks={handleSetBlocks}
          settings={settings}
          sampleMeme={memes[0] || null}
          onSettingsChange={setSettings}
          onLogoutAll={handleLogoutAll}
          initialTab={settingsInitialTab}
          initialUpdateInfo={availableUpdate}
          onUpdateInfoFound={setAvailableUpdate}
          localHostRunning={localHostRunning}
          onLocalHostRunningChange={setLocalHostRunning}
          onConnectLocalHost={(url, inv) => {
            setSettingsOpen(false);
            setAuthPrefill({
              serverUrl: url,
              inviteCode: inv ?? undefined,
            });
            setAddingProfile(true);
          }}
          onOpenWhatsNew={() => setWhatsNewOpen(true)}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsInitialTab(undefined);
          }}
        />
      )}

      {whatsNewOpen && (
        <WhatsNewModal
          t={t}
          lang={resolvedLang}
          version={appVersion}
          onClose={() => {
            setLastSeenVersion(appVersion);
            setWhatsNewOpen(false);
          }}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#0A0A0A] border border-[#3A3A3A] text-white text-[13px] font-mono-ui px-4 py-2.5 rounded-lg shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
