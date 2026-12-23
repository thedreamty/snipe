import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  Copy,
  Download,
  Gamepad2,
  Globe,
  KeyRound,
  Keyboard,
  Link2,
  Monitor,
  MousePointerClick,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_HOTKEYS,
  apiFetch,
  checkDesktopUpdate,
  getDesktopAutostart,
  getDesktopVersion,
  getGithubRepo,
  getServerUrl,
  installDesktopUpdate,
  isTauri,
  listActiveProcesses,
  resolveMediaUrl,
  saveOverlaySettings,
  setDesktopAutostart,
  setDesktopClickToClose,
  setDesktopCloseToTray,
  setDesktopExcludedProcesses,
  setGithubRepo,
  syncDesktopDnd,
  triggerDesktopOverlay,
  updateDesktopShortcuts,
} from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type {
  ActiveProcessInfo,
  HotkeyConfig,
  Invite,
  LangSetting,
  Meme,
  OverlayPosition,
  OverlaySettings,
  UpdateInfo,
  User,
} from '../types';

type SettingsTab = 'overlay' | 'hotkeys' | 'autodnd' | 'updates' | 'general' | 'invites';
type InviteFilter = 'active' | 'used' | 'all';

interface Props {
  t: I18nDict;
  langSetting: LangSetting;
  onLangChange: (next: LangSetting) => void;
  user: User;
  users: User[];
  blockedIds: Set<string>;
  onToggleBlock: (userId: string) => void;
  onSetBlocks: (blockedUserIds: string[]) => void;
  settings: OverlaySettings;
  sampleMeme: Meme | null;
  onSettingsChange: (next: OverlaySettings) => void;
  onLogoutAll: () => void;
  onClose: () => void;
}

const POSITION_SQUARES: { id: OverlayPosition; className: string }[] = [
  { id: 'top-left', className: 'top-3 left-3' },
  { id: 'top-right', className: 'top-3 right-3' },
  { id: 'center', className: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2' },
  { id: 'bottom-left', className: 'bottom-3 left-3' },
  { id: 'bottom-right', className: 'bottom-3 right-3' },
];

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
  langSetting,
  onLangChange,
  user,
  users,
  blockedIds,
  onToggleBlock,
  onSetBlocks,
  settings,
  sampleMeme,
  onSettingsChange,
  onLogoutAll,
  onClose,
}: Props) {
  const desktop = isTauri();
  const initialTab: SettingsTab = desktop ? 'overlay' : 'general';
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);

  // Invites
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteFilter, setInviteFilter] = useState<InviteFilter>('active');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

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
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [repoInput, setRepoInput] = useState(getGithubRepo());
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  useEffect(() => {
    if (desktop) {
      getDesktopAutostart()
        .then(setAutostart)
        .catch(() => {});
      getDesktopVersion()
        .then(setAppVersion)
        .catch(() => {});
    }
    if (!user.is_admin) return;
    apiFetch<{ invites: Invite[] }>('/api/invites')
      .then((res) => setInvites(res.invites))
      .catch(() => {});
  }, [desktop, user.is_admin]);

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
    if (desktop && activeTab === 'autodnd') {
      void refreshActiveApps();
    }
  }, [desktop, activeTab]);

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

  const tabs: { id: SettingsTab; label: string; icon: typeof Monitor }[] = [
    ...(desktop
      ? [
          { id: 'overlay' as SettingsTab, label: t.stOverlay, icon: Monitor },
          { id: 'hotkeys' as SettingsTab, label: t.stHotkeys, icon: Keyboard },
          { id: 'autodnd' as SettingsTab, label: t.stAutoDnd, icon: Gamepad2 },
          { id: 'updates' as SettingsTab, label: t.stUpdates, icon: Download },
        ]
      : []),
    { id: 'general', label: t.stGeneral, icon: SlidersHorizontal },
    ...(user.is_admin ? [{ id: 'invites' as SettingsTab, label: t.stInvites, icon: KeyRound }] : []),
  ];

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
      await setDesktopAutostart(next);
      setAutostart(next);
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
    await triggerDesktopOverlay(
      {
        mediaUrl: resolveMediaUrl(sampleMeme.media_url),
        mediaKind: sampleMeme.media_kind,
        senderName: user.display_name,
        title: sampleMeme.title,
        caption: 'Overlay test',
        volume: settings.volume,
        imageDurationMs: settings.imageDurationMs,
        scale: settings.scale,
        opacity: settings.opacity,
      },
      settings.position
    );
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
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Failed to check updates');
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleInstallUpdate() {
    if (!updateInfo?.downloadUrl) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    try {
      await installDesktopUpdate(updateInfo.downloadUrl);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Failed to install update');
      setInstallingUpdate(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-[720px] h-[560px] max-h-[88vh] flex flex-col bg-[#0A0A0A] border border-[#262626] rounded-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1E1E1E] shrink-0">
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

        {/* Fixed 2-column body: Left sidebar + Right scrolling pane */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          <nav className="sm:w-48 shrink-0 bg-[#050505] border-b sm:border-b-0 sm:border-r border-[#1A1A1A] p-2.5 sm:p-3 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-10 px-3 rounded-lg text-[13px] font-medium shrink-0 flex items-center justify-between gap-2 transition-all duration-75 ${
                    active
                      ? 'bg-white text-black font-semibold'
                      : 'text-[#888888] hover:text-white hover:bg-[#141414]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                    <span className="truncate">{tab.label}</span>
                  </span>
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
          </nav>

          {/* Tab body */}
          <div className="flex-1 min-h-0 p-6 overflow-y-auto space-y-5">
          {activeTab === 'overlay' && desktop && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  {t.screenCorner}
                </span>
                <button
                  type="button"
                  onClick={handleTestOverlay}
                  disabled={!sampleMeme}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-[12px] font-semibold bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-40 text-black rounded-lg transition-all duration-75"
                >
                  <Play className="w-3.5 h-3.5" strokeWidth={2} />
                  <span>{t.testOverlay}</span>
                </button>
              </div>

              {/* Visual 16:9 Monitor Position Picker */}
              <div className="relative aspect-video w-full bg-black border border-[#2A2A2A] rounded-xl overflow-hidden">
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span className="text-[11px] font-mono-ui uppercase tracking-[0.2em] text-[#2A2A2A]">
                    {t.screenPreview}
                  </span>
                </div>
                {POSITION_SQUARES.map((sq) => {
                  const active = settings.position === sq.id;
                  return (
                    <button
                      key={sq.id}
                      type="button"
                      onClick={() => update({ position: sq.id })}
                      aria-label={sq.id}
                      style={
                        active
                          ? {
                              opacity: settings.opacity,
                              transform: `${sq.id === 'center' ? 'translate(-50%, -50%) ' : ''}scale(${Math.max(0.7, Math.min(1.25, settings.scale))})`,
                            }
                          : undefined
                      }
                      className={`absolute w-16 h-11 rounded-lg border transition-all duration-75 flex items-center justify-center ${sq.className} ${
                        active
                          ? 'bg-white border-white shadow-[0_0_24px_rgba(255,255,255,0.2)]'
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

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#DDDDDD]">{t.scale}</span>
                    <span className="font-mono-ui text-white">
                      {Math.round(settings.scale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.5}
                    step={0.05}
                    value={settings.scale}
                    onChange={(e) => update({ scale: parseFloat(e.target.value) })}
                    className="w-full accent-white h-2"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#DDDDDD]">{t.opacity}</span>
                    <span className="font-mono-ui text-white">
                      {Math.round(settings.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1.0}
                    step={0.05}
                    value={settings.opacity}
                    onChange={(e) => update({ opacity: parseFloat(e.target.value) })}
                    className="w-full accent-white h-2"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-[#DDDDDD]">{t.maxVolume}</span>
                  <span className="font-mono-ui text-white">
                    {Math.round(settings.volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.volume}
                  onChange={(e) => update({ volume: parseFloat(e.target.value) })}
                  className="w-full accent-white h-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#DDDDDD]">{t.imageDuration}</span>
                    <span className="font-mono-ui text-white">
                      {Math.round(settings.imageDurationMs / 1000)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3000}
                    max={15000}
                    step={1000}
                    value={settings.imageDurationMs}
                    onChange={(e) =>
                      update({ imageDurationMs: parseInt(e.target.value, 10) })
                    }
                    className="w-full accent-white h-2"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#DDDDDD]">{t.cooldown}</span>
                    <span className="font-mono-ui text-white">
                      {settings.cooldownSec === 0 ? t.queueAll : `${settings.cooldownSec}s`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={1}
                    value={settings.cooldownSec}
                    onChange={(e) => update({ cooldownSec: parseInt(e.target.value, 10) })}
                    className="w-full accent-white h-2"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => update({ clickToClose: !settings.clickToClose })}
                className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75 text-left gap-3"
              >
                <div>
                  <div className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                    <MousePointerClick className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                    <span>{t.clickToDismiss}</span>
                  </div>
                  <div className="text-[11px] text-[#666666] mt-0.5 pl-6">
                    {t.clickToDismissHint}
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
                  placeholder={t.addProcessPlaceholder}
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

          {activeTab === 'updates' && desktop && (
            <div className="space-y-4">
              <div className="flex items-center justify-between py-3 px-4 bg-black border border-[#1E1E1E] rounded-lg">
                <span className="text-[13px] text-[#AAAAAA]">{t.currentVersion}</span>
                <span className="text-[13px] font-mono-ui text-white">v{appVersion}</span>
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
                <div className="text-[13px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-4 py-2.5">
                  {updateError}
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
                    <pre className="text-[12px] text-[#AAAAAA] whitespace-pre-wrap max-h-36 overflow-y-auto font-sans">
                      {updateInfo.releaseNotes}
                    </pre>
                  )}

                  {updateInfo.updateAvailable &&
                    (updateInfo.downloadUrl ? (
                      <button
                        type="button"
                        onClick={handleInstallUpdate}
                        disabled={installingUpdate}
                        className="w-full h-10 bg-white hover:bg-[#E5E5E5] disabled:opacity-50 text-black text-[13px] font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-all duration-75"
                      >
                        <Download className="w-4 h-4" strokeWidth={2} />
                        <span>{installingUpdate ? t.installing : t.downloadInstall}</span>
                      </button>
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

              <div className="pt-5 border-t border-[#1E1E1E] space-y-3">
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
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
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

              {desktop && (
                <div className="pt-5 border-t border-[#1E1E1E] space-y-2.5">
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

                  <button
                    type="button"
                    onClick={handleToggleAutostart}
                    disabled={autostartBusy}
                    className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75"
                  >
                    <span className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                      <Power className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
                      <span>{t.autostart}</span>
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
                </div>
              )}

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
  );
}
