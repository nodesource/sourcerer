import { Fragment, type ReactNode } from 'react';
import { findGlossaryMatches, glossaryById } from '../data/loadGlossary';

// Minimal inline-only markdown: `code`, **bold**, [text](url) — plus,
// within plain-text segments only, glossary-term highlighting. No block
// elements — every field this renders (description, verify_once,
// observe.text, verify_hook, nodesource.pitch, and troubleshooting prose) is a single
// paragraph or list item.
const TOKEN_RE = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;

type Token =
  | { type: 'text'; content: string }
  | { type: 'code'; content: string }
  | { type: 'bold'; content: string }
  | { type: 'link'; content: string; href: string }
  | { type: 'term'; content: string; termId: string };

function tokenizeMarkdown(text: string): Token[] {
  const tokens: Token[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', content: text.slice(lastIndex, match.index) });
    }
    const [, code, bold, linkText, linkHref] = match;
    if (code !== undefined) tokens.push({ type: 'code', content: code });
    else if (bold !== undefined) tokens.push({ type: 'bold', content: bold });
    else if (linkText !== undefined) tokens.push({ type: 'link', content: linkText, href: linkHref });
    lastIndex = TOKEN_RE.lastIndex;
  }
  if (lastIndex < text.length) {
    tokens.push({ type: 'text', content: text.slice(lastIndex) });
  }
  return tokens;
}

function splitGlossaryTerms(token: Token): Token[] {
  if (token.type !== 'text') return [token];
  const matches = findGlossaryMatches(token.content);
  if (!matches.length) return [token];
  const out: Token[] = [];
  let idx = 0;
  for (const m of matches) {
    if (m.start > idx) out.push({ type: 'text', content: token.content.slice(idx, m.start) });
    out.push({ type: 'term', content: token.content.slice(m.start, m.end), termId: m.termId });
    idx = m.end;
  }
  if (idx < token.content.length) out.push({ type: 'text', content: token.content.slice(idx) });
  return out;
}

export function renderInlineMarkdown(text: string, onTermClick?: (termId: string) => void): ReactNode {
  const tokens = tokenizeMarkdown(text).flatMap((t) => (onTermClick ? splitGlossaryTerms(t) : [t]));

  return tokens.map((t, i) => {
    switch (t.type) {
      case 'code':
        return <code key={i}>{t.content}</code>;
      case 'bold':
        return <strong key={i}>{t.content}</strong>;
      case 'link':
        return (
          <a key={i} href={t.href} target="_blank" rel="noreferrer">
            {t.content}
          </a>
        );
      case 'term': {
        const def = glossaryById.get(t.termId);
        return (
          <button
            type="button"
            key={i}
            className="glossary-term"
            title={def?.definition}
            onClick={() => onTermClick?.(t.termId)}
          >
            {t.content}
          </button>
        );
      }
      default:
        return <Fragment key={i}>{t.content}</Fragment>;
    }
  });
}
