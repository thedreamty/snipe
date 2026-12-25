import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Maximize,
  Minimize,
  Pause,
  Pencil,
  Play,
  Repeat,
  Star,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatBytes, resolveMediaUrl } from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { Meme, User } from '../types';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function sliderStyle(value: number, min: number, max: number): CSSProperties {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return { '--pct': `${pct}%` } as CSSProperties;
}

interface Props {
  t: I18nDict;
  meme: Meme;
  user: User;
  volume: number;
  targetLabel: string;
  targetIsDnd: boolean;
  isSent: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSnipe: () => void;
  onFav: () => void;
  onAssignCollection: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onTagClick?: (tag: string) => void;
  onClose: () => void;
}

export function MemePreviewModal({
  t,
  meme,
  user,
  volume,
  targetLabel,
  targetIsDnd,
  isSent,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onSnipe,
  onFav,
  onAssignCollection,
  onEdit,
  onDelete,
  onTagClick,
  onClose,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoBoxRef = useRef<HTMLDivElement | null>(null);
  const [favAnim, setFavAnim] = useState(false);
  const [snipeAnim, setSnipeAnim] = useState(false);

  const clampedInitVol = Math.max(0, Math.min(1, volume));
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loop, setLoop] = useState(false);
  const [playerVol, setPlayerVol] = useState(clampedInitVol);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const canManage = meme.uploaded_by === user.id || user.is_admin;
  const mediaUrl = resolveMediaUrl(meme.media_url);

  const getActiveMedia = useCallback((): HTMLMediaElement | null => {
    if (meme.media_kind === 'video') return videoRef.current;
    if (meme.media_kind === 'audio') return audioRef.current;
    return null;
  }, [meme.media_kind]);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setPlaying(false);
  }, [meme.id]);

  useEffect(() => {
    const el = getActiveMedia();
    if (!el) return;
    el.volume = Math.max(0, Math.min(1, playerVol));
    el.muted = muted;
  }, [meme.id, playerVol, muted, getActiveMedia]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const el = getActiveMedia();
    if (!el) return;
    if (el.paused || el.ended) {
      if (el.ended) el.currentTime = 0;
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [getActiveMedia]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (!next && playerVol === 0) {
        setPlayerVol(0.5);
      }
      return next;
    });
  }, [playerVol]);

  const toggleFullscreen = useCallback(() => {
    const box = videoBoxRef.current;
    if (!box) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      box.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const handleSeek = useCallback(
    (nextTime: number) => {
      const el = getActiveMedia();
      if (!el || !Number.isFinite(nextTime)) return;
      el.currentTime = Math.max(0, Math.min(duration || nextTime, nextTime));
      setCurrentTime(el.currentTime);
    },
    [getActiveMedia, duration]
  );

  const handleVolumeChange = useCallback((pct: number) => {
    const v = Math.max(0, Math.min(1, pct / 100));
    setPlayerVol(v);
    if (v > 0) setMuted(false);
    else setMuted(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditable) return;

      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault();
        onNext();
      } else if (meme.media_kind !== 'image') {
        if (e.key === ' ' || e.code === 'Space') {
          e.preventDefault();
          togglePlay();
        } else if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          toggleMute();
        } else if (e.key.toLowerCase() === 'f' && meme.media_kind === 'video') {
          e.preventDefault();
          toggleFullscreen();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasPrev, hasNext, onPrev, onNext, onClose, meme.media_kind, togglePlay, toggleMute, toggleFullscreen]);

  function handleFavClick() {
    if (!meme.is_favorite) {
      setFavAnim(true);
      window.setTimeout(() => setFavAnim(false), 430);
    }
    onFav();
  }

  function handleSnipeClick() {
    setSnipeAnim(true);
    window.setTimeout(() => setSnipeAnim(false), 380);
    onSnipe();
  }

  const VolumeIcon = muted || playerVol === 0 ? VolumeX : playerVol < 0.5 ? Volume1 : Volume2;

  return (
    <div className="fixed inset-0 z-50 bg-black/90 sm:bg-black/85 flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-full sm:h-auto sm:max-w-3xl bg-[#0A0A0A] sm:border border-[#262626] rounded-none sm:rounded-xl overflow-hidden flex flex-col sm:max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 sm:py-3.5 border-b border-[#1E1E1E] shrink-0 modal-safe-top">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-black border border-[#2A2A2A] text-[11px] font-mono-ui uppercase text-[#DDDDDD] shrink-0">
              {meme.ext}
            </span>
            <h2 className="text-[15px] font-semibold text-white truncate">{meme.title}</h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(hasPrev || hasNext) && (
              <>
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={!hasPrev}
                  aria-label={t.prevMeme}
                  title={t.prevMeme}
                  className="h-8 w-8 rounded-lg border border-[#262626] hover:border-[#4A4A4A] disabled:opacity-30 disabled:cursor-not-allowed text-[#CCCCCC] hover:text-white flex items-center justify-center transition-colors duration-75"
                >
                  <ChevronLeft className="w-4 h-4" strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!hasNext}
                  aria-label={t.nextMeme}
                  title={t.nextMeme}
                  className="h-8 w-8 rounded-lg border border-[#262626] hover:border-[#4A4A4A] disabled:opacity-30 disabled:cursor-not-allowed text-[#CCCCCC] hover:text-white flex items-center justify-center transition-colors duration-75"
                >
                  <ChevronRight className="w-4 h-4" strokeWidth={2.2} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              title={t.close}
              className="h-8 w-8 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#888888] hover:text-white flex items-center justify-center transition-colors duration-75"
            >
              <X className="w-4 h-4" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* Media stage */}
        <div className="relative bg-black flex-1 sm:flex-none flex items-center justify-center min-h-[260px] overflow-hidden">
          {meme.media_kind === 'image' && (
            <div className="p-3 flex items-center justify-center w-full max-h-[65vh]">
              <img
                key={meme.id}
                src={mediaUrl}
                alt={meme.title}
                className="max-w-full max-h-[62vh] w-auto h-auto object-contain rounded-lg"
              />
            </div>
          )}

          {meme.media_kind === 'video' && (
            <div ref={videoBoxRef} className="w-full h-full flex flex-col bg-black">
              <div
                onClick={togglePlay}
                onDoubleClick={toggleFullscreen}
                className="relative flex-1 min-h-0 flex items-center justify-center cursor-pointer select-none p-3"
              >
                <video
                  key={meme.id}
                  ref={videoRef}
                  src={mediaUrl}
                  autoPlay
                  playsInline
                  loop={loop}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d)) setDuration(d);
                  }}
                  onDurationChange={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d)) setDuration(d);
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  className={
                    isFullscreen
                      ? 'max-w-full max-h-full w-auto h-auto object-contain'
                      : 'max-w-full max-h-[54vh] w-auto h-auto object-contain rounded-lg'
                  }
                />

                {!playing && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="w-14 h-14 rounded-full bg-black/75 border border-white/25 backdrop-blur-md text-white flex items-center justify-center shadow-2xl">
                      <Play className="w-6 h-6 ml-0.5" strokeWidth={2.2} fill="currentColor" />
                    </div>
                  </div>
                )}
              </div>

              {/* Custom monochrome video control bar */}
              <div className="px-4 py-2.5 bg-[#070707] border-t border-[#1C1C1C] flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? 'Pause' : 'Play'}
                  className="h-8 w-8 rounded-lg bg-white hover:bg-[#E5E5E5] active:scale-[0.95] text-black flex items-center justify-center shrink-0 transition-all duration-75"
                >
                  {playing ? (
                    <Pause className="w-4 h-4" strokeWidth={2.2} fill="currentColor" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" strokeWidth={2.2} fill="currentColor" />
                  )}
                </button>

                <span className="text-[11px] font-mono-ui tabular-nums text-[#AAAAAA] w-9 text-right shrink-0">
                  {formatTime(currentTime)}
                </span>

                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.05}
                  value={Math.min(currentTime, duration || 0)}
                  style={sliderStyle(currentTime, 0, duration || 1)}
                  onChange={(e) => handleSeek(parseFloat(e.target.value))}
                  className="snipe-slider flex-1 min-w-0"
                  aria-label="Seek"
                />

                <span className="text-[11px] font-mono-ui tabular-nums text-[#666666] w-9 shrink-0">
                  {formatTime(duration)}
                </span>

                <button
                  type="button"
                  onClick={() => setLoop((v) => !v)}
                  aria-label="Loop"
                  title="Loop"
                  className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 transition-all duration-75 ${
                    loop
                      ? 'bg-white text-black border-white'
                      : 'border-[#262626] text-[#888888] hover:text-white hover:border-[#4A4A4A]'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" strokeWidth={2.2} />
                </button>

                <div className="hidden sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="h-8 w-8 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#CCCCCC] hover:text-white flex items-center justify-center transition-colors duration-75"
                  >
                    <VolumeIcon className="w-4 h-4" strokeWidth={2.2} />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={muted ? 0 : Math.round(playerVol * 100)}
                    style={sliderStyle(muted ? 0 : playerVol * 100, 0, 100)}
                    onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                    className="snipe-slider w-20"
                    aria-label="Volume"
                  />
                </div>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  className="h-8 w-8 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#CCCCCC] hover:text-white flex items-center justify-center shrink-0 transition-colors duration-75"
                >
                  {isFullscreen ? (
                    <Minimize className="w-4 h-4" strokeWidth={2.2} />
                  ) : (
                    <Maximize className="w-4 h-4" strokeWidth={2.2} />
                  )}
                </button>
              </div>
            </div>
          )}

          {meme.media_kind === 'audio' && (
            <div className="w-full flex items-center justify-center p-3.5 sm:p-6">
              <audio
                key={meme.id}
                ref={audioRef}
                src={mediaUrl}
                autoPlay
                loop={loop}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d)) setDuration(d);
                }}
                onDurationChange={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d)) setDuration(d);
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              />

              <div className="w-full max-w-lg my-4 p-4 sm:p-6 bg-[#070707] border border-[#1E1E1E] rounded-xl space-y-5">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-14 h-14 rounded-xl border border-[#2A2A2A] bg-[#0F0F0F] flex items-center justify-center shrink-0">
                    {playing ? (
                      <div className="flex items-end gap-1 h-5">
                        {[0, 140, 280, 90].map((delay, i) => (
                          <span
                            key={i}
                            className="w-1 h-5 rounded-full bg-white animate-eq-bar"
                            style={{ animationDelay: `${delay}ms` }}
                          />
                        ))}
                      </div>
                    ) : (
                      <Volume2 className="w-6 h-6 text-white" strokeWidth={2.2} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[16px] font-semibold text-white truncate">{meme.title}</div>
                    <div className="text-[12px] font-mono-ui text-[#777777] mt-1">
                      {meme.uploader_name} · {formatBytes(meme.size_bytes)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <input
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={0.05}
                    value={Math.min(currentTime, duration || 0)}
                    style={sliderStyle(currentTime, 0, duration || 1)}
                    onChange={(e) => handleSeek(parseFloat(e.target.value))}
                    className="snipe-slider w-full"
                    aria-label="Seek"
                  />
                  <div className="flex items-center justify-between text-[11px] font-mono-ui tabular-nums text-[#777777]">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(duration)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={playing ? 'Pause' : 'Play'}
                      className="h-10 px-5 rounded-lg bg-white hover:bg-[#E5E5E5] active:scale-[0.95] text-black text-[13px] font-semibold inline-flex items-center gap-2 transition-all duration-75"
                    >
                      {playing ? (
                        <Pause className="w-4 h-4" strokeWidth={2.2} fill="currentColor" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5" strokeWidth={2.2} fill="currentColor" />
                      )}
                      <span>{playing ? 'Pause' : 'Play'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setLoop((v) => !v)}
                      aria-label="Loop"
                      title="Loop"
                      className={`h-10 w-10 rounded-lg border flex items-center justify-center transition-all duration-75 ${
                        loop
                          ? 'bg-white text-black border-white'
                          : 'border-[#262626] text-[#888888] hover:text-white hover:border-[#4A4A4A]'
                      }`}
                    >
                      <Repeat className="w-4 h-4" strokeWidth={2.2} />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={muted ? 'Unmute' : 'Mute'}
                      className="h-9 w-9 rounded-lg border border-[#262626] hover:border-[#4A4A4A] text-[#CCCCCC] hover:text-white flex items-center justify-center transition-colors duration-75"
                    >
                      <VolumeIcon className="w-4 h-4" strokeWidth={2.2} />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={muted ? 0 : Math.round(playerVol * 100)}
                      style={sliderStyle(muted ? 0 : playerVol * 100, 0, 100)}
                      onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                      className="snipe-slider w-16 sm:w-24"
                      aria-label="Volume"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer metadata & actions */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-t border-[#1E1E1E] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 modal-safe-bottom">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="text-[13px] font-mono-ui text-[#AAAAAA] truncate">
              {meme.uploader_name} · {formatBytes(meme.size_bytes)}
            </div>
            {meme.tags && (
              <div className="flex flex-wrap items-center gap-1.5">
                {meme.tags
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 8)
                  .map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onTagClick?.(tag)}
                      className="px-2 py-0.5 rounded bg-black border border-[#262626] hover:border-[#666666] text-[11px] font-mono-ui text-[#AAAAAA] hover:text-white transition-colors duration-75"
                    >
                      #{tag}
                    </button>
                  ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={handleSnipeClick}
              disabled={targetIsDnd}
              className={`relative overflow-hidden flex-1 sm:flex-none h-10 px-4 text-[12px] font-semibold font-mono-ui tracking-wide rounded-lg inline-flex items-center justify-center gap-1.5 min-w-0 transition-all duration-75 ${
                targetIsDnd
                  ? 'bg-[#141414] border border-[#262626] text-[#666666] cursor-not-allowed'
                  : 'bg-white hover:bg-[#E5E5E5] active:scale-[0.95] text-black'
              } ${snipeAnim ? 'animate-snipe-press' : ''}`}
            >
              {snipeAnim && (
                <span className="absolute inset-0 rounded-lg bg-black/15 pointer-events-none animate-snipe-ripple" />
              )}
              {isSent ? (
                <>
                  <Check className="w-4 h-4 shrink-0 animate-fav-pop" strokeWidth={2.25} />
                  <span>{t.sent}</span>
                </>
              ) : targetIsDnd ? (
                <span className="truncate">{targetLabel} ({t.dndShort})</span>
              ) : (
                <span className="truncate">
                  {t.snipeTo} {targetLabel}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onAssignCollection}
              className="h-10 w-10 rounded-lg border border-[#262626] text-[#888888] hover:text-white hover:border-[#4A4A4A] flex items-center justify-center transition-all duration-75"
              aria-label={t.addToCollection}
              title={t.addToCollection}
            >
              <FolderPlus className="w-4 h-4" strokeWidth={2.2} />
            </button>

            <button
              type="button"
              onClick={handleFavClick}
              className={`relative overflow-hidden h-10 w-10 rounded-lg border flex items-center justify-center transition-all duration-150 ${
                meme.is_favorite
                  ? 'border-white text-white bg-[#141414]'
                  : 'border-[#262626] text-[#888888] hover:text-white hover:border-[#4A4A4A]'
              }`}
              aria-label={t.tabFavorites}
              title={t.tabFavorites}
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

            {canManage && (
              <>
                <button
                  type="button"
                  onClick={onEdit}
                  className="h-10 w-10 rounded-lg border border-[#262626] text-[#888888] hover:text-white hover:border-[#4A4A4A] flex items-center justify-center transition-all duration-75"
                  aria-label={t.editMeme}
                  title={t.editMeme}
                >
                  <Pencil className="w-4 h-4" strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="h-10 w-10 rounded-lg border border-[#262626] text-[#888888] hover:text-[#FF5F5F] hover:border-[#3B1515] flex items-center justify-center transition-all duration-75"
                  aria-label={t.delete}
                  title={t.delete}
                >
                  <Trash2 className="w-4 h-4" strokeWidth={2.2} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
