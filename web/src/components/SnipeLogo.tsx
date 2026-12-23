interface Props {
  size?: number;
  framed?: boolean;
  className?: string;
}

export function SnipeLogo({ size = 20, framed = true, className = '' }: Props) {
  const iconSize = framed ? Math.max(10, Math.round(size * 0.62)) : size;
  const boxSize = Math.round(size * 1.28);

  const svg = (
    <svg
      width={iconSize}
      height={iconSize}
      viewBox="0 0 24 24"
      fill="none"
      className={framed ? 'text-white block shrink-0' : className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="2.3" />
      <line x1="12" y1="2" x2="12" y2="7" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
      <line x1="12" y1="17" x2="12" y2="22" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
      <line x1="2" y1="12" x2="7" y2="12" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
      <line x1="17" y1="12" x2="22" y2="12" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.1" fill="currentColor" />
    </svg>
  );

  if (!framed) {
    return svg;
  }

  return (
    <span
      style={{ width: boxSize, height: boxSize }}
      className={`inline-flex items-center justify-center shrink-0 rounded-[26%] bg-gradient-to-b from-[#1A1A1A] to-[#060606] border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_2px_10px_rgba(0,0,0,0.45)] ${className}`}
      aria-hidden="true"
    >
      {svg}
    </span>
  );
}
