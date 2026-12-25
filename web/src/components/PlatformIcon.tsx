import { Globe, Laptop, Smartphone } from 'lucide-react';
import type { DevicePlatform } from '../types';

interface Props {
  platform: DevicePlatform | string;
  className?: string;
}

export function PlatformIcon({ platform, className = 'w-3.5 h-3.5' }: Props) {
  switch (platform) {
    case 'windows':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M3 5.5L10.5 4.4V11.2H3V5.5ZM11.8 4.2L21 2.8V11.2H11.8V4.2ZM3 12.5H10.5V19.4L3 18.3V12.5ZM11.8 12.5H21V21L11.8 19.6V12.5Z" />
        </svg>
      );
    case 'linux':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M7 9l3 3-3 3" />
          <path d="M12.5 15H17" />
        </svg>
      );
    case 'android':
    case 'ios':
      return <Smartphone className={className} strokeWidth={2.2} />;
    case 'macos':
      return <Laptop className={className} strokeWidth={2.2} />;
    default:
      return <Globe className={className} strokeWidth={2.2} />;
  }
}
