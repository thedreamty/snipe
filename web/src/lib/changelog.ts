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
      icon: 'sparkles',
      title: 'Предпросмотр и свой плеер',
      description:
        'Полный просмотр мемов по клику со встроенным плеером: перемотка, повтор, громкость, полный экран и эквалайзер для аудио.',
    },
    {
      icon: 'sliders',
      title: 'Выбор монитора и фикс кликов',
      description:
        'Можно выбрать, на какой экран прилетают мемы, а скрытый оверлей больше не мешает кликам в окнах и играх.',
    },
    {
      icon: 'bell',
      title: 'Временный DND',
      description:
        '«Не беспокоить» на 15 мин, 1 час, 3 часа или пока не выключите — прямо из шапки и трея.',
    },
    {
      icon: 'layers',
      title: 'Сортировка, теги и случайный мем',
      description:
        'Сортировка по новизне, популярности, размеру и алфавиту, фильтр по #тегам и кнопка случайного мема.',
    },
    {
      icon: 'sparkles',
      title: 'Коллекции',
      description:
        'Адаптивные обложки для 1, 2, 3 и 4+ мемов и редактирование названия, описания и приватности.',
    },
    {
      icon: 'server',
      title: 'Лимит памяти и выравнивание звука',
      description:
        'Администратор может задать общий лимит диска на лету, а при загрузке можно выровнять громкость видео и аудио.',
    },
  ],
  en: [
    {
      icon: 'sparkles',
      title: 'Preview & custom player',
      description:
        'Click any meme for full preview with a built-in player: seek, loop, volume, fullscreen, and audio equalizer.',
    },
    {
      icon: 'sliders',
      title: 'Monitor picker & click-through fix',
      description:
        'Choose which screen receives overlays. Hidden overlays never block clicks on the desktop or in games.',
    },
    {
      icon: 'bell',
      title: 'Timed Do Not Disturb',
      description:
        'Pause memes for 15m, 1h, 3h, or until turned off from both the header and system tray.',
    },
    {
      icon: 'layers',
      title: 'Sorting, tags & random meme',
      description:
        'Sort by newest, popular, largest, or A–Z, filter by #tags, and fire a random meme.',
    },
    {
      icon: 'sparkles',
      title: 'Collections',
      description:
        'Adaptive covers for 1, 2, 3, and 4+ memes, plus editing name, description, and visibility.',
    },
    {
      icon: 'server',
      title: 'Storage limit & loudness leveling',
      description:
        'Admins can set the total disk limit live, and uploads support optional audio volume leveling.',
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
  } catch {
    // ignore
  }
}

export function getChangelogItems(lang: ResolvedLang): ChangelogItem[] {
  return lang === 'ru' ? LATEST_CHANGELOG.ru : LATEST_CHANGELOG.en;
}
