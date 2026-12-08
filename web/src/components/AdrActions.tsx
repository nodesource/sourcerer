import { useState } from 'react';

// The end of every decision form: copy the handoff for the user's agent (with a select-and-copy
// fallback when the clipboard is blocked), download the ADR, clear the saved draft, and preview
// the ADR exactly as the download would save it.
export function AdrActions({
  prompt,
  madr,
  fileName,
  ready,
  notReadyHint,
  previewNote,
  canClear,
  onClear,
}: {
  prompt: string;
  madr: string;
  fileName: string;
  ready: boolean;
  notReadyHint: string;
  previewNote: string;
  canClear: boolean;
  onClear: () => void;
}) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopy('copied');
      setTimeout(() => setCopy((c) => (c === 'copied' ? 'idle' : c)), 2500);
    } catch {
      setCopy('failed'); // no clipboard (e.g. not served from localhost): show the text to copy by hand
    }
  }

  function downloadAdr() {
    const a = document.createElement('a');
    a.href = `data:text/markdown;charset=utf-8,${encodeURIComponent(madr)}`;
    a.download = fileName;
    a.click();
  }

  return (
    <>
      <div className="decision-actions">
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={copyPrompt}>
          Copy for your agent
        </button>
        <button type="button" className="btn btn-secondary" disabled={!ready} onClick={downloadAdr}>
          Download ADR
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!canClear}
          title="Answers are saved in this browser until cleared"
          onClick={() => {
            setCopy('idle');
            onClear();
          }}
        >
          Clear
        </button>
        <span className="text-muted" aria-live="polite">
          {!ready
            ? notReadyHint
            : copy === 'copied'
              ? 'Copied. Paste it to your agent.'
              : copy === 'failed'
                ? "Couldn't copy. Copy the text below."
                : ''}
        </span>
      </div>
      {copy === 'failed' && (
        <textarea className="input decision-prompt" readOnly value={prompt} onFocus={(e) => e.target.select()} />
      )}
      <details className="decision-preview">
        <summary>Preview ADR{previewNote}</summary>
        <pre>{madr}</pre>
      </details>
    </>
  );
}
