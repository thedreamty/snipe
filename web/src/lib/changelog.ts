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
      title: 'Предпросмотр мемов со своим плеером',
      description:
        'Нажмите на любой мем или заголовок, чтобы открыть полный просмотр. Для видео и аудио — собственный минималистичный плеер с перемоткой, повтором, громкостью, полным экраном и эквалайзером (Space, M, F, стрелки).',
    },
    {
      icon: 'sliders',
      title: 'Выбор монитора и фикс кликов оверлея',
      description:
        'Владельцы нескольких экранов могут выбрать, на какой монитор прилетают мемы. Скрытый оверлей больше никогда не блокирует клики на рабочем столе и в окнах.',
    },
    {
      icon: 'bell',
      title: 'Временный DND (таймер)',
      description:
        'Режим «Не беспокоить» теперь можно включить на 15 минут, 1 час, 3 часа или пока не выключите — прямо из шапки и трея, с обратным отсчётом и автовыключением.',
    },
    {
      icon: 'layers',
      title: 'Сортировка, кликабельные теги и «Случайный»',
      description:
        'Сортируйте базу по новизне, популярности, размеру или алфавиту, фильтруйте кликом по #тегам и отправляйте друзьям случайный мем из раздела или коллекции.',
    },
    {
      icon: 'sparkles',
      title: 'Умные обложки и редактирование коллекций',
      description:
        'Обложки коллекций теперь красиво подстраиваются под 1, 2, 3 и 4+ мема. Название, описание и приватность коллекции можно менять в любой момент.',
    },
    {
      icon: 'server',
      title: 'Лимит памяти в админке и выравнивание громкости',
      description:
        'Администратор может менять максимальный объём хранилища на лету (Настройки → Админ → Память), а при загрузке видео или аудио можно включить автонормализацию громкости.',
    },
    {
      icon: 'radio',
      title: 'Обновлённый интерфейс и плавные анимации',
      description:
        'Панель вкладок и поиска разложена в две удобные строки, переключение разделов и кнопка снайпа получили плавные анимации, добавлены уведомления о неверном формате файла и аккуратный drag-and-drop.',
    },
  ],
  en: [
    {
      icon: 'sparkles',
      title: 'Meme preview with custom player',
      description:
        'Click any meme card or title for full preview. Videos and audio use a custom minimalist player with seek bar, loop, volume, fullscreen, and equalizer (Space, M, F, arrows).',
    },
    {
      icon: 'sliders',
      title: 'Monitor picker & click-through fix',
      description:
        'Choose which display receives incoming overlays in Settings → Overlay. Inactive overlays are now completely click-through and never block desktop or game input.',
    },
    {
      icon: 'bell',
      title: 'Timed Do Not Disturb',
      description:
        'Pause incoming memes for 15 minutes, 1 hour, 3 hours, or until turned off from both the header and system tray, complete with a live countdown.',
    },
    {
      icon: 'layers',
      title: 'Sorting, clickable tags & Random meme',
      description:
        'Sort your vault by newest, popular, largest, or A–Z, filter with one click on any #tag, and fire a random meme from your current view or collection.',
    },
    {
      icon: 'sparkles',
      title: 'Adaptive covers & editable collections',
      description:
        'Collection covers now adapt cleanly for 1, 2, 3, and 4+ memes. Rename collections, update descriptions, and toggle visibility anytime.',
    },
    {
      icon: 'server',
      title: 'Admin storage quota & audio loudness leveling',
      description:
        'Admins can set the total vault storage limit live (Settings → Admin → Storage), and uploads now support optional loudness normalization via ffmpeg.',
    },
    {
      icon: 'radio',
      title: 'Cleaner toolbar & smoother animations',
      description:
        'Tabs and search now sit in a clean two-row layout, tab switches and the Snipe button feature crisp animations, and unsupported files now show clear error alerts.',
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
