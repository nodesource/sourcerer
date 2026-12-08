// Duplicates the current URL as a new history entry *before* a state
// change, so browser back returns to the pre-change URL. Each hook's own
// URL-sync effect then replaces this same (now-current) entry once React
// re-renders with the new state — net effect: exactly one new "back" stop
// per checkpoint call, even when several pieces of state change together.
export function pushHistoryCheckpoint() {
  window.history.pushState(null, '', window.location.href);
}
