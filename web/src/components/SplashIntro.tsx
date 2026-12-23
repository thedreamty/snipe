import { useEffect, useState } from 'react';
import { SnipeLogo } from './SnipeLogo';

interface Props {
  onDone: () => void;
}

export function SplashIntro({ onDone }: Props) {
  const [phase, setPhase] = useState<'logo' | 'reveal' | 'exit'>('logo');

  useEffect(() => {
    const t1 = window.setTimeout(() => setPhase('reveal'), 320);
    const t2 = window.setTimeout(() => setPhase('exit'), 1180);
    const t3 = window.setTimeout(() => onDone(), 1500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [onDone]);

  const expanded = phase === 'reveal' || phase === 'exit';

  return (
    <div
      className={`fixed inset-0 z-[100] bg-black flex items-center justify-center select-none transition-opacity duration-300 ease-out ${
        phase === 'exit' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex items-center justify-center">
        <div
          className={`transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            expanded ? 'scale-100' : 'scale-110'
          }`}
        >
          <SnipeLogo size={52} className="text-white animate-splash-logo" />
        </div>
        <div
          className={`overflow-hidden transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            expanded ? 'max-w-[220px] opacity-100 ml-4' : 'max-w-0 opacity-0 ml-0'
          }`}
        >
          <span
            className={`block text-[40px] font-bold tracking-[0.22em] text-white leading-none whitespace-nowrap transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              expanded ? 'translate-x-0' : '-translate-x-5'
            }`}
          >
            SNIPE
          </span>
        </div>
      </div>
    </div>
  );
}
