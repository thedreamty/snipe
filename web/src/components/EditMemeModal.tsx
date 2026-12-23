import { useState, type FormEvent } from 'react';
import { Pencil, X } from 'lucide-react';
import { apiFetch } from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { Meme } from '../types';

interface Props {
  t: I18nDict;
  meme: Meme;
  onClose: () => void;
  onSaved: (meme: Meme) => void;
}

export function EditMemeModal({ t, meme, onClose, onSaved }: Props) {
  const [title, setTitle] = useState(meme.title);
  const [tags, setTags] = useState(meme.tags);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError(t.title);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ meme: Meme }>(`/api/memes/${meme.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim(),
          tags: tags.trim(),
        }),
      });
      onSaved(res.meme);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-[460px] bg-[#0A0A0A] border border-[#262626] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1E1E1E]">
          <div className="flex items-center gap-2.5">
            <Pencil className="w-4 h-4 text-white" strokeWidth={2.2} />
            <span className="text-[15px] font-semibold text-white">{t.editMeme}</span>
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

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <label className="block text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-2">
              {t.title}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
              required
            />
          </div>

          <div>
            <label className="block text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-2">
              {t.tags}
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="cs2, cringe, gg"
              maxLength={160}
              className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white font-mono-ui outline-none transition-colors duration-75"
            />
          </div>

          {error && (
            <div className="text-[13px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-4 py-2.5">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 text-[13px] font-medium text-[#CCCCCC] hover:text-white border border-[#2A2A2A] hover:border-[#555555] rounded-lg transition-all duration-75"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={loading || !title.trim()}
              className="h-10 px-5 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-40 text-black text-[13px] font-semibold rounded-lg transition-all duration-75"
            >
              {loading ? t.loading : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
