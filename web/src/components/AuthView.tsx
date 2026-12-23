import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Server } from 'lucide-react';
import { SnipeLogo } from './SnipeLogo';
import { TitleBar } from './TitleBar';
import { apiFetch, getServerUrl, isTauri, setServerUrl, setToken } from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { User } from '../types';

interface Props {
  t: I18nDict;
  onAuthenticated: (user: User, token: string) => void;
}

export function AuthView({ t, onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [serverInput, setServerInput] = useState(getServerUrl());
  const [showServerConfig, setShowServerConfig] = useState(isTauri() || !getServerUrl());
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite');
    if (inv && inv.trim()) {
      setMode('register');
      setInviteCode(inv.trim().toUpperCase());
    }
  }, []);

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
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-black text-[#EDEDED] flex flex-col">
      <TitleBar />
      <div className="flex-1 flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-[420px]">
          <div className="flex items-center justify-between mb-7">
            <div className="flex items-center gap-3">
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

          <div className="bg-[#0A0A0A] border border-[#262626] rounded-xl p-7">
            <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-black border border-[#1E1E1E] rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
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
                  setMode('register');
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
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
                  required
                />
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
        </div>
      </div>
    </div>
  );
}
