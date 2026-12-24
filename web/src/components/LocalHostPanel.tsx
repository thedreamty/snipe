import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FolderOpen,
  KeyRound,
  Play,
  Radio,
  Server,
  Square,
} from 'lucide-react';
import {
  getLocalHostStatus,
  loadLocalHostConfig,
  openLocalHostDataDir,
  saveLocalHostConfig,
  startLocalHost,
  stopLocalHost,
} from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { LocalHostConfig, LocalHostStatus } from '../types';

interface Props {
  t: I18nDict;
  onStatusChange?: (status: LocalHostStatus) => void;
  onConnectLocal?: (url: string, inviteCode?: string | null) => void;
}

export function LocalHostPanel({ t, onStatusChange, onConnectLocal }: Props) {
  const [config, setConfig] = useState<LocalHostConfig>(() => loadLocalHostConfig());
  const [status, setStatus] = useState<LocalHostStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    getLocalHostStatus()
      .then((st) => {
        if (st) {
          setStatus(st);
          onStatusChange?.(st);
        }
      })
      .catch(() => {});
  }, [onStatusChange]);

  function updateConfig(patch: Partial<LocalHostConfig>) {
    const next = { ...config, ...patch };
    setConfig(next);
    saveLocalHostConfig(next);
  }

  async function handleStart() {
    setBusy(true);
    setError(null);
    try {
      const port = Math.max(1024, Math.min(65535, Math.round(config.port || 8090)));
      const maxUploadMb = Math.max(5, Math.min(100, Math.round(config.maxUploadMb || 25)));
      const nextCfg = { ...config, port, maxUploadMb };
      setConfig(nextCfg);
      saveLocalHostConfig(nextCfg);

      const st = await startLocalHost(port, maxUploadMb);
      setStatus(st);
      onStatusChange?.(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start server');
    } finally {
      setBusy(false);
    }
  }

  async function handleStop() {
    setBusy(true);
    setError(null);
    try {
      const st = await stopLocalHost();
      setStatus(st);
      onStatusChange?.(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop server');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy(text: string, marker: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(marker);
      window.setTimeout(() => setCopiedKey((k) => (k === marker ? null : k)), 1400);
    } catch {
      // ignore
    }
  }

  const running = Boolean(status?.running);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-2 text-[12px] font-mono-ui uppercase tracking-wider text-[#888888]">
          <Server className="w-4 h-4" strokeWidth={2.2} />
          <span>{t.localHostTitle}</span>
        </div>
        <div className="text-[12px] text-[#777777] mt-1">{t.localHostHint}</div>
      </div>

      {/* Status & Start/Stop bar */}
      <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-black border border-[#222222]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              running ? 'bg-white shadow-[0_0_12px_rgba(255,255,255,0.65)]' : 'bg-[#3A3A3A]'
            }`}
          />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white">
              {running ? t.localHostRunning : t.localHostStopped}
            </div>
            {running && status && (
              <div className="text-[11px] font-mono-ui text-[#777777] truncate">
                {status.localUrl}
              </div>
            )}
          </div>
        </div>

        {running ? (
          <button
            type="button"
            onClick={() => void handleStop()}
            disabled={busy}
            className="h-9 px-4 rounded-lg border border-[#3B1515] bg-[#1A0909] hover:bg-[#2A1010] text-[#FF5F5F] text-[12px] font-semibold inline-flex items-center gap-2 disabled:opacity-50 shrink-0 transition-all duration-75"
          >
            <Square className="w-3.5 h-3.5 fill-current" strokeWidth={2} />
            <span>{busy ? t.stoppingServer : t.stopServer}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleStart()}
            disabled={busy}
            className="h-9 px-4 rounded-lg bg-white hover:bg-[#E5E5E5] text-black text-[12px] font-semibold inline-flex items-center gap-2 disabled:opacity-50 shrink-0 transition-all duration-75"
          >
            <Play className="w-3.5 h-3.5 fill-current" strokeWidth={2} />
            <span>{busy ? t.startingServer : t.startServer}</span>
          </button>
        )}
      </div>

      {/* Port & max upload settings */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-mono-ui uppercase tracking-wider text-[#777777] mb-1.5">
            {t.hostPort}
          </label>
          <input
            type="number"
            min={1024}
            max={65535}
            disabled={running || busy}
            value={config.port}
            onChange={(e) => updateConfig({ port: parseInt(e.target.value, 10) || 8090 })}
            className="w-full h-10 px-3 bg-black border border-[#262626] focus:border-[#666666] disabled:opacity-50 rounded-lg text-[13px] font-mono-ui text-white outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-mono-ui uppercase tracking-wider text-[#777777] mb-1.5">
            {t.hostMaxUpload}
          </label>
          <input
            type="number"
            min={5}
            max={100}
            disabled={running || busy}
            value={config.maxUploadMb}
            onChange={(e) => updateConfig({ maxUploadMb: parseInt(e.target.value, 10) || 25 })}
            className="w-full h-10 px-3 bg-black border border-[#262626] focus:border-[#666666] disabled:opacity-50 rounded-lg text-[13px] font-mono-ui text-white outline-none"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => updateConfig({ autoStart: !config.autoStart })}
        className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75 text-left gap-3"
      >
        <div>
          <div className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
            <Radio className="w-4 h-4 text-[#AAAAAA]" strokeWidth={2.2} />
            <span>{t.autoStartHost}</span>
          </div>
          <div className="text-[11px] text-[#666666] mt-0.5 pl-6">{t.autoStartHostHint}</div>
        </div>
        <span
          className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
            config.autoStart ? 'bg-white justify-end' : 'bg-[#222222] justify-start'
          }`}
        >
          <span
            className={`w-4 h-4 rounded-full ${config.autoStart ? 'bg-black' : 'bg-[#888888]'}`}
          />
        </span>
      </button>

      {error && (
        <div className="text-[12px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-3.5 py-2.5">
          {error}
        </div>
      )}

      {running && status && (
        <div className="space-y-3 pt-1">
          {status.bootstrapInvite && (
            <div className="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#333333] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-mono-ui uppercase tracking-wider text-[#888888]">
                  <KeyRound className="w-3 h-3" strokeWidth={2.2} />
                  <span>{t.adminInviteCode}</span>
                </div>
                <div className="text-[15px] font-mono-ui font-semibold text-white tracking-wider mt-0.5">
                  {status.bootstrapInvite}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(status.bootstrapInvite!, 'invite')}
                className="h-8 px-3 rounded-lg border border-[#333333] hover:border-[#666666] text-[11px] font-mono-ui text-white inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedKey === 'invite' ? (
                  <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                ) : (
                  <Copy className="w-3.5 h-3.5" strokeWidth={2.2} />
                )}
                <span>{copiedKey === 'invite' ? t.copied : t.copy}</span>
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[11px] font-mono-ui uppercase tracking-wider text-[#777777]">
              {t.shareAddresses}
            </div>
            <div className="space-y-1.5">
              {status.addresses.map((addr) => (
                <div
                  key={addr.url}
                  className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-black border border-[#1E1E1E]"
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-mono-ui text-white truncate">{addr.url}</div>
                    <div className="text-[10px] font-mono-ui text-[#666666]">{addr.label}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(addr.url, addr.url)}
                    className="h-7 px-2.5 rounded border border-[#262626] hover:border-[#555555] text-[11px] font-mono-ui text-[#BBBBBB] hover:text-white inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedKey === addr.url ? (
                      <Check className="w-3 h-3 text-white" strokeWidth={2.4} />
                    ) : (
                      <Copy className="w-3 h-3" strokeWidth={2.2} />
                    )}
                    <span>{copiedKey === addr.url ? t.copied : t.copy}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {onConnectLocal && (
            <button
              type="button"
              onClick={() => onConnectLocal(status.localUrl, status.bootstrapInvite)}
              className="w-full h-10 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] text-black text-[13px] font-semibold rounded-lg transition-all duration-75"
            >
              {t.connectMyServer}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1A1A1A]">
        <button
          type="button"
          onClick={() => openLocalHostDataDir().catch(() => {})}
          className="h-8 px-3 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[11px] font-mono-ui text-[#AAAAAA] hover:text-white inline-flex items-center gap-1.5 transition-colors duration-75"
        >
          <FolderOpen className="w-3.5 h-3.5" strokeWidth={2.2} />
          <span>{t.openDataFolder}</span>
        </button>
      </div>

      <div className="text-[11px] text-[#666666] leading-relaxed">{t.hostNetworkHint}</div>
    </div>
  );
}
