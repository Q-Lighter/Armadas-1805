// Smooth turning. This is the one helm model used by the live ship, the route
// ghost, the planner and the tests.
//
// Turn rates are per GAME second because stepShip receives game seconds. The
// designer sets the feel in REAL seconds; the 144x clock converts it.

import { settings } from "./settings.js";
import type { ShipClassId } from "./data/ships.js";

const DEG = Math.PI / 180;

/** The target time for a 90 degree turn at cruise, in real seconds. */
export function turn90RealSeconds(classId: ShipClassId): number {
  const table = settings.sailing.turn90RealSeconds;
  return table[classId] ?? table.frigate ?? 3;
}

/**
 * Simulate one 90 degree turn against the same eased helm and return the
 * measured real time. Used to solve the rate below.
 */
function simulatedTurnRealSeconds(maxRateDegPerGameSecond: number, dtGameSeconds: number): number {
  const body: TurningBody = { headingRad: 0, turnRateDegPerSec: 0 };
  let turned = 0;
  let ticks = 0;
  while (turned < 90 - 1e-9 && ticks < 5_000) {
    turned += Math.abs(easeHeading(body, Math.PI / 2, maxRateDegPerGameSecond, dtGameSeconds));
    ticks += 1;
  }
  return ticks * (dtGameSeconds / settings.time.sailingTimeScale);
}

const rateCache = new Map<ShipClassId, number>();

/**
 * The maximum sustained rate, in degrees per game second.
 *
 * The eased helm is stepped, so the continuous formula 90 / ((turn - ease) *
 * scale) does not land on the Draft time. The rate is solved against the same
 * helm loop instead. The ease-in and ease-out still take
 * `angularEaseRealSeconds`.
 */
export function maxTurnRateDegPerGameSecond(classId: ShipClassId): number {
  const cached = rateCache.get(classId);
  if (cached !== undefined) return cached;
  const target = Math.max(
    settings.sailing.angularEaseRealSeconds + 0.1,
    turn90RealSeconds(classId),
  );
  const dt = settings.time.sailingTimeScale / settings.server.tickHz;
  let low = 90 / ((target + 4) * settings.time.sailingTimeScale);
  let high = 90 / (0.25 * settings.time.sailingTimeScale);
  for (let index = 0; index < 24; index += 1) {
    const middle = (low + high) / 2;
    if (simulatedTurnRealSeconds(middle, dt) > target) low = middle;
    else high = middle;
  }
  const rate = (low + high) / 2;
  rateCache.set(classId, rate);
  return rate;
}

/** Angular acceleration in degrees per game second squared. */
export function turnAccelerationDegPerGameSecond2(maxRateDegPerGameSecond: number): number {
  return maxRateDegPerGameSecond /
    Math.max(0.05, settings.sailing.angularEaseRealSeconds * settings.time.sailingTimeScale);
}

export interface TurningBody {
  headingRad: number;
  /** Last applied turn rate, in degrees per game second. */
  turnRateDegPerSec?: number;
}

function shortestDegrees(fromRad: number, toRad: number): number {
  const diff = (((toRad - fromRad) / DEG) % 360 + 540) % 360 - 180;
  return diff;
}

/**
 * Ease the heading towards a target. The rate builds over the ease time, then
 * brakes on a square-root profile as the target nears. No step turns further
 * than the maximum rate allows. Returns the heading change in degrees.
 */
export function easeHeading(
  body: TurningBody,
  targetRad: number,
  maxRateDegPerGameSecond: number,
  dtGameSeconds: number,
): number {
  if (!(dtGameSeconds > 0) || !Number.isFinite(dtGameSeconds)) return 0;
  const error = shortestDegrees(body.headingRad, targetRad);
  if (Math.abs(error) <= settings.sailing.turnArrivalDeg) {
    body.headingRad = targetRad;
    body.turnRateDegPerSec = 0;
    return error;
  }
  if (!(maxRateDegPerGameSecond > 0)) {
    body.turnRateDegPerSec = 0;
    return 0;
  }

  // Advance in short internal steps so the result does not depend on the
  // caller's tick length (the server steps 14.4 game seconds at a time). Once
  // the helm is already on its heading the rate barely changes, so a longer
  // internal step is enough and keeps a predicted path cheap.
  const substep = Math.abs(error) > 2 ? 0.1 : 0.5;
  const steps = Math.max(1, Math.ceil(dtGameSeconds / substep));
  const stepSeconds = dtGameSeconds / steps;
  const accel = turnAccelerationDegPerGameSecond2(maxRateDegPerGameSecond);
  let changed = 0;
  for (let step = 0; step < steps; step += 1) {
    const remaining = shortestDegrees(body.headingRad, targetRad);
    if (Math.abs(remaining) <= settings.sailing.turnArrivalDeg) {
      const snap = remaining;
      body.headingRad = targetRad;
      body.turnRateDegPerSec = 0;
      changed += snap;
      break;
    }
    const current = body.turnRateDegPerSec ?? 0;
    const rateStep = accel * stepSeconds;
    // Brake early enough to stop on the target: v = sqrt(2 a s).
    const wantedMagnitude = Math.min(
      maxRateDegPerGameSecond,
      Math.sqrt(2 * accel * Math.abs(remaining)),
    );
    const wanted = Math.sign(remaining) * wantedMagnitude;
    const nextRate = current + Math.max(-rateStep, Math.min(rateStep, wanted - current));
    // Land on the target rather than overshooting; with the short internal
    // step this cuts off at most a fraction of a degree.
    let change = nextRate * stepSeconds;
    if (Math.abs(change) > Math.abs(remaining)) {
      change = remaining;
      body.headingRad = targetRad;
      body.turnRateDegPerSec = 0;
    } else {
      body.headingRad += change * DEG;
      body.turnRateDegPerSec = nextRate;
    }
    changed += change;
  }
  return changed;
}

/** The visible 90 degree time for a class, including the ease. */
export function turn90RealSecondsForRate(maxRateDegPerGameSecond: number): number {
  if (!(maxRateDegPerGameSecond > 0)) return Infinity;
  return 90 / maxRateDegPerGameSecond / settings.time.sailingTimeScale +
    settings.sailing.angularEaseRealSeconds;
}
