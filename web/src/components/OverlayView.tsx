import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { SnipeLogo } from './SnipeLogo';
import { isTauri, overlayFinished, skipDesktopOverlay } from '../lib/platform';
import type { OverlayPayload, OverlayPlayEvent, OverlayPosition } from '../types';

const MEDIA_CACHE = 'snipe-media-v1';

async function resolveCachedMediaUrl(url: string): Promise<{ src: string; revoke: boolean }> {
  if (!('caches' in window) || !url.startsWith('http')) {
    return { src: url, revoke: false };
  }
  try {
    const cache = await caches.open(MEDIA_CACHE);
    let resp = await cache.match(url);
    if (!resp) {
      resp = await fetch(url);
      if (resp.ok && resp.status === 200) {
        await cache.put(url, resp.clone());
      } else {
        return { src: url, revoke: false };
      }
    }
    const blob = await resp.blob();
    return { src: URL.createObjectURL(blob), revoke: true };
  } catch {
    return { src: url, revoke: false };
  }
}

function cornerAlignment(position: OverlayPosition): string {
  if (position === 'random' || String(position).startsWith('random:')) {
    return 'items-center justify-center';
  }
  switch (position) {
    case 'top-left':
      return 'items-start justify-start';
    case 'top-center':
      return 'items-center justify-start';
    case 'bottom-left':
      return 'items-start justify-end';
    case 'bottom-center':
      return 'items-center justify-end';
    case 'bottom-right':
      return 'items-end justify-end';
    case 'center':
      return 'items-center justify-center';
    default:
      return 'items-end justify-start';
  }
}

export function OverlayView() {
  const [payload, setPayload] = useState<OverlayPayload | null>(null);
  const [position, setPosition] = useState<OverlayPosition>('top-right');
  const [clickToClose, setClickToClose] = useState(false);
  const [mediaSrc, setMediaSrc] = useState<string>('');
  const [queuedCount, setQueuedCount] = useState(0);
  const [progress, setProgress] = useState(0);

  const blobUrlRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playGenRef = useRef(0);
  const liveVolumeRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const revokeCurrentBlob = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  const finishCurrent = useCallback(() => {
    playGenRef.current += 1;
    clearTimers();
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.src = '';
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    revokeCurrentBlob();
    setProgress(0);
    setPayload(null);
    setMediaSrc('');
    overlayFinished().catch(() => {});
  }, [clearTimers, revokeCurrentBlob]);

  const handleDismissClick = useCallback(() => {
    if (!clickToClose) return;
    skipDesktopOverlay().catch(() => {});
  }, [clickToClose]);

  useEffect(() => {
    document.documentElement.classList.add('overlay-mode');
    document.body.classList.add('overlay-mode');

    let unlistenPlay: (() => void) | null = null;
    let unlistenQueue: (() => void) | null = null;
    let unlistenStop: (() => void) | null = null;
    let unlistenVolume: (() => void) | null = null;
    let unlistenAppearance: (() => void) | null = null;

    async function setupListeners() {
      if (!isTauri()) return;
      const { listen } = await import('@tauri-apps/api/event');

      unlistenPlay = await listen<OverlayPlayEvent>('snipe:play', async (event) => {
        const gen = ++playGenRef.current;
        clearTimers();
        revokeCurrentBlob();
        setProgress(0);
        liveVolumeRef.current = null;

        const { payload: incoming, position: pos, queueLen, clickToClose: ctc } = event.payload;
        setPosition(pos || 'top-right');
        setQueuedCount(queueLen);
        setClickToClose(Boolean(ctc));

        const resolved = await resolveCachedMediaUrl(incoming.mediaUrl);
        if (gen !== playGenRef.current) {
          if (resolved.revoke) URL.revokeObjectURL(resolved.src);
          return;
        }
        if (resolved.revoke) {
          blobUrlRef.current = resolved.src;
        }

        setMediaSrc(resolved.src);
        setPayload(incoming);

        if (incoming.mediaKind === 'image') {
          const startedAt = performance.now();
          const duration = incoming.imageDurationMs || 5000;
          const tick = (now: number) => {
            if (gen !== playGenRef.current) return;
            const p = Math.min(1, (now - startedAt) / duration);
            setProgress(p);
            if (p < 1) {
              rafRef.current = window.requestAnimationFrame(tick);
            }
          };
          rafRef.current = window.requestAnimationFrame(tick);
          timerRef.current = window.setTimeout(() => {
            if (gen === playGenRef.current) {
              finishCurrent();
            }
          }, duration);
        } else {
          // Safety timeout so a stalled video/audio stream can never freeze the queue
          timerRef.current = window.setTimeout(() => {
            if (gen === playGenRef.current) {
              finishCurrent();
            }
          }, 45000);
        }
      });

      unlistenQueue = await listen<number>('snipe:queue-updated', (event) => {
        setQueuedCount(event.payload);
      });

      unlistenStop = await listen('snipe:stop', () => {
        playGenRef.current += 1;
        clearTimers();
        if (videoRef.current) {
          videoRef.current.pause();
          videoRef.current.src = '';
        }
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.src = '';
        }
        revokeCurrentBlob();
        setQueuedCount(0);
        setPayload(null);
        setMediaSrc('');
        setProgress(0);
      });

      unlistenVolume = await listen<number>('snipe:volume-changed', (event) => {
        const v = Math.max(0, Math.min(1, Number(event.payload)));
        if (!Number.isFinite(v)) return;
        liveVolumeRef.current = v;
        if (videoRef.current) videoRef.current.volume = v;
        if (audioRef.current) audioRef.current.volume = v;
      });

      unlistenAppearance = await listen<{
        scale: number;
        opacity: number;
        position?: OverlayPosition;
      }>('snipe:appearance-changed', (event) => {
        const { scale, opacity, position: pos } = event.payload;
        if (pos) setPosition(pos);
        setPayload((prev) =>
          prev
            ? {
                ...prev,
                scale: Number.isFinite(scale) ? Math.max(0.5, Math.min(1.5, scale)) : prev.scale,
                opacity: Number.isFinite(opacity)
                  ? Math.max(0.4, Math.min(1, opacity))
                  : prev.opacity,
              }
            : prev
        );
      });
    }

    setupListeners();

    return () => {
      playGenRef.current += 1;
      clearTimers();
      revokeCurrentBlob();
      unlistenPlay?.();
      unlistenQueue?.();
      unlistenStop?.();
      unlistenVolume?.();
      unlistenAppearance?.();
      document.documentElement.classList.remove('overlay-mode');
      document.body.classList.remove('overlay-mode');
    };
  }, [clearTimers, finishCurrent, revokeCurrentBlob]);

  useEffect(() => {
    if (!payload || !mediaSrc) return;
    const vol = Math.max(0, Math.min(1, liveVolumeRef.current ?? payload.volume));
    if (payload.mediaKind === 'video' && videoRef.current) {
      videoRef.current.volume = vol;
      videoRef.current.play().catch(() => {});
    }
    if (payload.mediaKind === 'audio' && audioRef.current) {
      audioRef.current.volume = vol;
      audioRef.current.play().catch(() => {});
    }
  }, [payload, mediaSrc]);

  if (!payload || !mediaSrc) {
    return <div className="w-screen h-screen bg-transparent pointer-events-none" />;
  }

  const userScale = Math.max(0.5, Math.min(1.5, payload.scale ?? 1));
  const userOpacity = Math.max(0.4, Math.min(1, payload.opacity ?? 1));
  const maxW = Math.round(430 * userScale);
  const maxH = Math.round(348 * userScale);

  return (
    <div
      className={`w-screen h-screen bg-transparent p-3 flex flex-col select-none overflow-hidden pointer-events-none ${cornerAlignment(position)}`}
      style={{ opacity: userOpacity }}
    >
      {payload.mediaKind === 'audio' ? (
        <div
          onClick={handleDismissClick}
          style={{ maxWidth: `${Math.round(340 * userScale)}px` }}
          className={`animate-overlay-in relative w-full bg-black/80 backdrop-blur-md rounded-2xl overflow-hidden shadow-[0_14px_40px_rgba(0,0,0,0.7)] ${
            clickToClose ? 'pointer-events-auto cursor-pointer' : ''
          }`}
        >
          <div className="flex items-center gap-3 px-4 py-3.5">
            <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center shrink-0">
              <Volume2 className="w-5 h-5 text-white" strokeWidth={2.2} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-mono-ui uppercase tracking-wider text-white/65 truncate">
                {payload.senderName}
              </div>
              <div className="text-[14px] font-medium text-white truncate">{payload.title}</div>
              {payload.caption && (
                <div className="text-[12px] text-white/80 truncate mt-0.5">{payload.caption}</div>
              )}
            </div>
            {queuedCount > 0 && (
              <span className="text-[11px] font-mono-ui font-semibold px-2 py-0.5 rounded-full bg-white text-black shrink-0">
                +{queuedCount}
              </span>
            )}
          </div>
          <audio
            ref={audioRef}
            src={mediaSrc}
            autoPlay
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              if (el.duration > 0) {
                setProgress(Math.min(1, el.currentTime / el.duration));
              }
            }}
            onEnded={finishCurrent}
            onError={finishCurrent}
          />
          <div className="h-[2px] w-full bg-white/15">
            <div
              className="h-full bg-white transition-[width] duration-75 ease-linear"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        </div>
      ) : (
        <div
          onClick={handleDismissClick}
          style={{ maxHeight: `${maxH}px` }}
          className={`animate-overlay-in relative inline-flex max-w-full rounded-xl overflow-hidden shadow-[0_14px_44px_rgba(0,0,0,0.75)] ${
            clickToClose ? 'pointer-events-auto cursor-pointer' : ''
          }`}
        >
          {payload.mediaKind === 'image' ? (
            <img
              src={mediaSrc}
              alt={payload.title}
              style={{ maxWidth: `${maxW}px`, maxHeight: `${maxH}px` }}
              className="block w-auto h-auto object-contain"
              onError={finishCurrent}
            />
          ) : (
            <video
              ref={videoRef}
              src={mediaSrc}
              autoPlay
              playsInline
              style={{ maxWidth: `${maxW}px`, maxHeight: `${maxH}px` }}
              className="block w-auto h-auto object-contain"
              onTimeUpdate={(e) => {
                const el = e.currentTarget;
                if (el.duration > 0) {
                  setProgress(Math.min(1, el.currentTime / el.duration));
                }
              }}
              onEnded={finishCurrent}
              onError={finishCurrent}
            />
          )}

          {/* Subtle floating sender + queue pills */}
          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
            <div className="inline-flex items-center gap-1.5 bg-black/55 backdrop-blur-md text-white/95 px-2.5 py-1 rounded-full text-[11px] font-medium max-w-[80%]">
              <SnipeLogo size={11} framed={false} className="text-white shrink-0" />
              <span className="truncate">{payload.senderName}</span>
            </div>
            {queuedCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-mono-ui font-semibold shadow">
                +{queuedCount}
              </span>
            )}
          </div>

          {/* Optional floating caption pill */}
          {payload.caption && (
            <div className="absolute bottom-3 left-2.5 right-2.5 flex justify-start pointer-events-none">
              <span className="bg-black/60 backdrop-blur-md text-white px-3 py-1 rounded-full text-[12px] max-w-full truncate">
                {payload.caption}
              </span>
            </div>
          )}

          {/* Whisper-thin bottom progress line */}
          <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-white/20 pointer-events-none">
            <div
              className="h-full bg-white transition-[width] duration-75 ease-linear"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
