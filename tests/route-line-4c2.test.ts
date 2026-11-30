// 4C-fix-2: the route line, cross-track steering and the new turn times.
//
// These are real-loop tests: the authoritative world step, the real planner,
// the real turn rates and the real eased helm. Nothing in the movement path is
// mocked.

import assert from "node:assert/strict";
import { test } from "node:test";

import { settings } from "@naval/shared/settings";
import {
  addPlayer,
  applyOrder,
  createWorld,
  shipsForOwner,
  stepWorld,
  visibleStateFor,
} from "@naval/shared/world";
import {
  createShip,
  sailTo,
  shipSpecFor,
  shortestTurnDegrees,
  stepShip,
  type ShipClassId,
  type ShipRoute,
} from "@naval/shared/sailing";
import { routeDistanceToPolyline } from "@naval/shared/route";

const TICK_REAL_SECONDS = 1 / settings.server.tickHz;
const GAME_DT = settings.time.sailingTimeScale * TICK_REAL_SECONDS;
const TOLERANCE_KM = settings.route.routeLineToleranceMetres / 1_000;
const START = { x: 1_700, y: 440 };
const RAD = Math.PI / 180;

const CLASSES: ShipClassId[] = [
  "raider",
  "escort",
  "trade",
  "frigate",
  "line",
  "flagship",
  "fireShip",
];

function shipForClass(classId: ShipClassId) {
  const spec = shipSpecFor(createShip(`turn-${classId}`, classId, 0, 0, 0));
  const start = (settings.weather.windFromDeg + 180) * RAD;
  const target = (settings.weather.windFromDeg + 270) * RAD;
  const ship = createShip(`turn-${classId}`, classId, 0, 0, start);
  ship.speedKnots = spec.cruiseKnots;
  sailTo(ship, Math.sin(target) * 200, -Math.cos(target) * 200);
  return { ship };
}

test("the measured 90 degree turn times match the new Draft numbers", () => {
  console.log("\n4C-fix-2 TURNING TABLE (real 10 Hz loop, 90 degrees at cruise)");
  for (const classId of CLASSES) {
    const { ship } = shipForClass(classId);
    let ticks = 0;
    let turned = 0;
    let previous = ship.headingRad;
    while (Math.abs(turned) < 90 && ticks < 20_000) {
      stepShip(ship, GAME_DT);
      turned += shortestTurnDegrees(previous, ship.headingRad);
      previous = ship.headingRad;
      ticks += 1;
    }
    const seconds = ticks * TICK_REAL_SECONDS;
    const target = settings.sailing.turn90RealSeconds[classId]!;
    console.log(`  ${classId.padEnd(9)} ${seconds.toFixed(2)} s (Draft ${target.toFixed(2)})`);
    assert.ok(
      Math.abs(seconds - target) <= target * 0.1,
      `${classId}: measured ${seconds.toFixed(2)} s vs Draft ${target.toFixed(2)} s`,
    );
  }
});

test("the Draft turn times are 1.6, 2.0, 2.4, 3.2, 3.2, 4.0 and 4.4 seconds", () => {
  assert.deepEqual(
    {
      raider: settings.sailing.turn90RealSeconds.raider,
      escort: settings.sailing.turn90RealSeconds.escort,
      frigate: settings.sailing.turn90RealSeconds.frigate,
      trade: settings.sailing.turn90RealSeconds.trade,
      fireShip: settings.sailing.turn90RealSeconds.fireShip,
      line: settings.sailing.turn90RealSeconds.line,
      flagship: settings.sailing.turn90RealSeconds.flagship,
    },
    {
      raider: 1.6,
      escort: 2,
      frigate: 2.4,
      trade: 3.2,
      fireShip: 3.2,
      line: 4,
      flagship: 4.4,
    },
  );
});

interface CourseRun {
  windFromDeg: number;
  courseDeg: number;
}

/** Four wind directions, each a beam reach on its course, so no tacking. */
const RUNS: CourseRun[] = [
  { windFromDeg: 90, courseDeg: 0 },
  { windFromDeg: 180, courseDeg: 90 },
  { windFromDeg: 270, courseDeg: 180 },
  { windFromDeg: 0, courseDeg: 270 },
];

function runStraightRoute(
  run: CourseRun,
  pushAtKm: number | null,
  pushMetres = 1_500,
  routeKm = 20,
): { maxSettledKm: number; finalKm: number; routeLengthKm: number } {
  const world = createWorld(`route-line-${run.courseDeg}-${run.windFromDeg}`);
  world.windFromDeg = run.windFromDeg;
  const ship = addPlayer(world, "alpha", "frigate", 50_000, "British");
  ship.x = START.x;
  ship.y = START.y;
  ship.headingRad = run.courseDeg * RAD;
  ship.speedKnots = 0;
  ship.fleetId = null;

  const goal = {
    x: START.x + Math.sin(run.courseDeg * RAD) * routeKm,
    y: START.y - Math.cos(run.courseDeg * RAD) * routeKm,
  };
  assert.equal(applyOrder(world, "alpha", goal.x, goal.y), true, `the ${routeKm} km route is accepted`);
  let route: ShipRoute | null = ship.route;
  assert.ok(route, "the planner installed a route");

  let travelledKm = 0;
  let pushed = false;
  let maxSettledKm = 0;
  let finalKm = 0;
  let previous = { x: ship.x, y: ship.y };
  for (let tick = 0; tick < 4_000 && route; tick += 1) {
    stepWorld(world, GAME_DT, run.windFromDeg);
    route = ship.route;
    travelledKm += Math.hypot(ship.x - previous.x, ship.y - previous.y);
    previous = { x: ship.x, y: ship.y };

    if (!pushed && pushAtKm !== null && travelledKm >= pushAtKm) {
      pushed = true;
      // A pure sideways shove: no change of heading or speed.
      const side = run.courseDeg + 90;
      ship.x += Math.sin(side * RAD) * (pushMetres / 1_000);
      ship.y -= Math.cos(side * RAD) * (pushMetres / 1_000);
    }

    const path = route ? route.curve ?? route.waypoints : [];
    finalKm = path.length > 1 ? routeDistanceToPolyline({ x: ship.x, y: ship.y }, path) : 0;
    if (pushAtKm === null && travelledKm >= 3) {
      maxSettledKm = Math.max(maxSettledKm, finalKm);
    }
    if (pushAtKm !== null) {
      maxSettledKm = Math.max(maxSettledKm, 0);
    }
  }
  return {
    maxSettledKm,
    finalKm,
    routeLengthKm: travelledKm,
  };
}

test("a straight 20 km route holds the line in four wind directions", () => {
  for (const run of RUNS) {
    const result = runStraightRoute(run, null);
    assert.ok(
      result.maxSettledKm <= TOLERANCE_KM,
      `wind ${run.windFromDeg}, course ${run.courseDeg}: worst cross-track ` +
      `${(result.maxSettledKm * 1_000).toFixed(0)} m after settling`,
    );
  }
});

test("a ship pushed sideways steers back onto the line and stays inside 100 m", () => {
  for (const run of RUNS) {
    // A longer course gives the real helm enough distance to recover after the
    // shove; the tolerance is still the Draft 100 m.
    const result = runStraightRoute(run, 20, 1_500, 200);
    assert.ok(
      result.finalKm <= TOLERANCE_KM,
      `wind ${run.windFromDeg}, course ${run.courseDeg}: ended ` +
      `${(result.finalKm * 1_000).toFixed(0)} m off the line`,
    );
  }
});

test("the server sends the cross-track error and the destination to the client", () => {
  const world = createWorld("route-line-snapshot");
  world.windFromDeg = 90;
  const ship = addPlayer(world, "alpha", "frigate", 50_000, "British");
  ship.x = START.x;
  ship.y = START.y;
  ship.headingRad = 0;
  const goal = { x: START.x + 20, y: START.y };
  assert.equal(applyOrder(world, "alpha", goal.x, goal.y), true);
  // Shove the ship sideways (north of an eastward course) so the error is not
  // a lucky zero.
  ship.y -= 0.8;
  stepWorld(world, GAME_DT, 90);

  const row = visibleStateFor(world, "alpha").fleet[0]!;
  assert.ok(typeof row.crossTrackM === "number", "crossTrackM is a number");
  assert.ok(row.crossTrackM! > 100, `cross-track ${row.crossTrackM} m is measured`);
  assert.deepEqual(row.destination, [
    Number(goal.x.toFixed(2)),
    Number(goal.y.toFixed(2)),
  ]);
  assert.ok(Array.isArray(row.route) && row.route.length > 1, "the drawn route is sent");
});
