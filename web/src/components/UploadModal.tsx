import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AudioLines, Upload, X, FileAudio, Film, Image as ImageIcon, Link2 } from 'lucide-react';
import { VideoTrimmer, type TrimRange } from './VideoTrimmer';
import { apiFetch, formatBytes, isMobileApp, isSupportedMediaFile } from '../lib/platform';
import type { I18nDict } from '../lib/i18n';
import type { Meme } from '../types';

interface Props {
  t: I18nDict;
  initialFile: File | null;
  onClose: () => void;
  onUploaded: (meme: Meme, deduplicated: boolean) => void;
}

const ACCEPTED = 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/ogg';

export function UploadModal({ t, initialFile, onClose, onUploaded }: Props) {
  const [mode, setMode] = useState<'file' | 'url'>('file');
  const [file, setFile] = useState<File | null>(initialFile);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [trimRange, setTrimRange] = useState<TrimRange | null>(null);
  const [importUrlInput, setImportUrlInput] = useState('');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('');
  const [normalizeAudio, setNormalizeAudio] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialFile) {
      setMode('file');
      if (!isSupportedMediaFile(initialFile)) {
        setFile(null);
        setTrimRange(null);
        setError(t.unsupportedFormat);
        return;
      }
      setFile(initialFile);
      setTrimRange(null);
      const stem = initialFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setTitle(stem.slice(0, 60));
      setError(null);
    }
  }, [initialFile, t.unsupportedFormat]);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    if (!title) {
      const stem = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setTitle(stem.slice(0, 60));
    }
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function acceptFile(f: File | null | undefined) {
    if (!f) return;
    if (!isSupportedMediaFile(f)) {
      setError(t.unsupportedFormat);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFile(f);
    setTrimRange(null);
    const stem = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    setTitle(stem.slice(0, 60));
    setError(null);
  }

  const fileMime = (file?.type || '').toLowerCase();
  const fileNameLower = (file?.name || '').toLowerCase();
  const isVideo =
    fileMime.startsWith('video/') ||
    ((!fileMime || fileMime === 'application/octet-stream') && /\.(mp4|webm)$/i.test(fileNameLower));
  const isAudio =
    fileMime.startsWith('audio/') ||
    ((!fileMime || fileMime === 'application/octet-stream') && /\.(mp3|ogg)$/i.test(fileNameLower));

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'url') {
      const targetUrl = importUrlInput.trim();
      if (!targetUrl) {
        setError(t.mediaUrlLabel);
        return;
      }
      setLoading(true);
      try {
        const res = await apiFetch<{ meme: Meme; deduplicated: boolean }>(
          '/api/memes/import-url',
          {
            method: 'POST',
            body: JSON.stringify({
              url: targetUrl,
              title: title.trim() || undefined,
              tags: tags.trim(),
              normalize_audio: normalizeAudio,
            }),
          }
        );
        onUploaded(res.meme, res.deduplicated);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Import failed');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!file) {
      setError(t.selectFileFirst);
      return;
    }
    setLoading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      if (title.trim()) form.append('title', title.trim());
      if (tags.trim()) form.append('tags', tags.trim());
      if (trimRange) {
        form.append('trim_start', trimRange.start.toFixed(3));
        form.append('trim_end', trimRange.end.toFixed(3));
      }
      if (normalizeAudio && (isVideo || isAudio)) {
        form.append('normalize_audio', '1');
      }

      const res = await apiFetch<{ meme: Meme; deduplicated: boolean }>('/api/memes', {
        method: 'POST',
        body: form,
      });
      onUploaded(res.meme, res.deduplicated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-full sm:h-auto sm:max-w-[540px] sm:max-h-[90vh] flex flex-col bg-[#0A0A0A] sm:border border-[#262626] rounded-none sm:rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#1E1E1E] shrink-0 modal-safe-top">
          <span className="text-[15px] font-semibold text-white">{t.uploadMeme}</span>
          <button
            type="button"
            onClick={onClose}
            className="text-[#777777] hover:text-white transition-colors duration-75"
            aria-label={t.close}
          >
            <X className="w-5 h-5" strokeWidth={2.2} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 flex-1 min-h-0 overflow-y-auto space-y-5 modal-safe-bottom">
          {/* File / From URL mode switch */}
          <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-black border border-[#1E1E1E] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('file');
                setError(null);
              }}
              className={`h-9 text-[13px] font-medium rounded-md inline-flex items-center justify-center gap-2 transition-all duration-75 ${
                mode === 'file'
                  ? 'bg-white text-black font-semibold'
                  : 'text-[#888888] hover:text-white'
              }`}
            >
              <Upload className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>{t.uploadTabFile}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('url');
                setError(null);
              }}
              className={`h-9 text-[13px] font-medium rounded-md inline-flex items-center justify-center gap-2 transition-all duration-75 ${
                mode === 'url'
                  ? 'bg-white text-black font-semibold'
                  : 'text-[#888888] hover:text-white'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>{t.uploadTabUrl}</span>
            </button>
          </div>

          {mode === 'file' ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED}
                className="hidden"
                onChange={(e) => acceptFile(e.target.files?.[0])}
              />

              {previewUrl && file && isVideo ? (
                <div className="space-y-2.5">
                  <VideoTrimmer t={t} src={previewUrl} onChange={setTrimRange} />
                  <div className="flex items-center justify-between text-[12px] font-mono-ui text-[#888888]">
                    <span className="truncate max-w-[70%]">
                      {file.name} ({formatBytes(file.size)})
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-white hover:text-[#CCCCCC] shrink-0"
                    >
                      {t.uploadTabFile}...
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(false);
                    acceptFile(e.dataTransfer.files?.[0]);
                  }}
                  className={`w-full border-2 border-dashed rounded-xl overflow-hidden transition-colors duration-75 ${
                    dragActive
                      ? 'border-white bg-[#141414]'
                      : 'border-[#363636] hover:border-[#777777] bg-black'
                  }`}
                >
                  {previewUrl && file ? (
                    <div className="p-4 flex flex-col items-center gap-3">
                      {isAudio ? (
                        <div className="py-7 flex flex-col items-center gap-3">
                          <FileAudio className="w-9 h-9 text-white" strokeWidth={2.2} />
                          <audio src={previewUrl} controls className="w-full max-w-xs" />
                        </div>
                      ) : (
                        <img src={previewUrl} alt="preview" className="max-h-52 object-contain rounded-lg" />
                      )}
                      <div className="text-[12px] font-mono-ui text-[#888888] truncate max-w-full">
                        {file.name} ({formatBytes(file.size)})
                      </div>
                    </div>
                  ) : (
                    <div className="py-12 px-5 flex flex-col items-center gap-2.5 text-[#888888]">
                      <Upload className="w-6 h-6 text-white" strokeWidth={2.2} />
                      <span className="text-[14px] font-medium text-white">
                        {isMobileApp() ? t.dropOrPickMobile : t.dropOrPick}
                      </span>
                      <div className="flex items-center gap-4 text-[12px] font-mono-ui text-[#777777] mt-1">
                        <span className="inline-flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5" strokeWidth={2.2} />
                          IMG/GIF
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Film className="w-3.5 h-3.5" strokeWidth={2.2} />
                          MP4/WEBM
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <FileAudio className="w-3.5 h-3.5" strokeWidth={2.2} />
                          MP3/OGG
                        </span>
                      </div>
                    </div>
                  )}
                </button>
              )}
            </>
          ) : (
            <div>
              <label className="block text-[12px] font-mono-ui uppercase tracking-wider text-[#888888] mb-2">
                {t.mediaUrlLabel}
              </label>
              <input
                type="url"
                value={importUrlInput}
                onChange={(e) => setImportUrlInput(e.target.value)}
                placeholder="https://..."
                className="w-full h-11 px-4 bg-black border border-[#262626] focus:border-[#666666] rounded-lg text-[14px] font-mono-ui text-white outline-none transition-colors duration-75"
                required
              />
              <div className="text-[11px] text-[#777777] mt-2">{t.mediaUrlHint}</div>
            </div>
          )}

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

          {(mode === 'url' || isVideo || isAudio) && (
            <button
              type="button"
              onClick={() => setNormalizeAudio((v) => !v)}
              className="w-full flex items-center justify-between py-3 px-4 bg-black border border-[#222222] hover:border-[#444444] rounded-lg transition-colors duration-75 text-left gap-3"
            >
              <div className="min-w-0">
                <div className="inline-flex items-center gap-2 text-[13px] text-[#EDEDED]">
                  <AudioLines className="w-4 h-4 text-[#AAAAAA] shrink-0" strokeWidth={2.2} />
                  <span>{t.normalizeAudio}</span>
                </div>
                <div className="text-[11px] text-[#666666] mt-0.5 pl-6">
                  {t.normalizeAudioHint}
                </div>
              </div>
              <span
                className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-75 flex items-center shrink-0 ${
                  normalizeAudio ? 'bg-white justify-end' : 'bg-[#222222] justify-start'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full ${
                    normalizeAudio ? 'bg-black' : 'bg-[#888888]'
                  }`}
                />
              </span>
            </button>
          )}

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
              disabled={loading || (mode === 'file' ? !file : !importUrlInput.trim())}
              className="h-10 px-5 bg-white hover:bg-[#E5E5E5] active:scale-[0.98] disabled:opacity-40 text-black text-[13px] font-semibold rounded-lg transition-all duration-75"
            >
              {mode === 'url'
                ? loading
                  ? t.importing
                  : t.importBtn
                : loading
                ? t.uploading
                : t.upload}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
