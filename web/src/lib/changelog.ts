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
      title: 'Надёжные обновления и защита от дублей',
      description:
        'Автообновление теперь правильно обновляет и установленную версию, и portable (ждёт полного закрытия программы без отката на старую версию). Путь автозапуска обновляется сам, а повторный запуск просто открывает уже запущенное окно.',
    },
    {
      icon: 'server',
      title: 'Свой хост прямо на Windows',
      description:
        'Сервер можно поднять одной кнопкой внутри приложения — без аренды VPS. Работает по локалке, Radmin VPN и Tailscale.',
    },
    {
      icon: 'server',
      title: 'Профили серверов',
      description:
        'Переключайтесь между разными серверами друзей в один клик — без выхода из аккаунта и повторного ввода пароля.',
    },
    {
      icon: 'sliders',
      title: 'Живая настройка оверлея без потери фокуса',
      description:
        'Громкость, прозрачность, масштаб и угол экрана меняются мгновенно, даже когда мем уже идёт — а появление оверлея больше не сбивает ввод и мышь в играх.',
    },
    {
      icon: 'layers',
      title: 'Лимит очереди',
      description:
        'Можно выбрать, сколько мемов максимум ждёт показа в очереди, или отключить очередь полностью.',
    },
    {
      icon: 'radio',
      title: 'Точный статус «В сети»',
      description:
        'Друзья отображаются в сети, только когда у них действительно открыто приложение на ПК, а не просто вкладка в браузере.',
    },
    {
      icon: 'sparkles',
      title: 'Отдельная вкладка GIF и анимация избранного',
      description:
        'Для гифок появилась своя категория, «Избранное» переехало ближе со звёздочкой, а добавление мема теперь красиво анимируется.',
    },
    {
      icon: 'users',
      title: 'Управление пользователями для админов',
      description:
        'Администратор может выдавать и снимать права, сбрасывать сессии и удалять аккаунты. Первый зарегистрированный на сервере становится админом автоматически.',
    },
    {
      icon: 'bell',
      title: 'Уведомления об обновлениях и порядок в настройках',
      description:
        'Если вышла новая версия, в верхней полосе появится кнопка обновления. Настройки разложены по понятным разделам, а в микшере громкости появился логотип SNIPE.',
    },
  ],
  en: [
    {
      icon: 'sparkles',
      title: 'Reliable auto-updates & single-instance guard',
      description:
        'In-app updates now properly upgrade both installer and portable builds (waiting for a clean exit instead of rolling back). Autostart path updates automatically, and launching SNIPE again focuses the running window.',
    },
    {
      icon: 'server',
      title: 'Built-in Windows server host',
      description:
        'Start your own private SNIPE server in one click right inside the desktop app — no VPS required. Works over LAN, Radmin VPN, and Tailscale.',
    },
    {
      icon: 'server',
      title: 'Server profiles',
      description:
        'Switch between different friends’ servers in one click without signing out or re-entering your password.',
    },
    {
      icon: 'sliders',
      title: 'Live overlay controls & no focus stealing',
      description:
        'Volume, opacity, scale, and screen corner update instantly while playing — and incoming overlays never interrupt typing or mouse input in games.',
    },
    {
      icon: 'layers',
      title: 'Queue limit setting',
      description:
        'Pick how many memes can wait in the queue at once, or disable queuing altogether.',
    },
    {
      icon: 'radio',
      title: 'Accurate Online status',
      description:
        'Friends show as online only when their desktop app is actually running, not just when a browser tab is open.',
    },
    {
      icon: 'sparkles',
      title: 'GIF tab & animated Favorites',
      description:
        'GIFs now have their own tab, Favorites moved up front with a star icon, and starring a meme plays a crisp pop animation.',
    },
    {
      icon: 'users',
      title: 'Admin user management',
      description:
        'Admins can grant or remove admin rights, sign out active sessions, and delete accounts. The first account on a fresh server becomes Admin automatically.',
    },
    {
      icon: 'bell',
      title: 'Update alerts & cleaner Settings',
      description:
        'A quick update button appears in the title bar when a new release is out. Settings are neatly grouped by topic, and SNIPE now shows its own icon in the volume mixer.',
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
