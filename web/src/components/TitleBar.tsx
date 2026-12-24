import { useEffect, useState } from 'react';
import { Copy, Download, Minus, Square, X } from 'lucide-react';
import { SnipeLogo } from './SnipeLogo';
import { isTauri, openGithubRepo } from '../lib/platform';

interface Props {
  wsConnected?: boolean;
  showStatus?: boolean;
  updateVersion?: string | null;
  updateLabel?: string;
  updateTitle?: string;
  onOpenUpdate?: () => void;
}

export function GithubIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

export function TitleBar({
  wsConnected = false,
  showStatus = false,
  updateVersion = null,
  updateLabel = 'Update v',
  updateTitle = 'New version available — click to update',
  onOpenUpdate,
}: Props) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      const max = await win.isMaximized().catch(() => false);
      if (active) setMaximized(max);
      const unlisten = await win.onResized(async () => {
        const isMax = await win.isMaximized().catch(() => false);
        if (active) setMaximized(isMax);
      });
      return () => {
        unlisten();
      };
    });
    return () => {
      active = false;
    };
  }, []);

  if (!isTauri()) return null;

  async function handleMinimize() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().minimize();
  }

  async function handleToggleMax() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().toggleMaximize();
  }

  async function handleClose() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  }

  return (
    <div
      data-tauri-drag-region
      className="h-11 bg-black border-b border-[#1A1A1A] flex items-center justify-between select-none shrink-0 sticky top-0 z-50"
    >
      <div
        data-tauri-drag-region
        className="flex items-center gap-3 pl-4 h-full flex-1 min-w-0"
      >
        <div data-tauri-drag-region className="flex items-center gap-2.5 pointer-events-none">
          <SnipeLogo size={18} className="text-white" />
          <span className="text-[13px] font-semibold tracking-[0.16em] text-white leading-none">
            SNIPE
          </span>
        </div>
        {showStatus && (
          <div className="pointer-events-none inline-flex items-center gap-1.5 text-[10px] font-mono-ui uppercase tracking-wider text-[#888888] border border-[#222222] rounded-full px-2 py-0.5 leading-none">
            <span
              className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-white' : 'bg-[#444444]'}`}
            />
            <span>{wsConnected ? 'LIVE' : 'SYNC'}</span>
          </div>
        )}
      </div>

      <div className="flex items-center h-full">
        {updateVersion && onOpenUpdate && (
          <button
            type="button"
            onClick={onOpenUpdate}
            title={updateTitle}
            className="h-7 px-2.5 mr-2 rounded-full bg-white text-black hover:bg-[#E5E5E5] active:scale-[0.98] text-[11px] font-mono-ui font-semibold inline-flex items-center gap-1.5 transition-all duration-75 shrink-0"
          >
            <Download className="w-3 h-3" strokeWidth={2.5} />
            <span>
              {updateLabel}
              {updateVersion}
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={() => openGithubRepo().catch(() => {})}
          className="h-full w-11 flex items-center justify-center text-[#888888] hover:text-white hover:bg-[#141414] transition-colors duration-75"
          aria-label="GitHub"
          title="GitHub — thedreamty/snipe"
        >
          <GithubIcon className="w-[17px] h-[17px]" />
        </button>
        <button
          type="button"
          onClick={handleMinimize}
          className="h-full w-12 flex items-center justify-center text-[#888888] hover:text-white hover:bg-[#141414] transition-colors duration-75"
          aria-label="Minimize"
        >
          <Minus className="w-3.5 h-3.5" strokeWidth={2.2} />
        </button>
        <button
          type="button"
          onClick={handleToggleMax}
          className="h-full w-12 flex items-center justify-center text-[#888888] hover:text-white hover:bg-[#141414] transition-colors duration-75"
          aria-label={maximized ? 'Restore' : 'Maximize'}
        >
          {maximized ? (
            <Copy className="w-3 h-3" strokeWidth={2.2} />
          ) : (
            <Square className="w-3 h-3" strokeWidth={2.2} />
          )}
        </button>
        <button
          type="button"
          onClick={handleClose}
          className="h-full w-12 flex items-center justify-center text-[#888888] hover:text-white hover:bg-[#2A1010] transition-colors duration-75"
          aria-label="Close"
        >
          <X className="w-4 h-4" strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}
