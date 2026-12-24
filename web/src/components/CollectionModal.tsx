import { useState, type FormEvent } from 'react';
import { Check, FolderPlus, Globe, Lock, Pencil, Plus, X } from 'lucide-react';
import { apiFetch } from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { Collection } from '../types';

interface CreateProps {
  t: I18nDict;
  onClose: () => void;
  onCreated: (col: Collection) => void;
}

export function CollectionCreateModal({ t, onClose, onCreated }: CreateProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError(t.collectionName);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ collection: Collection }>('/api/collections', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          is_public: isPublic,
        }),
      });
      onCreated(res.collection);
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
            <FolderPlus className="w-4 h-4 text-white" strokeWidth={2.2} />
            <span className="text-[15px] font-semibold text-white">{t.newCollection}</span>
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
              {t.collectionName}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={50}
              className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
              required
            />
          </div>

          <div>
            <label className="block text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-2">
              {t.collectionDesc}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={180}
              className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setIsPublic(true)}
              className={`p-3 rounded-lg border text-left transition-all duration-75 ${
                isPublic
                  ? 'bg-[#141414] border-white text-white'
                  : 'bg-black border-[#222222] text-[#888888] hover:border-[#444444]'
              }`}
            >
              <div className="flex items-center gap-2 text-[13px] font-medium">
                <Globe className="w-4 h-4" strokeWidth={2.2} />
                <span>{t.publicCollection}</span>
              </div>
              <div className="text-[11px] text-[#777777] mt-1">{t.publicHint}</div>
            </button>
            <button
              type="button"
              onClick={() => setIsPublic(false)}
              className={`p-3 rounded-lg border text-left transition-all duration-75 ${
                !isPublic
                  ? 'bg-[#141414] border-white text-white'
                  : 'bg-black border-[#222222] text-[#888888] hover:border-[#444444]'
              }`}
            >
              <div className="flex items-center gap-2 text-[13px] font-medium">
                <Lock className="w-4 h-4" strokeWidth={2.2} />
                <span>{t.privateCollection}</span>
              </div>
              <div className="text-[11px] text-[#777777] mt-1">{t.privateHint}</div>
            </button>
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
              disabled={loading || name.trim().length < 2}
              className="h-10 px-5 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-40 text-black text-[13px] font-semibold rounded-lg transition-all duration-75"
            >
              {loading ? t.creating : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AssignProps {
  t: I18nDict;
  memeId: string;
  memeTitle: string;
  editableCollections: Collection[];
  onClose: () => void;
  onUpdated: (col: Collection) => void;
  onRequestCreate: () => void;
}

export function CollectionAssignModal({
  t,
  memeId,
  memeTitle,
  editableCollections,
  onClose,
  onUpdated,
  onRequestCreate,
}: AssignProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggle(col: Collection) {
    setBusyId(col.id);
    try {
      const has = col.meme_ids.includes(memeId);
      const res = has
        ? await apiFetch<{ collection: Collection }>(
            `/api/collections/${col.id}/memes/${memeId}`,
            { method: 'DELETE' }
          )
        : await apiFetch<{ collection: Collection }>(`/api/collections/${col.id}/memes`, {
            method: 'POST',
            body: JSON.stringify({ meme_id: memeId }),
          });
      onUpdated(res.collection);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-[420px] bg-[#0A0A0A] border border-[#262626] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1E1E1E]">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-white">{t.addToCollection}</div>
            <div className="text-[12px] text-[#777777] truncate mt-0.5">{memeTitle}</div>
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

        <div className="p-5 space-y-2.5 max-h-80 overflow-y-auto">
          {editableCollections.length === 0 ? (
            <div className="text-[13px] text-[#777777] py-6 text-center">{t.noCollections}</div>
          ) : (
            editableCollections.map((col) => {
              const checked = col.meme_ids.includes(memeId);
              return (
                <button
                  key={col.id}
                  type="button"
                  disabled={busyId === col.id}
                  onClick={() => toggle(col)}
                  className={`w-full px-4 py-3 rounded-lg border flex items-center justify-between gap-3 transition-all duration-75 ${
                    checked
                      ? 'bg-[#141414] border-white text-white'
                      : 'bg-black border-[#222222] text-[#CCCCCC] hover:border-[#444444]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {col.is_public ? (
                      <Globe className="w-4 h-4 text-[#888888] shrink-0" strokeWidth={2.2} />
                    ) : (
                      <Lock className="w-4 h-4 text-[#888888] shrink-0" strokeWidth={2.2} />
                    )}
                    <span className="text-[14px] font-medium truncate">{col.name}</span>
                  </div>
                  <span
                    className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                      checked ? 'bg-white border-white text-black' : 'border-[#333333]'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#1E1E1E] flex justify-between items-center">
          <button
            type="button"
            onClick={() => {
              onClose();
              onRequestCreate();
            }}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-white hover:text-[#CCCCCC]"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            <span>{t.newCollection}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 bg-white text-black text-[12px] font-semibold rounded-lg"
          >
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}

interface EditProps {
  t: I18nDict;
  collection: Collection;
  onClose: () => void;
  onUpdated: (col: Collection) => void;
}

export function CollectionEditModal({ t, collection, onClose, onUpdated }: EditProps) {
  const [name, setName] = useState(collection.name);
  const [description, setDescription] = useState(collection.description);
  const [isPublic, setIsPublic] = useState(collection.is_public);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError(t.collectionName);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ collection: Collection }>(`/api/collections/${collection.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          is_public: isPublic,
        }),
      });
      onUpdated(res.collection);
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
            <span className="text-[15px] font-semibold text-white">{t.editCollection}</span>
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
              {t.collectionName}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={50}
              className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
              required
            />
          </div>

          <div>
            <label className="block text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-2">
              {t.collectionDesc}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={180}
              className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setIsPublic(true)}
              className={`p-3 rounded-lg border text-left transition-all duration-75 ${
                isPublic
                  ? 'bg-[#141414] border-white text-white'
                  : 'bg-black border-[#222222] text-[#888888] hover:border-[#444444]'
              }`}
            >
              <div className="flex items-center gap-2 text-[13px] font-medium">
                <Globe className="w-4 h-4" strokeWidth={2.2} />
                <span>{t.publicCollection}</span>
              </div>
              <div className="text-[11px] text-[#777777] mt-1">{t.publicHint}</div>
            </button>
            <button
              type="button"
              onClick={() => setIsPublic(false)}
              className={`p-3 rounded-lg border text-left transition-all duration-75 ${
                !isPublic
                  ? 'bg-[#141414] border-white text-white'
                  : 'bg-black border-[#222222] text-[#888888] hover:border-[#444444]'
              }`}
            >
              <div className="flex items-center gap-2 text-[13px] font-medium">
                <Lock className="w-4 h-4" strokeWidth={2.2} />
                <span>{t.privateCollection}</span>
              </div>
              <div className="text-[11px] text-[#777777] mt-1">{t.privateHint}</div>
            </button>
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
              disabled={loading || name.trim().length < 2}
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
