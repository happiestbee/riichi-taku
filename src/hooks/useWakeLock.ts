import { useCallback, useEffect, useRef, useState } from 'react';

export const KEEP_AWAKE_STORAGE_KEY = 'riichi_taku_keep_awake_v1';

export interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
  removeEventListener?(type: 'release', listener: () => void): void;
}

export interface WakeLockNavigatorLike {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

export interface WakeLockState {
  enabled: boolean;
  active: boolean;
  supported: boolean;
  waitingForGesture: boolean;
}

export interface WakeLockController extends WakeLockState {
  toggle: () => void;
  setEnabled: (next: boolean) => void;
}

export interface WakeLockManagerEnv {
  navigator?: WakeLockNavigatorLike | null;
  document?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null;
  window?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

type StateListener = (state: WakeLockState) => void;

export function isWakeLockSupported(nav?: WakeLockNavigatorLike | null): boolean {
  const target = nav !== undefined ? nav : (typeof navigator !== 'undefined' ? (navigator as WakeLockNavigatorLike) : null);
  return Boolean(target?.wakeLock && typeof target.wakeLock.request === 'function');
}

/**
 * Pure Screen Wake Lock controller ("In-Game Mode").
 *
 * - Persists user preference in `localStorage`.
 * - Acquires `navigator.wakeLock.request('screen')` directly on user toggle (required on iOS Safari).
 * - Automatically re-acquires the wake lock when returning to the tab (`visibilitychange` -> `visible`).
 * - Falls back to acquiring on the next pointer/key gesture if a cold-start restore was blocked by browser policy.
 */
export class WakeLockManager {
  private readonly nav: WakeLockNavigatorLike | null;
  private readonly doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null;
  private readonly win: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;

  private sentinel: WakeLockSentinelLike | null = null;
  private releaseHandler: (() => void) | null = null;
  private enabled = false;
  private active = false;
  private waitingForGesture = false;
  private acquiring = false;
  private destroyed = false;
  private listeners = new Set<StateListener>();
  private gestureBound = false;

  private readonly onVisibilityChange = () => {
    if (this.destroyed) return;
    if (this.doc?.visibilityState === 'visible' && this.enabled && !this.active) {
      void this.acquire();
    }
  };

  private readonly onGestureRetry = () => {
    this.unbindGestureRetry();
    if (this.destroyed || !this.enabled || this.active) return;
    void this.acquire();
  };

  constructor(env: WakeLockManagerEnv = {}) {
    this.nav =
      env.navigator !== undefined
        ? env.navigator
        : typeof navigator !== 'undefined'
          ? (navigator as WakeLockNavigatorLike)
          : null;
    this.doc =
      env.document !== undefined
        ? env.document
        : typeof document !== 'undefined'
          ? document
          : null;
    this.win =
      env.window !== undefined
        ? env.window
        : typeof window !== 'undefined'
          ? window
          : null;
    this.storage =
      env.storage !== undefined
        ? env.storage
        : (() => {
            try {
              return typeof localStorage !== 'undefined' ? localStorage : null;
            } catch {
              return null;
            }
          })();

    try {
      this.enabled = this.storage?.getItem(KEEP_AWAKE_STORAGE_KEY) === '1';
    } catch {
      this.enabled = false;
    }

    this.doc?.addEventListener('visibilitychange', this.onVisibilityChange);

    if (this.enabled && this.supported) {
      void this.acquire();
    }
  }

  get supported(): boolean {
    return isWakeLockSupported(this.nav);
  }

  getState(): WakeLockState {
    return {
      enabled: this.enabled,
      active: this.active,
      supported: this.supported,
      waitingForGesture: this.waitingForGesture,
    };
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const state = this.getState();
    for (const l of this.listeners) l(state);
  }

  private bindGestureRetry(): void {
    if (this.gestureBound || !this.win) return;
    this.gestureBound = true;
    this.win.addEventListener('pointerdown', this.onGestureRetry, { passive: true });
    this.win.addEventListener('keydown', this.onGestureRetry, { passive: true });
  }

  private unbindGestureRetry(): void {
    if (!this.gestureBound || !this.win) return;
    this.gestureBound = false;
    this.win.removeEventListener('pointerdown', this.onGestureRetry);
    this.win.removeEventListener('keydown', this.onGestureRetry);
  }

  private detachSentinel(): void {
    if (this.sentinel && this.releaseHandler) {
      try {
        this.sentinel.removeEventListener?.('release', this.releaseHandler);
      } catch {
        // ignore
      }
    }
    this.releaseHandler = null;
    this.sentinel = null;
  }

  async acquire(): Promise<boolean> {
    if (this.destroyed || !this.enabled || !this.supported || !this.nav?.wakeLock) {
      return false;
    }
    if (this.doc && this.doc.visibilityState === 'hidden') {
      return false;
    }
    if (this.sentinel && !this.sentinel.released) {
      this.active = true;
      this.waitingForGesture = false;
      this.emit();
      return true;
    }
    if (this.acquiring) return false;

    this.acquiring = true;
    try {
      const sentinel = await this.nav.wakeLock.request('screen');
      if (this.destroyed || !this.enabled) {
        try {
          await sentinel.release();
        } catch {
          // ignore
        }
        return false;
      }

      this.detachSentinel();
      this.sentinel = sentinel;
      this.active = !sentinel.released;
      this.waitingForGesture = false;
      this.unbindGestureRetry();

      const onRelease = () => {
        if (this.sentinel === sentinel) {
          this.detachSentinel();
          this.active = false;
          if (this.enabled && !this.destroyed) {
            if (!this.doc || this.doc.visibilityState === 'visible') {
              this.waitingForGesture = true;
              this.bindGestureRetry();
            }
          }
          this.emit();
        }
      };
      this.releaseHandler = onRelease;
      sentinel.addEventListener?.('release', onRelease);

      this.emit();
      return true;
    } catch {
      this.active = false;
      if (this.enabled && !this.destroyed) {
        this.waitingForGesture = true;
        this.bindGestureRetry();
      }
      this.emit();
      return false;
    } finally {
      this.acquiring = false;
    }
  }

  async release(): Promise<void> {
    this.unbindGestureRetry();
    this.waitingForGesture = false;
    const current = this.sentinel;
    this.detachSentinel();
    this.active = false;
    this.emit();
    if (current && !current.released) {
      try {
        await current.release();
      } catch {
        // ignore release errors
      }
    }
  }

  setEnabled(next: boolean): void {
    this.enabled = next;
    try {
      this.storage?.setItem(KEEP_AWAKE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }

    if (!next) {
      void this.release();
      return;
    }

    this.emit();
    if (this.supported) {
      // Trigger directly inside the user click handler for iOS Safari activation rules
      void this.acquire();
    }
  }

  toggle(): void {
    this.setEnabled(!this.enabled);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.unbindGestureRetry();
    const current = this.sentinel;
    this.detachSentinel();
    this.active = false;
    if (current && !current.released) {
      void current.release().catch(() => {});
    }
  }
}

export function useWakeLock(): WakeLockController {
  const managerRef = useRef<WakeLockManager | null>(null);
  if (managerRef.current === null) {
    managerRef.current = new WakeLockManager();
  }

  const [state, setState] = useState<WakeLockState>(() => managerRef.current!.getState());

  useEffect(() => {
    const mgr = managerRef.current ?? new WakeLockManager();
    managerRef.current = mgr;
    const unsub = mgr.subscribe(setState);
    return () => {
      unsub();
      mgr.destroy();
      managerRef.current = null;
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    managerRef.current?.setEnabled(next);
  }, []);

  const toggle = useCallback(() => {
    managerRef.current?.toggle();
  }, []);

  return {
    ...state,
    toggle,
    setEnabled,
  };
}
