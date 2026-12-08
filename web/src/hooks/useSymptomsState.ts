import { useEffect, useState } from 'react';
import { troubleshooting } from '../data/loadTroubleshooting';
import { pushHistoryCheckpoint } from '../lib/urlHistory';

function readSymptomId(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get('symptom');
  if (fromUrl && troubleshooting.symptoms.some((s) => s.id === fromUrl)) return fromUrl;
  return troubleshooting.symptoms[0]?.id ?? null;
}

export function useSymptomsState(active: boolean) {
  const [selectedSymptomId, setSelectedSymptomIdRaw] = useState<string | null>(readSymptomId);

  // Only touches its own `symptom` key — see useAuditState's URL-sync effect
  // for why (multiple hooks independently own different URL params). Only
  // writes while the Symptoms view is actually active, so a shared
  // Checklist-view link doesn't carry a `symptom` param nobody's looking at
  // (this hook still tracks a default/deep-linked selection internally
  // even while inactive, so it's ready the moment the view switches).
  useEffect(() => {
    if (!active) return;
    const params = new URLSearchParams(window.location.search);
    if (!selectedSymptomId) params.delete('symptom');
    else params.set('symptom', selectedSymptomId);
    const qs = params.toString();
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, [selectedSymptomId, active]);

  // Browser back/forward bypasses our setter — re-sync from the URL.
  useEffect(() => {
    const onPopState = () => setSelectedSymptomIdRaw(readSymptomId());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Selecting a symptom from the rail is a discrete navigation — worth a
  // "back" stop.
  const setSelectedSymptomId = (id: string | null) => {
    pushHistoryCheckpoint();
    setSelectedSymptomIdRaw(id);
  };

  const selected = troubleshooting.symptoms.find((s) => s.id === selectedSymptomId) ?? null;

  return {
    symptoms: troubleshooting.symptoms,
    selectedSymptomId,
    setSelectedSymptomId,
    setSelectedSymptomIdRaw,
    selected,
  };
}
