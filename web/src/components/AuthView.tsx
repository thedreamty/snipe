import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Server, Shield, Trash2, X } from 'lucide-react';
import { SnipeLogo } from './SnipeLogo';
import { TitleBar } from './TitleBar';
import { LocalHostPanel } from './LocalHostPanel';
import { apiFetch, getServerUrl, isDesktopApp, isTauri, setServerUrl, setToken } from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { ServerProfile, User } from '../types';

interface Props {
  t: I18nDict;
  profiles?: ServerProfile[];
  prefill?: { serverUrl?: string; username?: string; inviteCode?: string } | null;
  canCancel?: boolean;
  onCancel?: () => void;
  onSelectProfile?: (profile: ServerProfile) => void;
  onDeleteProfile?: (id: string) => void;
  onAuthenticated: (user: User, token: string, serverUrl: string) => void;
}

export function AuthView({
  t,
  profiles = [],
  prefill = null,
  canCancel = false,
  onCancel,
  onSelectProfile,
  onDeleteProfile,
  onAuthenticated,
}: Props) {
  const [mode, setMode] = useState<'login' | 'register'>(
    prefill?.inviteCode ? 'register' : 'login'
  );
  const [serverInput, setServerInput] = useState(
    prefill?.serverUrl ?? (canCancel ? '' : getServerUrl())
  );
  const [showServerConfig, setShowServerConfig] = useState(
    isTauri() || canCancel || !getServerUrl()
  );
  const [username, setUsername] = useState(prefill?.username ?? '');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [inviteCode, setInviteCode] = useState(prefill?.inviteCode ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const manualModeRef = useRef(Boolean(prefill?.inviteCode));

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite');
    if (inv && inv.trim()) {
      manualModeRef.current = true;
      setMode('register');
      setInviteCode(inv.trim().toUpperCase());
    }
  }, []);

  useEffect(() => {
    const cleaned = serverInput.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/.+/i.test(cleaned)) {
      setNeedsSetup(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`${cleaned}/api/auth/setup-status`);
        if (!res.ok) {
          if (!cancelled) setNeedsSetup(false);
          return;
        }
        const data = (await res.json()) as { needs_setup?: boolean };
        if (cancelled) return;
        const flag = Boolean(data?.needs_setup);
        setNeedsSetup(flag);
        if (flag && !manualModeRef.current) {
          setMode('register');
        }
      } catch {
        if (!cancelled) setNeedsSetup(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [serverInput]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const targetBase = serverInput.trim().replace(/\/+$/, '');
      if (!/^https?:\/\/.+/i.test(targetBase)) {
        throw new Error('Enter a valid server URL (https://...)');
      }
      setServerUrl(targetBase);

      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { username, password }
          : {
              username,
              display_name: displayName || username,
              password,
              invite_code: inviteCode,
            };

      const data = await apiFetch<{ token: string; user: User }>(
        endpoint,
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
        null,
        targetBase
      );

      setToken(data.token);
      onAuthenticated(data.user, data.token, targetBase);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-black text-[#EDEDED] flex flex-col safe-top safe-bottom">
      <TitleBar />
      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-5">
        <div className="w-full max-w-[420px]">
          <div className="flex items-center justify-between mb-7">
            <div className="flex items-center gap-3">
              {canCancel && onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="h-9 px-2.5 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#999999] hover:text-white inline-flex items-center gap-1.5 text-[12px] transition-all duration-75"
                  aria-label={t.back}
                >
                  <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>{t.back}</span>
                </button>
              )}
              <SnipeLogo size={26} className="text-white" />
              <span className="text-[18px] font-semibold tracking-[0.16em] text-white">SNIPE</span>
            </div>
            <button
              type="button"
              onClick={() => setShowServerConfig((v) => !v)}
              className="flex items-center gap-2 text-[12px] font-mono-ui text-[#999999] hover:text-white border border-[#262626] hover:border-[#4A4A4A] rounded-lg px-3 py-1.5 transition-all duration-75"
              title={t.serverUrl}
            >
              <Server className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>{t.host}</span>
            </button>
          </div>

          <div className="bg-[#0A0A0A] border border-[#262626] rounded-xl p-5 sm:p-7">
            {needsSetup && (
              <div className="mb-5 p-3.5 rounded-lg bg-black border border-[#3A3A3A] flex items-start gap-3">
                <Shield className="w-4 h-4 text-white shrink-0 mt-0.5" strokeWidth={2.2} />
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-white">{t.firstSetupTitle}</div>
                  <div className="text-[11px] text-[#999999] mt-0.5 leading-relaxed">
                    {t.firstSetupHint}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-black border border-[#1E1E1E] rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  manualModeRef.current = true;
                  setMode('login');
                  setShowPassword(false);
                  setError(null);
                }}
                className={`h-9 text-[13px] font-medium rounded-md transition-all duration-75 ${
                  mode === 'login'
                    ? 'bg-white text-black font-semibold'
                    : 'text-[#888888] hover:text-white'
                }`}
              >
                {t.signIn}
              </button>
              <button
                type="button"
                onClick={() => {
                  manualModeRef.current = true;
                  setMode('register');
                  setShowPassword(false);
                  setError(null);
                }}
                className={`h-9 text-[13px] font-medium rounded-md transition-all duration-75 ${
                  mode === 'register'
                    ? 'bg-white text-black font-semibold'
                    : 'text-[#888888] hover:text-white'
                }`}
              >
                {t.inviteSignup}
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {showServerConfig && (
                <div>
                  <label className="block text-[12px] uppercase tracking-wider text-[#888888] mb-2 font-mono-ui">
                    {t.serverUrl}
                  </label>
                  <input
                    type="url"
                    value={serverInput}
                    onChange={(e) => setServerInput(e.target.value)}
                    placeholder="https://snipe.example.com"
                    className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white font-mono-ui outline-none transition-colors duration-75"
                    required
                  />
                </div>
              )}

              <div>
                <label className="block text-[12px] uppercase tracking-wider text-[#888888] mb-2 font-mono-ui">
                  {t.username}
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alex"
                  autoComplete="username"
                  className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
                  required
                />
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-[12px] uppercase tracking-wider text-[#888888] mb-2 font-mono-ui">
                    {t.displayName}
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex"
                    className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
                  />
                </div>
              )}

              <div>
                <label className="block text-[12px] uppercase tracking-wider text-[#888888] mb-2 font-mono-ui">
                  {t.password}
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className="w-full h-11 pl-4 pr-11 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t.hidePassword : t.showPassword}
                    title={showPassword ? t.hidePassword : t.showPassword}
                    className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-[#777777] hover:text-white transition-colors duration-75"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={2.2} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={2.2} />
                    )}
                  </button>
                </div>
                {mode === 'register' && (
                  <div className="text-[11px] text-[#666666] mt-1">{t.passwordMinHint}</div>
                )}
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-[12px] uppercase tracking-wider text-[#888888] mb-2 font-mono-ui">
                    {t.inviteCode}
                  </label>
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="SNIPE-XXXXXX"
                    className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white font-mono-ui uppercase tracking-wider outline-none transition-colors duration-75"
                    required
                  />
                </div>
              )}

              {error && (
                <div className="text-[13px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-4 py-2.5">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-50 text-black text-[14px] font-semibold rounded-lg flex items-center justify-center gap-2 transition-all duration-75 mt-2"
              >
                <span>{loading ? t.loading : mode === 'login' ? t.continueBtn : t.createAccount}</span>
                {!loading && <ArrowRight className="w-4 h-4" strokeWidth={2} />}
              </button>
            </form>
          </div>

          {isDesktopApp() && (
            <button
              type="button"
              onClick={() => setHostModalOpen(true)}
              className="mt-3 w-full h-10 rounded-xl bg-[#0A0A0A] border border-[#222222] hover:border-[#4A4A4A] text-[#CCCCCC] hover:text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-all duration-75"
            >
              <Server className="w-4 h-4" strokeWidth={2.2} />
              <span>{t.hostOnThisPc}</span>
            </button>
          )}

          {profiles.length > 0 && onSelectProfile && (
            <div className="mt-4 bg-[#0A0A0A] border border-[#222222] rounded-xl p-4 space-y-2.5">
              <div className="text-[11px] font-mono-ui uppercase tracking-wider text-[#777777]">
                {t.savedProfiles}
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {profiles.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-2 bg-black border border-[#1E1E1E] hover:border-[#3A3A3A] rounded-lg px-3 py-2 transition-colors duration-75"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProfile(p)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="text-[13px] font-medium text-white truncate">
                        {p.displayName}{' '}
                        <span className="text-[11px] font-mono-ui text-[#666666]">
                          @{p.username}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono-ui text-[#777777] truncate">
                        {p.label}
                      </div>
                    </button>
                    {onDeleteProfile && (
                      <button
                        type="button"
                        onClick={() => onDeleteProfile(p.id)}
                        className="h-7 w-7 rounded-md border border-[#262626] hover:border-[#3B1515] text-[#666666] hover:text-[#FF5F5F] flex items-center justify-center shrink-0 transition-colors duration-75"
                        aria-label={t.delete}
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {hostModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-[520px] max-h-[86vh] flex flex-col bg-[#0A0A0A] border border-[#262626] rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1E1E1E] shrink-0">
              <span className="text-[15px] font-semibold text-white">{t.hostOnThisPc}</span>
              <button
                type="button"
                onClick={() => setHostModalOpen(false)}
                className="text-[#777777] hover:text-white transition-colors duration-75"
                aria-label={t.close}
              >
                <X className="w-5 h-5" strokeWidth={2.2} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-6">
              <LocalHostPanel
                t={t}
                onConnectLocal={(url, inv) => {
                  setServerInput(url);
                  setShowServerConfig(true);
                  if (inv) {
                    setInviteCode(inv.toUpperCase());
                    setMode('register');
                    manualModeRef.current = true;
                  }
                  setHostModalOpen(false);
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
