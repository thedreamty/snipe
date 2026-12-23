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

  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setDuration(0);
    setStart(0);
    setEnd(0);
    setCurrent(0);
    setPlaying(false);
    onChange(null);
  }, [src]);

  useEffect(() => {
    if (duration <= 0) return;
    const isTrimmed = start > 0.05 || end < duration - 0.05;
    onChange(isTrimmed ? { start, end, duration } : null);
  }, [start, end, duration]);

  function clientXToTime(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  }

  function handlePointerDown(kind: 'start' | 'end', e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    draggingRef.current = kind;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const kind = draggingRef.current;
    if (!kind || duration <= 0) return;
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

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    draggingRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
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
          className="max-h-52 w-full object-contain bg-black"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDuration(d);
              setStart(0);
              setEnd(d);
            }
          }}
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

          <div
            ref={trackRef}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onClick={(e) => {
              const tPos = clientXToTime(e.clientX);
              const clamped = Math.max(start, Math.min(end, tPos));
              if (videoRef.current) videoRef.current.currentTime = clamped;
              setCurrent(clamped);
            }}
            className="relative h-9 bg-[#111111] rounded-md border border-[#262626] select-none cursor-pointer touch-none overflow-hidden"
          >
            {/* Dimmed outer regions */}
            <div
              className="absolute inset-y-0 left-0 bg-black/75 pointer-events-none"
              style={{ width: `${startPct}%` }}
            />
            <div
              className="absolute inset-y-0 right-0 bg-black/75 pointer-events-none"
              style={{ width: `${100 - endPct}%` }}
            />

            {/* Active clip highlight */}
            <div
              className="absolute inset-y-0 border-y-2 border-white bg-white/15 pointer-events-none"
              style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
            />

            {/* Playhead */}
            <div
              className="absolute inset-y-0 w-[2px] bg-white pointer-events-none"
              style={{ left: `${playheadPct}%` }}
            />

            {/* Left trim handle */}
            <div
              onPointerDown={(e) => handlePointerDown('start', e)}
              className="absolute inset-y-0 w-3.5 bg-white rounded-l flex items-center justify-center cursor-ew-resize -translate-x-1/2 z-10"
              style={{ left: `${startPct}%` }}
            >
              <span className="w-[2px] h-4 bg-black rounded-full" />
            </div>

            {/* Right trim handle */}
            <div
              onPointerDown={(e) => handlePointerDown('end', e)}
              className="absolute inset-y-0 w-3.5 bg-white rounded-r flex items-center justify-center cursor-ew-resize -translate-x-1/2 z-10"
              style={{ left: `${endPct}%` }}
            >
              <span className="w-[2px] h-4 bg-black rounded-full" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
