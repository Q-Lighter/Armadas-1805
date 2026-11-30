// 4C-fix-2: what happens to a game page when the browser hides its tab.
//
// A hidden tab stops drawing and throttles timers. The socket may be closed by
// the device, the WebGL context may be lost, and the frame loop resumes with
// one very long gap. This module owns the one rule that matters on return:
// ask the server for a full snapshot, throw away the drawn motion, redraw and
// restart the loop. The client supplies the hooks; tests drive it with fake
// timers.

import { settings } from "./settings.js";

export type TabSocketState = "open" | "connecting" | "closed";

export const CATCH_UP_TEXT = "Catching up…";

export interface TabReturnPlan {
  /** Show "Catching up…" instead of the stale or blank frame. */
  catchUp: boolean;
  /** Ask the server for a full state snapshot. */
  requestSnapshot: boolean;
  /** Open a new socket with the stored login and slot. */
  reconnect: boolean;
  /** The WebGL context was lost while away; rebuild textures and graphics. */
  rebuildGraphics: boolean;
  /** Drop every interpolation buffer. */
  clearMotion: boolean;
  /** Resize the canvas to the visible viewport again. */
  resizeCanvas: boolean;
  /** The drawing loop must be running again. */
  restartLoop: boolean;
  /** Real time the page was hidden, in seconds. */
  hiddenSeconds: number;
}

export interface TabReturnInput {
  hiddenSeconds: number;
  socket: TabSocketState;
  takenOver: boolean;
  contextLost: boolean;
}

/**
 * The return plan for a page that just became visible. A page taken over by
 * another tab stays where it is: it is not this tab's game any more.
 */
export function tabReturnPlan(input: TabReturnInput): TabReturnPlan {
  if (input.takenOver) {
    return {
      catchUp: false,
      requestSnapshot: false,
      reconnect: false,
      rebuildGraphics: false,
      clearMotion: false,
      resizeCanvas: false,
      restartLoop: false,
      hiddenSeconds: input.hiddenSeconds,
    };
  }
  return {
    catchUp: true,
    requestSnapshot: input.socket === "open",
    reconnect: input.socket !== "open",
    rebuildGraphics: input.contextLost,
    clearMotion: true,
    resizeCanvas: true,
    restartLoop: true,
    hiddenSeconds: input.hiddenSeconds,
  };
}

/** True when the hidden page should send another keepalive heartbeat. */
export function heartbeatDue(
  lastHeartbeatMs: number,
  nowMs: number,
  heartbeatMs: number = settings.network.heartbeatSeconds * 1_000,
): boolean {
  if (!(heartbeatMs > 0)) return false;
  return nowMs - lastHeartbeatMs >= heartbeatMs;
}

/** Hooks the game page supplies. The module owns the timers and the order. */
export interface TabLifecycleHooks {
  now: () => number;
  socketState: () => TabSocketState;
  takenOver: () => boolean;
  contextLost: () => boolean;
  sendHeartbeat: () => void;
  requestSnapshot: () => void;
  /** Returns the stored slot id it reconnected to, or null. */
  reconnect: () => string | null;
  showCatchUp: (text: string) => void;
  clearMotion: () => void;
  resizeCanvas: () => void;
  redraw: () => void;
  restartLoop: () => void;
  rebuildGraphics: () => void;
}

export interface TabLifecycleTiming {
  heartbeatMs?: number;
  catchUpMs?: number;
}

type TimerHandle = unknown;
interface TimerApi {
  setInterval: (callback: () => void, ms: number) => TimerHandle;
  clearInterval: (handle: TimerHandle) => void;
  setTimeout: (callback: () => void, ms: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
}

// shared/ has no browser or Node types. The page provides the real timers;
// a fake-timer test replaces the same globals.
function timers(): TimerApi {
  return globalThis as unknown as TimerApi;
}

export class TabLifecycle {
  private hiddenSinceMs: number | null = null;
  private heartbeatTimer: TimerHandle | null = null;
  private catchUpTimer: TimerHandle | null = null;
  private lastPlan: TabReturnPlan | null = null;
  private heartbeatCount = 0;
  private resumeCount = 0;
  private reconnectedSlot: string | null = null;
  private readonly heartbeatMs: number;
  private readonly catchUpMs: number;

  constructor(
    private readonly hooks: TabLifecycleHooks,
    timing: TabLifecycleTiming = {},
  ) {
    this.heartbeatMs = timing.heartbeatMs ?? settings.network.heartbeatSeconds * 1_000;
    this.catchUpMs = timing.catchUpMs ?? settings.client.catchUpNoticeMs;
  }

  get heartbeats(): number {
    return this.heartbeatCount;
  }

  get resumes(): number {
    return this.resumeCount;
  }

  get catchingUp(): boolean {
    return this.catchUpTimer !== null;
  }

  get plan(): TabReturnPlan | null {
    return this.lastPlan;
  }

  /** The slot the last automatic reconnect went back to. */
  get slot(): string | null {
    return this.reconnectedSlot;
  }

  /** True while the page is hidden. */
  get hidden(): boolean {
    return this.hiddenSinceMs !== null;
  }

  /**
   * Handle a visibility change. Returns the plan when the page became
   * visible, or null when it became hidden.
   */
  setHidden(hidden: boolean): TabReturnPlan | null {
    if (hidden) {
      if (this.hiddenSinceMs === null) this.hiddenSinceMs = this.hooks.now();
      this.startHeartbeat();
      return null;
    }
    const hiddenSince = this.hiddenSinceMs;
    this.stopHeartbeat();
    if (hiddenSince === null) return null;
    this.hiddenSinceMs = null;
    const hiddenSeconds = Math.max(0, this.hooks.now() - hiddenSince) / 1_000;
    const plan = tabReturnPlan({
      hiddenSeconds,
      socket: this.hooks.socketState(),
      takenOver: this.hooks.takenOver(),
      contextLost: this.hooks.contextLost(),
    });
    this.lastPlan = plan;
    if (!plan.catchUp) return plan;

    this.resumeCount += 1;
    // Order matters: stop trusting the old drawn frame, resize, rebuild if
    // the context was lost, draw the chart and ships again, then restart.
    if (plan.clearMotion) this.hooks.clearMotion();
    if (plan.resizeCanvas) this.hooks.resizeCanvas();
    if (plan.rebuildGraphics) this.hooks.rebuildGraphics();
    this.hooks.redraw();
    this.hooks.restartLoop();
    this.hooks.showCatchUp(CATCH_UP_TEXT);
    if (plan.requestSnapshot) {
      this.hooks.requestSnapshot();
    } else if (plan.reconnect) {
      this.reconnectedSlot = this.hooks.reconnect();
    }
    this.armCatchUpTimeout();
    return plan;
  }

  /** A full snapshot arrived; the catch-up message has done its job. */
  markFullSnapshot(): void {
    if (this.catchUpTimer !== null) {
      timers().clearTimeout(this.catchUpTimer);
      this.catchUpTimer = null;
    }
  }

  dispose(): void {
    this.stopHeartbeat();
    this.markFullSnapshot();
    this.hiddenSinceMs = null;
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer !== null) return;
    // One heartbeat per timer tick. A hidden tab may throttle the timer, which
    // is exactly why the server allows settings.network.hiddenTabGraceSeconds
    // of silence before it calls the player away.
    this.heartbeatTimer = timers().setInterval(() => {
      this.heartbeatCount += 1;
      this.hooks.sendHeartbeat();
    }, this.heartbeatMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer === null) return;
    timers().clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private armCatchUpTimeout(): void {
    if (this.catchUpTimer !== null) timers().clearTimeout(this.catchUpTimer);
    this.catchUpTimer = timers().setTimeout(() => {
      this.catchUpTimer = null;
    }, this.catchUpMs);
  }
}
