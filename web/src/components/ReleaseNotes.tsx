import type { ReactNode } from 'react';
import { isTauri } from '../lib/platform';
import type { ResolvedLang } from '../types';

interface Props {
  markdown: string;
  lang: ResolvedLang;
  className?: string;
}

const SNIPE_REPO_PREFIX = 'https://github.com/thedreamty/snipe';

function extractLocalizedSection(raw: string, lang: ResolvedLang): string {
  const normalized = raw.replace(/\r\n/g, '\n');
  const marker = lang === 'ru' ? /<!--\s*ru\s*-->([\s\S]*?)<!--\s*\/ru\s*-->/i : /<!--\s*en\s*-->([\s\S]*?)<!--\s*\/en\s*-->/i;
  const match = normalized.match(marker);
  if (match && match[1].trim()) {
    return match[1].trim();
  }
  return normalized.trim();
}

function shortGithubLabel(url: string): string {
  if (url.startsWith(`${SNIPE_REPO_PREFIX}/commits/`)) {
    return url.slice(SNIPE_REPO_PREFIX.length + 1);
  }
  if (url.startsWith(`${SNIPE_REPO_PREFIX}/compare/`)) {
    return url.slice(SNIPE_REPO_PREFIX.length + 9);
  }
  if (url.startsWith(`${SNIPE_REPO_PREFIX}/releases/tag/`)) {
    return `release ${url.slice(SNIPE_REPO_PREFIX.length + 14)}`;
  }
  if (url.startsWith(`${SNIPE_REPO_PREFIX}/`)) {
    return url.slice(SNIPE_REPO_PREFIX.length + 1);
  }
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return url;
  }
}

async function openAllowedGithubUrl(url: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external_url', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

function renderLink(url: string, label: string, key: string): ReactNode {
  const isSnipeGithub =
    url === SNIPE_REPO_PREFIX || url.startsWith(`${SNIPE_REPO_PREFIX}/`);

  if (isSnipeGithub) {
    return (
      <button
        key={key}
        type="button"
        onClick={() => openAllowedGithubUrl(url).catch(() => {})}
        className="text-white underline underline-offset-2 decoration-white/40 hover:decoration-white font-mono-ui text-[11px] break-all transition-colors duration-75"
      >
        {label}
      </button>
    );
  }

  if (!isTauri() && url.startsWith('https://')) {
    return (
      <a
        key={key}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-white underline underline-offset-2 decoration-white/40 hover:decoration-white font-mono-ui text-[11px] break-all transition-colors duration-75"
      >
        {label}
      </a>
    );
  }

  return (
    <span key={key} className="font-mono-ui text-[11px] text-[#DDDDDD] break-all">
      {label}
    </span>
  );
}

function renderInline(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]+))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${prefix}-${idx++}`;
    if (match[2] !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {match[2]}
        </strong>
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#262626] font-mono-ui text-[11px] text-[#EDEDED]"
        >
          {match[3]}
        </code>
      );
    } else if (match[4] !== undefined && match[5] !== undefined) {
      nodes.push(renderLink(match[5], match[4], key));
    } else if (match[6] !== undefined) {
      const cleaned = match[6].replace(/[.,;:]+$/, '');
      const trailing = match[6].slice(cleaned.length);
      nodes.push(renderLink(cleaned, shortGithubLabel(cleaned), key));
      if (trailing) nodes.push(trailing);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function ReleaseNotes({ markdown, lang, className = '' }: Props) {
  const body = extractLocalizedSection(markdown, lang);
  if (!body) return null;

  const lines = body.split('\n');
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  let keyIdx = 0;

  const flushBullets = () => {
    if (bullets.length === 0) return;
    const items = bullets;
    bullets = [];
    blocks.push(
      <ul key={`ul-${keyIdx++}`} className="space-y-1.5 pl-1">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2 text-[12px] text-[#C8C8C8] leading-relaxed">
            <span className="w-1.5 h-1.5 rounded-full bg-white/70 shrink-0 mt-[7px]" />
            <span className="min-w-0 break-words">{renderInline(item, `li-${keyIdx}-${i}`)}</span>
          </li>
        ))}
      </ul>
    );
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushBullets();
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushBullets();
      blocks.push(
        <div
          key={`h-${keyIdx++}`}
          className="text-[12px] font-semibold text-white tracking-wide pt-1 first:pt-0"
        >
          {renderInline(headingMatch[2], `ht-${keyIdx}`)}
        </div>
      );
      continue;
    }

    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      bullets.push(bulletMatch[1]);
      continue;
    }

    flushBullets();
    blocks.push(
      <p key={`p-${keyIdx++}`} className="text-[12px] text-[#BBBBBB] leading-relaxed break-words">
        {renderInline(line, `pt-${keyIdx}`)}
      </p>
    );
  }
  flushBullets();

  return <div className={`space-y-2 ${className}`}>{blocks}</div>;
}
