import { useState } from 'react';
import {
  Bell,
  Layers,
  Radio,
  Server,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { SnipeLogo } from './SnipeLogo';
import { getChangelogItems, type ChangelogIconKey } from '../lib/changelog';
import type { I18nDict } from '../lib/i18n';
import type { ResolvedLang } from '../types';

interface Props {
  t: I18nDict;
  lang: ResolvedLang;
  version: string;
  onClose: () => void;
}

const ICONS: Record<ChangelogIconKey, typeof Server> = {
  server: Server,
  sliders: SlidersHorizontal,
  layers: Layers,
  radio: Radio,
  sparkles: Sparkles,
  users: Users,
  bell: Bell,
};

export function WhatsNewModal({ t, lang, version, onClose }: Props) {
  const [viewLang, setViewLang] = useState<ResolvedLang>(lang);
  const items = getChangelogItems(viewLang);
  const heading = viewLang === 'ru' ? 'Что нового в SNIPE' : "What's new in SNIPE";
  const subtitle =
    viewLang === 'ru'
      ? 'Главные улучшения этого обновления без лишних технических деталей.'
      : 'The key improvements in this update in plain language.';
  const closeText = viewLang === 'ru' ? 'Понятно' : t.gotIt;

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-[540px] max-h-[86vh] flex flex-col bg-[#0A0A0A] border border-[#2A2A2A] rounded-xl overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1E1E1E] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <SnipeLogo size={22} className="text-white shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-semibold text-white truncate">{heading}</h2>
                <span className="text-[11px] font-mono-ui px-1.5 py-0.5 rounded bg-[#161616] border border-[#2E2E2E] text-white shrink-0">
                  v{version}
                </span>
              </div>
              <p className="text-[11px] text-[#777777] truncate mt-0.5">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex p-0.5 rounded-lg bg-black border border-[#222222]">
              {(['ru', 'en'] as ResolvedLang[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setViewLang(code)}
                  className={`h-6 px-2 rounded-md text-[10px] font-mono-ui uppercase font-semibold transition-all duration-75 ${
                    viewLang === code ? 'bg-white text-black' : 'text-[#777777] hover:text-white'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-[#777777] hover:text-white transition-colors duration-75"
              aria-label={t.close}
            >
              <X className="w-5 h-5" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* Highlights list */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-2.5">
          {items.map((item, idx) => {
            const Icon = ICONS[item.icon];
            return (
              <div
                key={`${viewLang}-${idx}`}
                className="flex items-start gap-3.5 p-3.5 rounded-xl bg-black border border-[#1E1E1E]"
              >
                <div className="w-9 h-9 rounded-lg bg-[#121212] border border-[#262626] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-white" strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-white">{item.title}</div>
                  <div className="text-[12px] text-[#9A9A9A] leading-relaxed mt-0.5">
                    {item.description}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#1E1E1E] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-6 rounded-lg bg-white hover:bg-[#E5E5E5] active:scale-[0.98] text-black text-[13px] font-semibold transition-all duration-75"
          >
            {closeText}
          </button>
        </div>
      </div>
    </div>
  );
}
