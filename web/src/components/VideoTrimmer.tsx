import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Scissors } from 'lucide-react';
import type { I18nDict } from '../lib/i18n';

export interface TrimRange {
  start: number;
  end: number;
  duration: number;
}

interface Props {
  t: I18nDict;
  src: string;
  onChange: (range: TrimRange | null) => void;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function VideoTrimmer({ t, src, onChange }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<'start' | 'end' | null>(null);
  const justDraggedRef = useRef(false);
  const durationInitRef = useRef(false);
  const userAdjustedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    durationInitRef.current = false;
    userAdjustedRef.current = false;
    draggingRef.current = null;
    justDraggedRef.current = false;
    setDuration(0);
    setStart(0);
    setEnd(0);
    setCurrent(0);
    setPlaying(false);
    onChangeRef.current(null);
  }, [src]);

  useEffect(() => {
    if (duration <= 0) return;
    const isTrimmed = start > 0.05 || end < duration - 0.05;
    onChangeRef.current(isTrimmed ? { start, end, duration } : null);
  }, [start, end, duration]);

  function applyDuration(raw: number) {
    if (!Number.isFinite(raw) || raw <= 0) return;
    if (!durationInitRef.current) {
      durationInitRef.current = true;
      setDuration(raw);
      setStart(0);
      setEnd(raw);
      return;
    }
    setDuration((prev) => {
      if (Math.abs(prev - raw) < 0.01) return prev;
      if (!userAdjustedRef.current) {
        setStart(0);
        setEnd(raw);
      } else {
        setEnd((prevEnd) => Math.min(prevEnd, raw));
        setStart((prevStart) => Math.min(prevStart, Math.max(0, raw - 0.3)));
      }
      return raw;
    });
  }

  function clientXToTime(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  }

  function handlePointerDown(kind: 'start' | 'end', e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    draggingRef.current = kind;
    justDraggedRef.current = true;
    userAdjustedRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }
  }

  function handlePointerMove(kind: 'start' | 'end', e: React.PointerEvent<HTMLDivElement>) {
    if (draggingRef.current !== kind || duration <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    const time = clientXToTime(e.clientX);
    const minClip = Math.min(0.4, duration);

    if (kind === 'start') {
      const clamped = Math.max(0, Math.min(time, end - minClip));
      setStart(clamped);
      setCurrent(clamped);
      if (videoRef.current) videoRef.current.currentTime = clamped;
    } else {
      const clamped = Math.min(duration, Math.max(time, start + minClip));
      setEnd(clamped);
      setCurrent(clamped);
      if (videoRef.current) videoRef.current.currentTime = clamped;
    }
  }

  function handlePointerEnd(kind: 'start' | 'end', e: React.PointerEvent<HTMLDivElement>) {
    if (draggingRef.current !== kind) return;
    e.stopPropagation();
    draggingRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    window.setTimeout(() => {
      justDraggedRef.current = false;
    }, 0);
  }

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < start || v.currentTime >= end - 0.05) {
        v.currentTime = start;
      }
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }

  function resetTrim() {
    userAdjustedRef.current = false;
    setStart(0);
    setEnd(duration);
    if (videoRef.current) videoRef.current.currentTime = 0;
  }

  const startPct = duration > 0 ? (start / duration) * 100 : 0;
  const endPct = duration > 0 ? (end / duration) * 100 : 100;
  const playheadPct = duration > 0 ? Math.max(0, Math.min(100, (current / duration) * 100)) : 0;
  const clipLen = Math.max(0, end - start);

  return (
    <div className="space-y-3 text-left">
      <div className="relative bg-black rounded-lg overflow-hidden border border-[#222222]">
        <video
          ref={videoRef}
          src={src}
          playsInline
          preload="metadata"
          className="max-h-52 w-full object-contain bg-black"
          onLoadedMetadata={(e) => applyDuration(e.currentTarget.duration)}
          onDurationChange={(e) => applyDuration(e.currentTarget.duration)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setCurrent(v.currentTime);
            if (!v.paused && end > 0 && v.currentTime >= end) {
              v.currentTime = start;
            }
          }}
        />
        <button
          type="button"
          onClick={togglePlay}
          className="absolute bottom-2.5 left-2.5 h-8 w-8 rounded-full bg-black/75 border border-white/25 hover:border-white text-white flex items-center justify-center transition-colors duration-75"
          aria-label="Play or pause"
        >
          {playing ? (
            <Pause className="w-3.5 h-3.5" strokeWidth={2.2} />
          ) : (
            <Play className="w-3.5 h-3.5 ml-0.5" strokeWidth={2.2} />
          )}
        </button>
      </div>

      {duration > 0 && (
        <div className="bg-[#050505] border border-[#222222] rounded-lg p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono-ui">
            <span className="inline-flex items-center gap-1.5 text-[#999999]">
              <Scissors className="w-3.5 h-3.5 text-white" strokeWidth={2.2} />
              <span>{t.trimLabel}</span>
            </span>
            <div className="flex items-center gap-2 text-white">
              <span>
                {fmtTime(start)} — {fmtTime(end)} · {clipLen.toFixed(1)}s
              </span>
              {(start > 0.05 || end < duration - 0.05) && (
                <button
                  type="button"
                  onClick={resetTrim}
                  className="text-[#888888] hover:text-white inline-flex items-center gap-1"
                  title={t.trimReset}
                >
                  <RotateCcw className="w-3 h-3" strokeWidth={2.2} />
                </button>
              )}
            </div>
          </div>

          <div className="px-2">
            <div
              ref={trackRef}
              onClick={(e) => {
                if (draggingRef.current || justDraggedRef.current) return;
                const tPos = clientXToTime(e.clientX);
                const clamped = Math.max(start, Math.min(end, tPos));
                if (videoRef.current) videoRef.current.currentTime = clamped;
                setCurrent(clamped);
              }}
              className="relative h-9 select-none cursor-pointer touch-none"
            >
              {/* Inner rail with overflow-hidden so handles outside 0%/100% stay visible */}
              <div className="absolute inset-0 bg-[#111111] rounded-md border border-[#262626] overflow-hidden pointer-events-none">
                {/* Dimmed outer regions */}
                <div
                  className="absolute inset-y-0 left-0 bg-black/75"
                  style={{ width: `${startPct}%` }}
                />
                <div
                  className="absolute inset-y-0 right-0 bg-black/75"
                  style={{ width: `${100 - endPct}%` }}
                />

                {/* Active clip highlight */}
                <div
                  className="absolute inset-y-0 border-y-2 border-white bg-white/15"
                  style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
                />

                {/* Playhead */}
                <div
                  className="absolute inset-y-0 w-[2px] bg-white"
                  style={{ left: `${playheadPct}%` }}
                />
              </div>

              {/* Left trim handle (wide touch target, crisp inner thumb) */}
              <div
                onPointerDown={(e) => handlePointerDown('start', e)}
                onPointerMove={(e) => handlePointerMove('start', e)}
                onPointerUp={(e) => handlePointerEnd('start', e)}
                onPointerCancel={(e) => handlePointerEnd('start', e)}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-y-0 w-7 -translate-x-1/2 flex items-center justify-center cursor-ew-resize z-10 touch-none"
                style={{ left: `${startPct}%` }}
                role="slider"
                aria-label="Trim start"
                aria-valuemin={0}
                aria-valuemax={duration}
                aria-valuenow={start}
              >
                <span className="w-3.5 h-full bg-white rounded-l flex items-center justify-center shadow-sm">
                  <span className="w-[2px] h-4 bg-black rounded-full" />
                </span>
              </div>

              {/* Right trim handle (wide touch target, crisp inner thumb) */}
              <div
                onPointerDown={(e) => handlePointerDown('end', e)}
                onPointerMove={(e) => handlePointerMove('end', e)}
                onPointerUp={(e) => handlePointerEnd('end', e)}
                onPointerCancel={(e) => handlePointerEnd('end', e)}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-y-0 w-7 -translate-x-1/2 flex items-center justify-center cursor-ew-resize z-10 touch-none"
                style={{ left: `${endPct}%` }}
                role="slider"
                aria-label="Trim end"
                aria-valuemin={0}
                aria-valuemax={duration}
                aria-valuenow={end}
              >
                <span className="w-3.5 h-full bg-white rounded-r flex items-center justify-center shadow-sm">
                  <span className="w-[2px] h-4 bg-black rounded-full" />
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
