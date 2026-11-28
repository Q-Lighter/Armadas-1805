// 4C: saving and resuming a lobby game.
//
// A save is a plain JSON document: the running world, every captain's account
// id, navy, flagship name and ready state, the host, the join code and the
// game clock. It never holds a token, a key or anything the browser is not
// allowed to see, so it can be written to a room's own storage without care.
//
// The world is a graph of Maps, Sets, typed arrays and plain objects, so it is
// walked once on the way out and rebuilt on the way in. Caches that are cheap
// to rebuild (spatial grid, route predictions, notices) are left behind.

import { createSeededRandom } from "./combat.js";
import { settings } from "./settings.js";
import type { NavyId } from "./navies.js";

/** Bumped when the shape below changes in a way an old save cannot follow. */
export const SAVE_VERSION = 1;

export interface SavePlayer {
  accountId: string;
  name: string;
  navy: NavyId;
  flagshipName: string;
  ready: boolean;
}

/** The row shown in "My games". Never carries an account id. */
export interface SavedGameRow {
  code: string;
  /** The viewer's own navy in that game. */
  navy: NavyId | null;
  /** The game clock when it was saved, in game milliseconds. */
  gameMs: number;
  savedAtMs: number;
  /** Whole days left before the save is removed. */
  daysLeft: number;
  players: Array<{ name: string; navy: NavyId | null }>;
  hostName: string;
}

export interface GameSave {
  version: number;
  code: string;
  savedAtMs: number;
  /** The game clock at the save, in game milliseconds. */
  gameMs: number;
  tick: number;
  gameSeconds: number;
  hostAccountId: string;
  players: SavePlayer[];
  /** The world, in the tagged form written by encodeValue(). */
  world: unknown;
}

export type ParsedSave =
  | { ok: true; save: GameSave }
  | { ok: false; reason: string };

const MAP_TAG = "$m";
const SET_TAG = "$s";
const BYTES_TAG = "$u8";
const NUMBER_TAG = "$n";

/** Top-level world fields that are caches, notices or per-connection state. */
const SKIPPED_FIELDS = new Set([
  "spatial",
  "shipIndex",
  "notices",
  "routePredictions",
  "recorder",
  "sessionNotes",
  "botFleets",
  "testScenario",
  "lastManoeuvre",
  "trailSent",
  "npcPlanResults",
]);

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!;
    const b = index + 1 < bytes.length ? bytes[index + 1]! : 0;
    const c = index + 2 < bytes.length ? bytes[index + 2]! : 0;
    out += BASE64[a >> 2];
    out += BASE64[((a & 3) << 4) | (b >> 4)];
    out += index + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)] : "=";
    out += index + 2 < bytes.length ? BASE64[c & 63] : "=";
  }
  return out;
}

function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let byteAt = 0;
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = BASE64.indexOf(char);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[byteAt] = (buffer >> bits) & 0xff;
      byteAt += 1;
    }
  }
  return bytes.slice(0, byteAt);
}

/** Walk one value into a JSON-safe form, keeping Maps, Sets and bytes. */
export function encodeValue(value: unknown, depth = 0, topLevel = false): unknown {
  if (depth > 24) throw new Error("the world is nested too deeply to save");
  if (value === null || value === undefined) return null;
  const kind = typeof value;
  if (kind === "string" || kind === "boolean") return value;
  if (kind === "number") {
    const number = value as number;
    if (Number.isFinite(number)) return number;
    return { [NUMBER_TAG]: Number.isNaN(number) ? "NaN" : number > 0 ? "Infinity" : "-Infinity" };
  }
  if (kind === "function" || kind === "symbol" || kind === "bigint") return undefined;
  if (value instanceof Uint8Array) return { [BYTES_TAG]: bytesToBase64(value) };
  if (Array.isArray(value)) {
    return value.map((item) => {
      const encoded = encodeValue(item, depth + 1);
      return encoded === undefined ? null : encoded;
    });
  }
  if (value instanceof Map) {
    const rows: unknown[][] = [];
    for (const [key, item] of value) {
      const encoded = encodeValue(item, depth + 1);
      if (encoded === undefined) continue;
      rows.push([encodeValue(key, depth + 1), encoded]);
    }
    return { [MAP_TAG]: rows };
  }
  if (value instanceof Set) {
    const items: unknown[] = [];
    for (const item of value) {
      const encoded = encodeValue(item, depth + 1);
      if (encoded !== undefined) items.push(encoded);
    }
    return { [SET_TAG]: items };
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (topLevel && SKIPPED_FIELDS.has(key)) continue;
    const encoded = encodeValue(item, depth + 1);
    if (encoded === undefined) continue;
    out[key] = encoded;
  }
  return out;
}

/** Undo encodeValue(). Unknown tags stay as plain objects rather than throw. */
export function decodeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => decodeValue(item));
  const row = value as Record<string, unknown>;
  if (Array.isArray(row[MAP_TAG])) {
    const map = new Map<unknown, unknown>();
    for (const pair of row[MAP_TAG] as unknown[][]) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      map.set(decodeValue(pair[0]), decodeValue(pair[1]));
    }
    return map;
  }
  if (Array.isArray(row[SET_TAG])) {
    return new Set((row[SET_TAG] as unknown[]).map((item) => decodeValue(item)));
  }
  if (typeof row[BYTES_TAG] === "string") return base64ToBytes(row[BYTES_TAG]);
  if (typeof row[NUMBER_TAG] === "string") {
    if (row[NUMBER_TAG] === "NaN") return Number.NaN;
    return row[NUMBER_TAG] === "Infinity" ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(row)) out[key] = decodeValue(item);
  return out;
}

/** The seed a resumed room uses for gunnery, so two resumes match. */
function resumeSeed(code: string, gameMs: number): number {
  let hash = 2166136261;
  for (const char of `${code}:${Math.floor(gameMs)}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function encodeWorld(world: unknown): unknown {
  return encodeValue(world, 0, true);
}

/** Rebuild a world from a save, or null when the stored world is unusable. */
export function decodeWorld(save: GameSave): Record<string, unknown> | null {
  let world: unknown;
  try {
    world = decodeValue(save.world);
  } catch {
    return null;
  }
  if (!world || typeof world !== "object") return null;
  const rebuilt = world as Record<string, unknown>;
  if (!(rebuilt.playerRecords instanceof Map)) return null;
  if (!(rebuilt.fleets instanceof Map) || !(rebuilt.ports instanceof Map)) return null;
  // Caches and queued messages are rebuilt by the room itself.
  rebuilt.notices = new Map();
  rebuilt.routePredictions = new Map();
  rebuilt.recorder = [];
  rebuilt.sessionNotes = [];
  rebuilt.botFleets = new Map();
  rebuilt.spatial = undefined;
  rebuilt.shipIndex = undefined;
  rebuilt.combatRandom = createSeededRandom(resumeSeed(save.code, save.gameMs));
  return rebuilt;
}

export function makeGameSave(input: {
  code: string;
  hostAccountId: string;
  players: readonly SavePlayer[];
  world: { tick: number; gameMs: number; gameSeconds: number };
  nowMs: number;
}): { save: GameSave; json: string } {
  const save: GameSave = {
    version: SAVE_VERSION,
    code: input.code.toUpperCase(),
    savedAtMs: input.nowMs,
    gameMs: Math.max(0, Math.floor(input.world.gameMs)),
    tick: Math.max(0, Math.floor(input.world.tick)),
    gameSeconds: Math.max(0, input.world.gameSeconds),
    hostAccountId: input.hostAccountId,
    players: input.players.map((player) => ({ ...player })),
    world: encodeWorld(input.world),
  };
  return { save, json: JSON.stringify(save) };
}

function isPlayerRow(value: unknown): value is SavePlayer {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.accountId === "string" && row.accountId.length > 0 &&
    typeof row.name === "string" &&
    typeof row.navy === "string" &&
    typeof row.flagshipName === "string";
}

/**
 * Read a stored save. A damaged save is refused with a plain reason so the
 * room can fall back to the one before it and say why in the Debug log.
 */
export function parseGameSave(raw: unknown): ParsedSave {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "This save is empty." };
  const save = raw as Partial<GameSave>;
  if (typeof save.version !== "number") {
    return { ok: false, reason: "This save has no version." };
  }
  if (save.version > SAVE_VERSION) {
    return { ok: false, reason: "This save was written by a newer game." };
  }
  if (typeof save.code !== "string" || save.code.length === 0) {
    return { ok: false, reason: "This save has no join code." };
  }
  if (typeof save.savedAtMs !== "number" || !Number.isFinite(save.savedAtMs)) {
    return { ok: false, reason: "This save has no save time." };
  }
  if (typeof save.gameMs !== "number" || !Number.isFinite(save.gameMs)) {
    return { ok: false, reason: "This save has no game clock." };
  }
  if (!Array.isArray(save.players) || save.players.length === 0 ||
      !save.players.every(isPlayerRow)) {
    return { ok: false, reason: "This save has no captains." };
  }
  if (!save.world || typeof save.world !== "object") {
    return { ok: false, reason: "This save has no world." };
  }
  return {
    ok: true,
    save: {
      version: save.version,
      code: save.code.toUpperCase(),
      savedAtMs: save.savedAtMs,
      gameMs: Math.max(0, save.gameMs),
      tick: typeof save.tick === "number" ? save.tick : 0,
      gameSeconds: typeof save.gameSeconds === "number" ? save.gameSeconds : 0,
      hostAccountId: typeof save.hostAccountId === "string" ? save.hostAccountId : "",
      players: save.players,
      world: save.world,
    },
  };
}

/** Whole days left before a save with no activity is removed. */
export function savedGameDaysLeft(savedAtMs: number, nowMs: number): number {
  const left = savedAtMs + settings.lobby.savedGameDays * 86_400_000 - nowMs;
  return Math.max(0, Math.ceil(left / 86_400_000));
}

export function savedGameExpired(savedAtMs: number, nowMs: number): boolean {
  return savedGameDaysLeft(savedAtMs, nowMs) <= 0;
}

/** The row one account sees for a save, or null if they were not in it. */
export function savedGameRow(
  save: GameSave,
  accountId: string,
  nowMs: number,
): SavedGameRow | null {
  const me = save.players.find((player) => player.accountId === accountId);
  if (!me) return null;
  const host = save.players.find((player) => player.accountId === save.hostAccountId);
  return {
    code: save.code,
    navy: me.navy,
    gameMs: save.gameMs,
    savedAtMs: save.savedAtMs,
    daysLeft: savedGameDaysLeft(save.savedAtMs, nowMs),
    players: save.players.map((player) => ({ name: player.name, navy: player.navy })),
    hostName: host?.name ?? "",
  };
}

/** "2d 4h" style clock text, for the My games row and the Debug log. */
export function savedClockText(gameMs: number): string {
  const totalMinutes = Math.max(0, Math.floor(gameMs / 60_000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
