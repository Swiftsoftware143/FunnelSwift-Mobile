/**
 * "Send one by one", as a pure state machine with no React and no timers.
 *   ready    -> Messages has not been opened for this person yet
 *   away     -> Messages was opened; waiting for the user to come back
 *   finished -> everyone is done, or the user pressed Stop
 * "texted" means Messages was opened and the user came back. The phone does not
 * tell apps whether a text was sent or delivered, so it never says "delivered".
 */
export type Queue = {
  ids: string[];
  at: number;
  phase: 'ready' | 'away' | 'finished';
  texted: string[];
  skipped: string[];
  stopped: boolean;
};

export type QueueEvent = { type: 'opened' | 'openFailed' | 'returned' | 'skip' | 'stop' | 'undo' };

export function startQueue(ids: string[]): Queue {
  const unique = [...new Set(ids)];
  return { ids: unique, at: 0, phase: unique.length ? 'ready' : 'finished', texted: [], skipped: [], stopped: false };
}

export const currentId = (q: Queue): string | undefined => (q.phase === 'finished' ? undefined : q.ids[q.at]);

const next = (q: Queue): Queue => {
  const at = q.at + 1;
  return { ...q, at, phase: at >= q.ids.length ? 'finished' : 'ready' };
};

export function queueReducer(q: Queue, e: QueueEvent): Queue {
  const id = q.ids[q.at];
  switch (e.type) {
    case 'opened':
      return q.phase === 'ready' ? { ...q, phase: 'away' } : q;
    case 'openFailed':
      return q.phase === 'away' ? { ...q, phase: 'ready' } : q;
    case 'returned':
      return q.phase === 'away' && id ? next({ ...q, texted: [...q.texted, id] }) : q;
    case 'skip':
      return q.phase !== 'finished' && id ? next({ ...q, skipped: [...q.skipped, id] }) : q;
    case 'stop':
      return q.phase === 'finished' ? q : { ...q, phase: 'finished', stopped: true };
    case 'undo': {
      // "I didn't send it": step back to the person just marked as texted.
      const last = q.ids[q.at - 1];
      if (q.stopped || q.phase === 'away' || !last || q.texted[q.texted.length - 1] !== last) return q;
      return { ...q, at: q.at - 1, phase: 'ready', texted: q.texted.slice(0, -1) };
    }
  }
}
