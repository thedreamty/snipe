import type { ResolvedLang } from '../types';

export type ChangelogIconKey =
  | 'server'
  | 'sliders'
  | 'layers'
  | 'radio'
  | 'sparkles'
  | 'users'
  | 'bell';

export interface ChangelogItem {
  icon: ChangelogIconKey;
  title: string;
  description: string;
}

export interface ChangelogBundle {
  ru: ChangelogItem[];
  en: ChangelogItem[];
}

export const LATEST_CHANGELOG: ChangelogBundle = {
  ru: [
    {
      icon: 'sliders',
      title: 'Исправлена обрезка видео',
      description:
        'Ползунки обрезки теперь удобно тянуть с краёв и на телефоне, клик по ползунку не сбивает время, а сервер надёжно режет видео без зависаний и не загружает полный ролик при ошибке.',
    },
    {
      icon: 'layers',
      title: 'Более быстрый и точный ffmpeg',
      description:
        'Оптимизирован перекодер для коротких клипов и быстрый stream-copy для длинных, добавлена поддержка видео без звуковой дорожки и понятные сообщения об ошибках.',
    },
  ],
  en: [
    {
      icon: 'sliders',
      title: 'Fixed video trimming',
      description:
        'Edge handles are no longer clipped and are easy to drag on touch screens, releasing a handle no longer seeks accidentally, and the server reliably trims videos instead of silently uploading the full clip.',
    },
    {
      icon: 'layers',
      title: 'Faster & more reliable ffmpeg',
      description:
        'Optimized encoding for short clips, fast stream-copy for longer cuts, silent-video fallback when loudness leveling is enabled, and clear error reporting.',
    },
  ],
};

const LAST_SEEN_KEY = 'snipe_last_seen_version';

export function getLastSeenVersion(): string | null {
  try {
    return localStorage.getItem(LAST_SEEN_KEY);
  } catch {
    return null;
  }
}

export function setLastSeenVersion(version: string): void {
  try {
    localStorage.setItem(LAST_SEEN_KEY, version);
    window.dispatchEvent(new Event('snipe:config-dirty'));
  } catch {
    // ignore
  }
}

export function getChangelogItems(lang: ResolvedLang): ChangelogItem[] {
  return lang === 'ru' ? LATEST_CHANGELOG.ru : LATEST_CHANGELOG.en;
}
