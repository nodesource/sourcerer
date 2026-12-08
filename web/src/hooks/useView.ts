import { useEffect, useState } from 'react';
import { pushHistoryCheckpoint } from '../lib/urlHistory';

export type View = 'checklist' | 'scope' | 'symptoms' | 'glossary';

function readView(): View {
  const v = new URLSearchParams(window.location.search).get('view');
  return v === 'scope' || v === 'symptoms' || v === 'glossary' ? v : 'checklist';
}

export function useView() {
  const [view, setViewRaw] = useState<View>(readView);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (view === 'checklist') params.delete('view');
    else params.set('view', view);
    const qs = params.toString();
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, [view]);

  // Browser back/forward changes the URL without going through our own
  // setters — re-derive state from the URL so the UI follows along instead
  // of drifting out of sync with the address bar.
  useEffect(() => {
    const onPopState = () => setViewRaw(readView());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Switching views is a discrete navigation — worth a "back" stop.
  const setView = (v: View) => {
    pushHistoryCheckpoint();
    setViewRaw(v);
  };

  return { view, setView, setViewRaw };
}
