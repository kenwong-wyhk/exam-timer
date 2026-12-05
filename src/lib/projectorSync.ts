import type { ProjectorSyncPayload } from '../types';

const CHANNEL_NAME = 'school-exam-timer:projector-sync:v1';
const STORAGE_SYNC_KEY = 'school-exam-timer:projector-state:v1';

/**
 * Broadcasts live exam display state to any popped-out Student Projector Display window.
 * Uses BroadcastChannel for instant low-latency updates plus localStorage fallback for file:// builds.
 */
export class ProjectorBroadcaster {
  private channel: BroadcastChannel | null = null;
  private lastStorageWrite = 0;

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
      } catch {
        this.channel = null;
      }
    }
  }

  public publish(payload: ProjectorSyncPayload, forceStorage = false): void {
    if (this.channel) {
      try {
        this.channel.postMessage(payload);
      } catch {
        // Ignore channel errors
      }
    }
    const now = Date.now();
    if (forceStorage || now - this.lastStorageWrite >= 900) {
      this.lastStorageWrite = now;
      try {
        window.localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors
      }
    }
  }

  public close(): void {
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
  }
}

/**
 * Subscribes to live Exam Timer state inside a Pop-Out Student Projector Display window.
 * Includes BroadcastChannel + storage events + 800ms localStorage fallback polling for `file://` builds.
 */
export function subscribeProjectorReceiver(
  onUpdate: (payload: ProjectorSyncPayload) => void,
): () => void {
  let lastSeenSentAtMs = 0;

  const emitIfFresh = (rawPayload: ProjectorSyncPayload | null) => {
    if (!rawPayload) return;
    if (rawPayload.sentAtMs >= lastSeenSentAtMs) {
      lastSeenSentAtMs = rawPayload.sentAtMs;
      onUpdate(rawPayload);
    }
  };

  const readFromStorage = () => {
    try {
      const raw = window.localStorage.getItem(STORAGE_SYNC_KEY);
      if (raw) {
        emitIfFresh(JSON.parse(raw) as ProjectorSyncPayload);
      }
    } catch {
      // Ignore
    }
  };

  // Hydrate immediately from last persisted snapshot
  readFromStorage();

  let channel: BroadcastChannel | null = null;
  if ('BroadcastChannel' in window) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent<ProjectorSyncPayload>) => {
        if (event.data) {
          emitIfFresh(event.data);
        }
      };
    } catch {
      channel = null;
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_SYNC_KEY && event.newValue) {
      try {
        emitIfFresh(JSON.parse(event.newValue) as ProjectorSyncPayload);
      } catch {
        // Ignore
      }
    }
  };
  window.addEventListener('storage', onStorage);

  // Fallback poll every 800ms for offline file:// environments where storage events may not fire
  const pollId = window.setInterval(readFromStorage, 800);

  return () => {
    window.clearInterval(pollId);
    window.removeEventListener('storage', onStorage);
    if (channel) {
      channel.close();
    }
  };
}

export function isProjectorRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hash.toLowerCase().includes('projector') ||
    new URLSearchParams(window.location.search).get('mode') === 'projector'
  );
}

export function openProjectorPopupWindow(): Window | null {
  const baseUrl = window.location.href.split('#')[0];
  const url = `${baseUrl}#projector`;
  return window.open(
    url,
    'SchoolExamTimerProjector',
    'width=1280,height=760,menubar=no,toolbar=no,location=no,status=no',
  );
}
