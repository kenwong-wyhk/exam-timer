import type { ProjectorSyncPayload } from '../types';

const CHANNEL_NAME = 'school-exam-timer:projector-sync:v1';
const STORAGE_SYNC_KEY = 'school-exam-timer:projector-state:v1';
const RECEIVER_PING_KEY = 'school-exam-timer:projector-receiver-ping:v1';
const RECEIVER_ACTIVE_TTL_MS = 15_000;

interface ProjectorControlMessage {
  type: 'projector-hello';
  sentAtMs: number;
}

function isControlMessage(val: unknown): val is ProjectorControlMessage {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val as Record<string, unknown>).type === 'projector-hello',
  );
}

/**
 * Broadcasts live exam display state to any popped-out Student Projector Display window.
 * Uses BroadcastChannel for instant low-latency updates plus localStorage fallback for `file://` builds.
 * Avoids periodic JSON.stringify + localStorage writes when no projector receiver is active.
 */
export class ProjectorBroadcaster {
  private channel: BroadcastChannel | null = null;
  private lastStorageWrite = 0;
  private lastReceiverSeenMs = 0;

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (event: MessageEvent<unknown>) => {
          if (isControlMessage(event.data)) {
            this.lastReceiverSeenMs = Date.now();
          }
        };
      } catch {
        this.channel = null;
      }
    }
  }

  private hasActiveReceiver(now: number, popupOpenHint: boolean): boolean {
    if (popupOpenHint) return true;
    if (now - this.lastReceiverSeenMs <= RECEIVER_ACTIVE_TTL_MS) return true;
    try {
      const raw = window.localStorage.getItem(RECEIVER_PING_KEY);
      if (raw) {
        const ts = Number(raw);
        if (Number.isFinite(ts) && now - ts <= RECEIVER_ACTIVE_TTL_MS) {
          this.lastReceiverSeenMs = ts;
          return true;
        }
      }
    } catch {
      // Ignore storage access errors
    }
    return false;
  }

  public publish(
    payload: ProjectorSyncPayload,
    forceStorage = false,
    popupOpenHint = false,
  ): void {
    const now = Date.now();
    const receiverActive = this.hasActiveReceiver(now, popupOpenHint);

    if (this.channel && (forceStorage || receiverActive)) {
      try {
        this.channel.postMessage(payload);
      } catch {
        // Ignore channel errors
      }
    }

    if (forceStorage || (receiverActive && now - this.lastStorageWrite >= 900)) {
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

  let channel: BroadcastChannel | null = null;
  if ('BroadcastChannel' in window) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        if (event.data && !isControlMessage(event.data)) {
          emitIfFresh(event.data as ProjectorSyncPayload);
        }
      };
    } catch {
      channel = null;
    }
  }

  const sendPresencePing = () => {
    const now = Date.now();
    if (channel) {
      try {
        channel.postMessage({ type: 'projector-hello', sentAtMs: now } satisfies ProjectorControlMessage);
      } catch {
        // Ignore
      }
    }
    try {
      window.localStorage.setItem(RECEIVER_PING_KEY, String(now));
    } catch {
      // Ignore
    }
  };

  // Announce presence and hydrate immediately from last persisted snapshot
  sendPresencePing();
  readFromStorage();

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

  // Fallback poll every 800ms for offline file:// environments + 5s presence heartbeat
  const pollId = window.setInterval(readFromStorage, 800);
  const pingId = window.setInterval(sendPresencePing, 5000);

  return () => {
    window.clearInterval(pollId);
    window.clearInterval(pingId);
    window.removeEventListener('storage', onStorage);
    try {
      window.localStorage.removeItem(RECEIVER_PING_KEY);
    } catch {
      // Ignore
    }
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
