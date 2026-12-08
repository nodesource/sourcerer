import { useEffect, useState } from 'react';
import { glossary } from '../data/loadGlossary';
import { pushHistoryCheckpoint } from '../lib/urlHistory';

function readTermId(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('term');
  if (fromUrl && glossary.terms.some((t) => t.id === fromUrl)) return fromUrl;
  return glossary.terms[0]?.id ?? null;
}

export function useGlossaryState(active: boolean) {
  const [selectedTermId, setSelectedTermIdRaw] = useState<string | null>(readTermId);

  // Only touches its own `term` key, only while the Glossary view is
  // active — see useAuditState's URL-sync effect for why (multiple hooks
  // independently own different URL params, each gated on its own view).
  useEffect(() => {
    if (!active) return;
    const params = new URLSearchParams(window.location.search);
    if (!selectedTermId) params.delete('term');
    else params.set('term', selectedTermId);
    const qs = params.toString();
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, [selectedTermId, active]);

  // Browser back/forward bypasses our setter — re-sync from the URL.
  useEffect(() => {
    const onPopState = () => setSelectedTermIdRaw(readTermId());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Selecting a term from the rail is a discrete navigation — worth a
  // "back" stop.
  const setSelectedTermId = (id: string | null) => {
    pushHistoryCheckpoint();
    setSelectedTermIdRaw(id);
  };

  const selected = glossary.terms.find((t) => t.id === selectedTermId) ?? null;

  return {
    terms: glossary.terms,
    selectedTermId,
    setSelectedTermId,
    setSelectedTermIdRaw,
    selected,
  };
}
