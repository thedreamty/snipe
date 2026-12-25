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
      title: 'Приложение для Android',
      description:
        'Мобильный интерфейс, фоновый оверлей поверх других приложений и встроенные обновления.',
    },
    {
      icon: 'server',
      title: 'Нативный клиент для Linux',
      description:
        'Готовый AppImage, установка одной командой и работа оверлея поверх окон.',
    },
    {
      icon: 'bell',
      title: 'Отключение по устройствам',
      description:
        'Выключайте мемы только на этом устройстве, на выбранных или сразу на всех с таймерами.',
    },
    {
      icon: 'layers',
      title: 'Случайное место на экране',
      description:
        'Новая опция случайного появления мемов и 7 фиксированных зон (включая верх и низ по центру).',
    },
    {
      icon: 'users',
      title: 'Профиль и безопасность',
      description:
        'Смена ника и пароля в настройках, кнопка показа пароля и запуск с системой в свёрнутом виде.',
    },
    {
      icon: 'radio',
      title: 'Автообновления и сохранение настроек',
      description:
        'Живой прогресс-бар установки обновлений и надёжное сохранение всех настроек между версиями.',
    },
  ],
  en: [
    {
      icon: 'sparkles',
      title: 'Android app',
      description:
        'Mobile-first UI, background overlay service over other apps, and built-in updates.',
    },
    {
      icon: 'server',
      title: 'Native Linux client',
      description:
        'Prebuilt AppImage, one-line installer, and proper always-on-top overlay support.',
    },
    {
      icon: 'bell',
      title: 'Per-device mute control',
      description:
        'Mute memes on just this device, selected devices, or all devices at once with timers.',
    },
    {
      icon: 'layers',
      title: 'Random screen position',
      description:
        'Optional random meme placement plus 7 fixed zones including top-center and bottom-center.',
    },
    {
      icon: 'users',
      title: 'Profile & startup options',
      description:
        'Change display name and password in settings, password visibility toggle, and start minimized to tray.',
    },
    {
      icon: 'radio',
      title: 'Updates & durable settings',
      description:
        'Live step-by-step update progress bar and persistent settings saved safely across updates.',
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
