import { useState, type FormEvent } from 'react';
import { Check, Users, X } from 'lucide-react';
import { apiFetch } from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { Room, User } from '../types';

interface Props {
  t: I18nDict;
  users: User[];
  currentUserId: string;
  onClose: () => void;
  onCreated: (room: Room) => void;
}

export function RoomModal({ t, users, currentUserId, onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const friends = users.filter((u) => u.id !== currentUserId);

  function toggleMember(uid: string) {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError(t.squadName);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ room: Room }>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          member_ids: selectedIds,
        }),
      });
      onCreated(res.room);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create squad');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-[460px] bg-[#0A0A0A] border border-[#262626] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1E1E1E]">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-white" strokeWidth={2.2} />
            <span className="text-[15px] font-semibold text-white">{t.newSquad}</span>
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
              {t.squadName}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="CS2 Stack"
              maxLength={40}
              className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] text-white outline-none transition-colors duration-75"
              required
            />
          </div>

          <div>
            <label className="block text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-1">
              {t.members} ({selectedIds.length + 1} — {t.includingYou})
            </label>
            <div className="text-[11px] text-[#666666] mb-2">{t.inviteMembersHint}</div>
            {friends.length === 0 ? (
              <div className="text-[13px] text-[#777777] border border-[#1E1E1E] rounded-lg p-4 text-center bg-black">
                {t.noOtherUsers}
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {friends.map((u) => {
                  const checked = selectedIds.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => toggleMember(u.id)}
                      className={`w-full h-11 px-4 rounded-lg border flex items-center justify-between transition-all duration-75 ${
                        checked
                          ? 'bg-[#141414] border-white text-white'
                          : 'bg-black border-[#222222] text-[#BBBBBB] hover:border-[#444444] hover:text-white'
                      }`}
                    >
                      <span className="text-[14px] font-medium truncate">{u.display_name}</span>
                      <span
                        className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                          checked ? 'bg-white border-white text-black' : 'border-[#333333]'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="text-[13px] text-[#FF5F5F] bg-[#1A0909] border border-[#3B1515] rounded-lg px-4 py-2.5">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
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
              {loading ? t.creating : t.createSquad}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
