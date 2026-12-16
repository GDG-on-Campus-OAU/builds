/**
 * One send at a time. `start()` says yes once, then no until `end()`, and it answers at once, before React
 * re-renders a disabled button, so a double tap during a slow step (shrinking a screenshot) can't send twice.
 */
export function tapGuard() {
  let busy = false;
  return {
    start(): boolean {
      if (busy) return false;
      busy = true;
      return true;
    },
    end(): void {
      busy = false;
    },
  };
}
