// 4C-fix-2: leaving the tab and coming back, with fake timers.
//
// The lifecycle module owns the hidden heartbeat, the resume plan and the
// order in which the page catches up. These tests drive it exactly as a
// browser would: hide, wait a long time, show.

import assert from "node:assert/strict";
import { test } from "node:test";

import { settings } from "@naval/shared/settings";
import { clampFrameStep, MotionTrack } from "@naval/shared/render-motion";
import {
  CATCH_UP_TEXT,
  TabLifecycle,
  heartbeatDue,
  tabReturnPlan,
  type TabLifecycleHooks,
  type TabSocketState,
} from "@naval/shared/tab-lifecycle";

interface Recorder {
  hooks: TabLifecycleHooks;
  heartbeats: number;
  snapshots: number;
  reconnects: number;
  catchUps: string[];
  clearedMotion: number;
  resized: number;
  redraws: number;
  restarts: number;
  rebuilds: number;
}

function recorder(options: {
  socket: TabSocketState;
  takenOver?: boolean;
  contextLost?: boolean;
  slot?: string;
}): Recorder {
  const record: Recorder = {
    heartbeats: 0,
    snapshots: 0,
    reconnects: 0,
    catchUps: [],
    clearedMotion: 0,
    resized: 0,
    redraws: 0,
    restarts: 0,
    rebuilds: 0,
    hooks: {
      now: () => Date.now(),
      socketState: () => options.socket,
      takenOver: () => options.takenOver === true,
      contextLost: () => options.contextLost === true,
      sendHeartbeat: () => {
        record.heartbeats += 1;
      },
      requestSnapshot: () => {
        record.snapshots += 1;
      },
      reconnect: () => {
        record.reconnects += 1;
        return options.slot ?? null;
      },
      showCatchUp: (text) => {
        record.catchUps.push(text);
      },
      clearMotion: () => {
        record.clearedMotion += 1;
      },
      resizeCanvas: () => {
        record.resized += 1;
      },
      redraw: () => {
        record.redraws += 1;
      },
      restartLoop: () => {
        record.restarts += 1;
      },
      rebuildGraphics: () => {
        record.rebuilds += 1;
      },
    },
  };
  return record;
}

test("a hidden tab sends heartbeats for the whole spell, then catches up", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const record = recorder({ socket: "closed", slot: "slot-anne" });
  const lifecycle = new TabLifecycle(record.hooks, { heartbeatMs: 2_000, catchUpMs: 4_000 });

  assert.equal(lifecycle.setHidden(true), null, "hiding has no resume plan");
  assert.equal(lifecycle.hidden, true);
  t.mock.timers.tick(10 * 60_000);
  assert.ok(record.heartbeats >= 300, `10 hidden minutes sent ${record.heartbeats} heartbeats`);
  assert.equal(record.snapshots, 0, "nothing is requested while still hidden");

  const plan = lifecycle.setHidden(false);
  assert.ok(plan, "showing the tab produces a plan");
  assert.equal(plan!.catchUp, true);
  assert.equal(plan!.reconnect, true, "a closed socket reconnects");
  assert.equal(plan!.requestSnapshot, false);
  assert.equal(record.reconnects, 1, "one reconnect");
  assert.equal(lifecycle.slot, "slot-anne", "the stored slot is reused");
  assert.deepEqual(record.catchUps, [CATCH_UP_TEXT], "the page says Catching up…");
  assert.equal(record.clearedMotion, 1, "old interpolation is dropped");
  assert.equal(record.resized, 1, "the canvas is resized");
  assert.equal(record.redraws, 1, "the drawing layer runs again");
  assert.equal(record.restarts, 1, "the drawing loop is running");
  assert.equal(record.rebuilds, 0, "no graphics rebuild without a context loss");
  assert.equal(lifecycle.hidden, false);

  // A full snapshot clears the catch-up state.
  assert.equal(lifecycle.catchingUp, true);
  lifecycle.markFullSnapshot();
  assert.equal(lifecycle.catchingUp, false);
});

test("an open socket asks for a full snapshot instead of reconnecting", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const record = recorder({ socket: "open" });
  const lifecycle = new TabLifecycle(record.hooks, { heartbeatMs: 2_000, catchUpMs: 4_000 });

  lifecycle.setHidden(true);
  t.mock.timers.tick(60_000);
  const plan = lifecycle.setHidden(false)!;
  assert.equal(plan.requestSnapshot, true);
  assert.equal(plan.reconnect, false);
  assert.equal(record.snapshots, 1, "one full snapshot request");
  assert.equal(record.reconnects, 0, "the live socket is kept");
});

test("a lost WebGL context is rebuilt on return", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const record = recorder({ socket: "open", contextLost: true });
  const lifecycle = new TabLifecycle(record.hooks, { heartbeatMs: 2_000, catchUpMs: 4_000 });
  lifecycle.setHidden(true);
  t.mock.timers.tick(5_000);
  lifecycle.setHidden(false);
  assert.equal(record.rebuilds, 1, "textures and graphics are rebuilt");
  assert.equal(record.redraws, 1);
});

test("a tab taken over by another tab does not catch up or reconnect", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const record = recorder({ socket: "closed", takenOver: true });
  const lifecycle = new TabLifecycle(record.hooks);
  lifecycle.setHidden(true);
  t.mock.timers.tick(5_000);
  const plan = lifecycle.setHidden(false)!;
  assert.equal(plan.catchUp, false);
  assert.equal(record.snapshots + record.reconnects + record.redraws + record.restarts, 0);
});

test("the return plan never treats a hidden gap as a reason to jump ships", () => {
  const plan = tabReturnPlan({
    hiddenSeconds: 3_600,
    socket: "open",
    takenOver: false,
    contextLost: false,
  });
  assert.equal(plan.catchUp, true);
  assert.equal(plan.clearMotion, true, "long gaps drop interpolation buffers");
});

test("one frame step is clamped and a long gap cannot throw a ship across the map", () => {
  assert.equal(clampFrameStep(1_000, 1_250, 250), 250);
  assert.equal(clampFrameStep(1_000, 1_016, 250), 16);
  assert.equal(clampFrameStep(1_000, 601_000, settings.client.maxFrameStepMs), 250);
  assert.equal(clampFrameStep(Number.NaN, 10, 250), 0);

  // Dead reckoning is capped at the configured extrapolation, so ten hidden
  // minutes add at most 0.4 s of travel, never a map-length jump.
  const track = new MotionTrack(
    12,
    settings.client.renderExtrapolationMs / 1_000,
    settings.client.renderCorrectionRate,
  );
  track.push(1_000, 0, 0, 0);
  track.push(1_001, 1, 0, 0);
  const sample = track.sample(1_001 + 600)!;
  assert.ok(Number.isFinite(sample.x) && Number.isFinite(sample.y), "no NaN position");
  assert.ok(
    sample.x <= 1 + 0.4 * 1 + 1e-9,
    `moved ${sample.x.toFixed(3)} km after a 10 minute gap`,
  );
});

test("the heartbeat interval is the Draft two seconds", () => {
  assert.equal(settings.network.heartbeatSeconds, 2);
  assert.equal(settings.network.hiddenTabGraceSeconds, 120);
  assert.equal(heartbeatDue(0, 1_999, 2_000), false);
  assert.equal(heartbeatDue(0, 2_000, 2_000), true);
});
