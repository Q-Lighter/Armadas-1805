// 4C: saving and resuming lobby games.
//
// The real GameRoom runs against an in-memory stand-in for its Durable Object
// storage, so a second room instance sees exactly what the first one wrote.

import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { settings } from "@naval/shared/settings";
import type { World } from "@naval/shared/world";

const NativeResponse = globalThis.Response;

const ANNE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const CAROL = "33333333-3333-4333-8333-333333333333";

const names = new Map<string, string>([
  [ANNE, "Captain Anne"],
  [BOB, "Captain Bob"],
  [CAROL, "Captain Carol"],
]);

function jsonResponse(body: unknown, status = 200): Response {
  return new NativeResponse(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

class FakeServerSocket {
  listeners = new Map<string, Array<(event: { data?: unknown }) => void>>();
  sent: Array<string | Uint8Array> = [];
  closed: { code?: number; reason?: string } | null = null;
  accept() {}
  addEventListener(type: string, callback: (event: { data?: unknown }) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(callback);
    this.listeners.set(type, list);
  }
  send(data: string | Uint8Array) { this.sent.push(data); }
  close(code?: number, reason?: string) {
    if (this.closed) return;
    this.closed = { code, reason };
    for (const callback of this.listeners.get("close") ?? []) callback({});
  }
  message(data: unknown) {
    for (const callback of this.listeners.get("message") ?? []) callback({ data });
  }
  messages(): Array<Record<string, unknown>> {
    return this.sent.flatMap((raw) => {
      if (typeof raw !== "string") return [];
      try {
        const parsed = JSON.parse(raw) as unknown;
        return parsed && typeof parsed === "object" ? [parsed as Record<string, unknown>] : [];
      } catch {
        return [];
      }
    });
  }
  all(type: string): Array<Record<string, unknown>> {
    return this.messages().filter((row) => row.t === type);
  }
  last(type: string): Record<string, unknown> | null {
    return [...this.messages()].reverse().find((row) => row.t === type) ?? null;
  }
}

class FakePair {
  0: { target: FakeServerSocket | null };
  1: FakeServerSocket;
  constructor() {
    this[0] = { target: null };
    this[1] = new FakeServerSocket();
    (globalThis as { __lastPair?: FakePair }).__lastPair = this;
  }
}

class FakeResponse {
  status: number;
  statusText = "";
  body: unknown;
  webSocket: unknown;
  constructor(body: unknown, init: { status?: number; webSocket?: unknown; statusText?: string } = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.webSocket = init.webSocket;
    this.statusText = init.statusText ?? "";
  }
  static json(body: unknown, init: { status?: number } = {}) {
    return new FakeResponse(JSON.stringify(body), init);
  }
  async json() { return JSON.parse(String(this.body)); }
}

interface Room {
  fetch(request: Request): Promise<Response>;
  world: World;
  tick(): void;
}

class FakeStorage {
  values = new Map<string, unknown>();
  alarmAt: number | null = null;
  writes = 0;
  async get<T>(key: string): Promise<T | undefined> {
    return this.values.get(key) as T | undefined;
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.writes += 1;
    this.values.set(key, value);
  }
  async delete(key: string): Promise<boolean> {
    return this.values.delete(key);
  }
  async setAlarm(at: number): Promise<void> {
    this.alarmAt = at;
  }
  keys(prefix: string): string[] {
    return [...this.values.keys()].filter((key) => key.startsWith(prefix)).sort();
  }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await new Promise((done) => setTimeout(done, 5));
  }
}

interface Harness {
  room: Room;
  storage: FakeStorage;
  createLobby(code: string): Promise<void>;
  connect(code: string, userId: string, username: string): Promise<FakeServerSocket>;
  open(code: string, accountId: string): Promise<{ ok: boolean; error?: string; text?: string }>;
  restart(): Promise<Harness>;
  advance(ms: number): void;
  restore(): void;
}

let projectCounter = 0;
async function roomHarness(storage = new FakeStorage(), env = {}): Promise<Harness> {
  projectCounter += 1;
  const projectUrl = `https://save-${projectCounter}.test`;
  const issuer = `${projectUrl}/auth/v1`;
  const pair = await generateKeyPair("ES256");
  const publicJwk = await exportJWK(pair.publicKey);
  publicJwk.kid = "save-key";
  const jwks = { keys: [publicJwk] };
  const tokenFor = (userId: string, username: string) => new SignJWT({
    user_metadata: { username },
  })
    .setProtectedHeader({ alg: "ES256", kid: "save-key" })
    .setSubject(userId)
    .setIssuer(issuer)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(pair.privateKey);

  const originalFetch = globalThis.fetch;
  const originalResponse = globalThis.Response;
  const originalPair = (globalThis as { WebSocketPair?: unknown }).WebSocketPair;
  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;
  const originalNow = Date.now;
  globalThis.setInterval = (() => 1) as unknown as typeof setInterval;
  globalThis.clearInterval = (() => {}) as typeof clearInterval;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    if (url.endsWith("/.well-known/jwks.json")) return jsonResponse(jwks);
    if (url.includes("/rest/v1/profiles?")) {
      const id = decodeURIComponent(/id=eq\.([^&]+)/.exec(url)?.[1] ?? "");
      const display = names.get(id);
      return display
        ? jsonResponse([{ id, username: display.split(" ").at(-1)?.toLowerCase(), display_name: display }])
        : jsonResponse([], 200);
    }
    return jsonResponse({}, 404);
  }) as typeof fetch;
  globalThis.Response = FakeResponse as unknown as typeof Response;
  (globalThis as { WebSocketPair?: unknown }).WebSocketPair = FakePair;

  const realNow = Date.now();
  let offset = 0;
  Date.now = () => realNow + offset;

  const { GameRoom } = await import(
    pathToFileURL(resolve("server/dist/gameRoom.js")).href
  ) as { GameRoom: new (state?: unknown, env?: unknown) => Room };

  const roomEnv = {
    SUPABASE_URL: projectUrl,
    SUPABASE_PUBLISHABLE_KEY: "publishable",
    SUPABASE_SECRET_KEY: "secret",
    ...env,
  };
  let ready = Promise.resolve();
  const state = {
    storage,
    blockConcurrencyWhile(callback: () => Promise<unknown>) {
      ready = Promise.resolve(callback()).then(() => undefined);
    },
  };
  let room = new GameRoom(state, roomEnv);
  await ready;

  async function createLobby(code: string) {
    const response = await room.fetch(new Request("https://room.internal/lobby-create", {
      method: "POST",
      headers: { "x-admin-key": "secret" },
      body: JSON.stringify({ code, hostId: ANNE, hostName: "Captain Anne" }),
    }));
    assert.equal(response.status, 200, "lobby was created");
  }

  async function connect(code: string, userId: string, username: string) {
    const response = await room.fetch(new Request(
      `https://game.test/ws?room=${code}`,
      { headers: { Upgrade: "websocket" } },
    ));
    assert.equal(response.status, 101);
    const socket = (globalThis as unknown as { __lastPair: FakePair }).__lastPair[1];
    socket.message(JSON.stringify({ t: "auth", token: await tokenFor(userId, username) }));
    await settle();
    return socket;
  }

  async function open(code: string, accountId: string) {
    const response = await room.fetch(new Request("https://room.internal/saved/open", {
      method: "POST",
      headers: { "x-admin-key": "secret" },
      body: JSON.stringify({ code, accountId }),
    }));
    return await response.json() as { ok: boolean; error?: string; text?: string };
  }

  const harness: Harness = {
    get room() { return room; },
    set room(next: Room) { room = next; },
    storage,
    createLobby,
    connect,
    open,
    advance: (ms) => { offset += ms; },
    restart: async () => {
      // The same storage, a fresh object: what a Durable Object restart sees.
      let nextReady = Promise.resolve();
      const nextState = {
        storage,
        blockConcurrencyWhile(callback: () => Promise<unknown>) {
          nextReady = Promise.resolve(callback()).then(() => undefined);
        },
      };
      room = new GameRoom(nextState, roomEnv);
      await nextReady;
      return harness;
    },
    restore() {
      globalThis.fetch = originalFetch;
      globalThis.Response = originalResponse;
      (globalThis as { WebSocketPair?: unknown }).WebSocketPair = originalPair;
      globalThis.setInterval = originalSetInterval;
      globalThis.clearInterval = originalClearInterval;
      Date.now = originalNow;
    },
  };
  return harness;
}

async function startGame(harness: Harness, code: string, captains: Array<{
  socket: FakeServerSocket;
  navy: string;
  flagship: string;
}>): Promise<void> {
  for (const captain of captains) {
    captain.socket.message(JSON.stringify({ t: "lobbyNavy", navy: captain.navy }));
    captain.socket.message(JSON.stringify({ t: "lobbyFlagship", name: captain.flagship }));
    captain.socket.message(JSON.stringify({ t: "lobbyReady", ready: true }));
  }
  await settle();
  captains[0]!.socket.message(JSON.stringify({ t: "lobbyStart", id: "start" }));
  await settle();
  assert.equal(harness.room.world.players.size, captains.length, "every captain is in the game");
}

function lobbyOf(socket: FakeServerSocket): Record<string, any> {
  const row = socket.last("lobby") as { lobby?: Record<string, any> } | null;
  assert.ok(row?.lobby, "a lobby snapshot arrived");
  return row.lobby;
}

/** Read the newest save straight out of storage, as the Debug log would. */
async function latestSaveJson(storage: FakeStorage): Promise<{
  manifest: { gen: number; chunks: number; bytes: number; savedAtMs: number };
  save: Record<string, any>;
} | null> {
  const manifest = await storage.get<{ gen: number; chunks: number; bytes: number; savedAtMs: number }>(
    "save:latest",
  );
  if (!manifest) return null;
  let json = "";
  for (let index = 0; index < manifest.chunks; index += 1) {
    json += await storage.get<string>(`save:g${manifest.gen}:${index}`) ?? "";
  }
  return { manifest, save: JSON.parse(json) as Record<string, any> };
}

test("a running lobby game autosaves once a real minute and keeps two saves", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await startGame(harness, "ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    assert.equal(harness.storage.keys("save:").length, 0, "starting a game alone writes nothing");

    // Just short of the minute: no save yet.
    harness.advance(settings.lobby.autosaveSeconds * 1_000 - 500);
    harness.room.tick();
    await settle();
    assert.equal(await harness.storage.get("save:latest"), undefined);

    harness.advance(1_000);
    harness.room.tick();
    await settle();
    const first = await latestSaveJson(harness.storage);
    assert.ok(first, "the first autosave is stored");
    assert.equal(first.save.code, "ABCDE");
    assert.equal(first.save.players.length, 2, "both captains are in the save");
    assert.equal(first.save.players[0].accountId, ANNE);
    assert.equal(first.save.world !== undefined, true, "the world travels with the save");

    // The host saves again: the newest save becomes the previous one.
    harness.advance(2_000);
    anne.message(JSON.stringify({ t: "gameSaveNow", id: "save" }));
    await settle();
    const status = anne.last("saveStatus") as { ok: boolean; text: string } | null;
    assert.equal(status?.ok, true, "the host's Save now is accepted");
    assert.match(String(status?.text), /Saved at .* KB|Saved at .* B/);

    const latest = await harness.storage.get<{ gen: number; chunks: number }>("save:latest");
    const previous = await harness.storage.get<{ gen: number; chunks: number }>("save:previous");
    assert.ok(latest && previous, "two saves are kept");
    assert.notEqual(latest!.gen, previous!.gen, "the two saves are different generations");
    const older = await harness.storage.get<string>(`save:g${previous!.gen}:0`);
    assert.ok(older, "the previous save's first piece is still stored");
  } finally {
    harness.restore();
  }
});

test("only the host may save, and a test or dev room is never saved", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await startGame(harness, "ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    bob.message(JSON.stringify({ t: "gameSaveNow", id: "bob-save" }));
    await settle();
    const refused = bob.messages().find((row) => row.id === "bob-save");
    assert.equal(refused?.ok, false);
    assert.equal(refused?.text, "Only the host can save the game.");
    assert.equal(await harness.storage.get("save:latest"), undefined);

    anne.message(JSON.stringify({ t: "gameSaveInfo", id: "info" }));
    await settle();
    const info = anne.last("saveInfo") as { text: string } | null;
    assert.equal(info?.text, "No save yet.");

    // A dev room has no lobby behind it, so nothing is ever written.
    const response = await harness.room.fetch(new Request(
      "https://game.test/ws?room=dev-4c&player=anne",
      { headers: { Upgrade: "websocket" } },
    ));
    assert.equal(response.status, 101);
    const devSocket = (globalThis as unknown as { __lastPair: FakePair }).__lastPair[1];
    devSocket.message(JSON.stringify({ t: "gameSaveNow", id: "dev-save" }));
    await settle();
    const devRefused = devSocket.messages().find((row) => row.id === "dev-save");
    assert.equal(devRefused?.ok, false);
    assert.match(String(devRefused?.text), /not saved/);
    harness.advance(settings.lobby.autosaveSeconds * 3_000);
    harness.room.tick();
    await settle();
    assert.equal(await harness.storage.get("save:latest"), undefined, "a dev room never saves");
  } finally {
    harness.restore();
  }
});

test("returning to the lobby saves the game first", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await startGame(harness, "ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    assert.equal(await harness.storage.get("save:latest"), undefined);

    anne.message(JSON.stringify({ t: "returnToLobby", id: "ask" }));
    await settle();
    bob.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    assert.ok(bob.last("returnedToLobby"), "everyone is back in the lobby");

    const saved = await latestSaveJson(harness.storage);
    assert.ok(saved, "the game was saved before its world was discarded");
    assert.equal(saved!.save.players.length, 2);
    assert.equal(saved!.save.players[1].flagshipName, "Soleil");
    assert.ok(saved!.save.gameMs >= 0, "the game clock is stored");
    assert.equal(harness.room.world.playerRecords.size, 0, "the world itself was discarded");
  } finally {
    harness.restore();
  }
});

test("resuming restores ships, ports, the clock and every captain's slot", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await startGame(harness, "ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    // Give the world some history: a few ticks move the clock.
    for (let index = 0; index < 25; index += 1) harness.room.tick();
    const before = harness.room.world;
    const shipsBefore = [...before.fleets.entries()].map(([owner, ships]) =>
      ships.map((ship) => ({ id: ship.id, x: ship.x, y: ship.y, hull: ship.damage.hull }))
    );
    const gameMsBefore = before.gameMs;
    const portIds = [...before.ports.keys()].sort();

    anne.message(JSON.stringify({ t: "gameSaveNow", id: "save" }));
    await settle();
    assert.equal((anne.last("saveStatus") as { ok: boolean }).ok, true);

    // A restart uses the stored lobby and the stored save.
    const second = await harness.restart();
    const opened = await second.open("ABCDE", BOB);
    assert.equal(opened.ok, true, opened.error);
    assert.match(String(opened.text), /Saved/);

    const anne2 = await second.connect("ABCDE", ANNE, "anne");
    const bob2 = await second.connect("ABCDE", BOB, "bob");
    const lobby = lobbyOf(anne2);
    assert.equal(lobby.code, "ABCDE");
    assert.ok(lobby.saved, "the lobby is marked as a saved game");
    assert.equal(lobby.players.length, 2, "both original captains have a slot");
    assert.deepEqual(
      lobby.players.map((player: { navy: string }) => player.navy),
      ["British", "French"],
      "every captain keeps their navy",
    );
    assert.deepEqual(
      lobby.players.map((player: { flagshipName: string }) => player.flagshipName),
      ["Victory", "Soleil"],
      "every captain keeps their flagship name",
    );
    assert.equal(lobby.players.every((player: { present: boolean }) => player.present), true);
    assert.equal(lobby.startReason, "Every player must be ready.");

    // A saved game keeps navies locked and says so.
    anne2.message(JSON.stringify({ t: "lobbyNavy", navy: "Dutch" }));
    await settle();
    const locked = lobbyOf(anne2);
    assert.deepEqual(
      locked.players.map((player: { navy: string }) => player.navy),
      ["British", "French"],
    );

    anne2.message(JSON.stringify({ t: "lobbyReady", ready: true }));
    bob2.message(JSON.stringify({ t: "lobbyReady", ready: true }));
    await settle();
    anne2.message(JSON.stringify({ t: "lobbyStart", id: "resume" }));
    await settle();

    const world = second.room.world;
    assert.equal(world.playerRecords.size, 2);
    assert.equal(world.gameMs >= gameMsBefore, true, "the clock continues from the save");
    assert.deepEqual([...world.ports.keys()].sort(), portIds, "every port is back");
    const shipsAfter = [...world.fleets.entries()].map(([owner, ships]) =>
      ships.map((ship) => ({ id: ship.id, x: ship.x, y: ship.y, hull: ship.damage.hull }))
    );
    assert.deepEqual(shipsAfter, shipsBefore, "every ship is back where it was");
    assert.ok(bob2.last("gameStarted") || bob2.last("full"), "the game starts for every captain");
  } finally {
    harness.restore();
  }
});

test("a stranger cannot take a slot in a saved game without the host", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await startGame(harness, "ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    anne.message(JSON.stringify({ t: "gameSaveNow", id: "save" }));
    await settle();

    const second = await harness.restart();
    // Carol was never in this game, so she cannot even open it.
    const opened = await second.open("ABCDE", CAROL);
    assert.equal(opened.ok, false);
    assert.equal(opened.error, "Only the original captains can open this game.");
    const mine = await second.open("ABCDE", ANNE);
    assert.equal(mine.ok, true, mine.error);

    const anne2 = await second.connect("ABCDE", ANNE, "anne");
    const bob2 = await second.connect("ABCDE", BOB, "bob");
    assert.ok(lobbyOf(anne2));
    const carol = await second.connect("ABCDE", CAROL, "carol");
    const status = carol.last("takeoverStatus") as { ok: boolean; text: string } | null;
    assert.equal(status?.ok, false);
    assert.equal(status?.text, "Every captain's slot is filled.");
    assert.equal(carol.last("lobby"), null, "a stranger gets no lobby slot");
    assert.equal(lobbyOf(anne2).players.length, 2, "no extra slot was created");
    assert.equal(lobbyOf(bob2).players.length, 2);
    anne2.message(JSON.stringify({ t: "lobbyReady", ready: true }));
    bob2.message(JSON.stringify({ t: "lobbyReady", ready: true }));
    await settle();
    anne2.message(JSON.stringify({ t: "lobbyStart", id: "go" }));
    await settle();
    assert.equal(second.room.world.playerRecords.size, 2, "the stranger is still not in the game");
  } finally {
    harness.restore();
  }
});

test("the host may let a stranger take a missing captain's slot", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    await startGame(harness, "ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
      { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
    ]);
    anne.message(JSON.stringify({ t: "gameSaveNow", id: "save" }));
    await settle();

    const second = await harness.restart();
    const opened = await second.open("ABCDE", ANNE);
    assert.equal(opened.ok, true, opened.error);
    const anne2 = await second.connect("ABCDE", ANNE, "anne");
    // Bob never comes back; Carol is a different account from the save's Carol?
    // No: Carol is an original captain, so a true stranger here is a new id.
    const STRANGER = "44444444-4444-4444-8444-444444444444";
    names.set(STRANGER, "Captain Stranger");
    assert.ok(anne2.last("lobby"), `anne's lobby: ${JSON.stringify(anne2.messages())}`);
    const lobby = lobbyOf(anne2);
    assert.equal(lobby.saved.missing, 2, "two original captains are missing");
    assert.match(lobby.startReason, /2 players are missing/);

    const stranger = await second.connect("ABCDE", STRANGER, "stranger");
    const status = stranger.last("takeoverStatus") as { ok: boolean; text: string } | null;
    assert.equal(status?.ok, true, "the stranger waits for the host");
    const prompt = anne2.last("takeoverRequest") as { request: { id: string; targetName: string } } | null;
    assert.ok(prompt, "the host is asked");
    assert.equal(prompt!.request.targetName, "Captain Bob", "the first missing captain is offered");

    anne2.message(JSON.stringify({
      t: "takeoverAnswer",
      request: prompt!.request.id,
      accept: true,
    }));
    await settle();
    const strangerLobby = lobbyOf(stranger);
    assert.ok(strangerLobby.you, "the stranger now has a slot");
    const namesNow = strangerLobby.players.map((player: { name: string }) => player.name);
    assert.ok(namesNow.includes("Captain Stranger"));
    assert.equal(strangerLobby.saved.missing, 1, "one original captain is still missing");
  } finally {
    harness.restore();
  }
});

test("a damaged save falls back to the one before it and says why", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await startGame(harness, "ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    for (let index = 0; index < 10; index += 1) harness.room.tick();
    anne.message(JSON.stringify({ t: "gameSaveNow", id: "first" }));
    await settle();
    const first = await latestSaveJson(harness.storage);
    assert.ok(first);
    harness.advance(5_000);
    for (let index = 0; index < 10; index += 1) harness.room.tick();
    anne.message(JSON.stringify({ t: "gameSaveNow", id: "second" }));
    await settle();
    const second = await latestSaveJson(harness.storage);
    assert.ok(second);
    assert.notEqual(second!.manifest.gen, first!.manifest.gen);

    // Damage the newest save: remove its first piece.
    const removed = await harness.storage.delete(`save:g${second!.manifest.gen}:0`);
    assert.equal(removed, true);

    const restarted = await harness.restart();
    const opened = await restarted.open("ABCDE", ANNE);
    assert.equal(opened.ok, true, "the previous save is opened instead");
    assert.match(String(opened.text), /damaged/i);
    assert.match(String(opened.text), /save before it/i);

    const anne2 = await restarted.connect("ABCDE", ANNE, "anne");
    assert.ok(lobbyOf(anne2).saved, "the lobby still opens");
    // The previous save's clock is the older one.
    const clock = lobbyOf(anne2).saved.gameMs as number;
    assert.equal(clock, first!.save.gameMs, "the older save is the one that was opened");
  } finally {
    harness.restore();
  }
});

test("the directory lists a save per account, leaves one row and drops 30-day-old saves", async () => {
  const { LobbyDirectory } = await import(
    pathToFileURL(resolve("server/dist/lobbyDirectory.js")).href
  ) as { LobbyDirectory: new (state?: unknown, env?: unknown) => { fetch(request: Request): Promise<Response> } };
  const storage = new FakeStorage();
  let ready = Promise.resolve();
  const directory = new LobbyDirectory({
    storage,
    blockConcurrencyWhile(callback: () => Promise<unknown>) {
      ready = Promise.resolve(callback()).then(() => undefined);
    },
  }, {});
  await ready;

  const post = (path: string, body: unknown) => directory.fetch(new Request(
    `https://directory.internal${path}`,
    { method: "POST", body: JSON.stringify(body) },
  ));
  const list = async (accountId: string) => {
    const response = await post("/saved/list", { accountId });
    const data = await response.json() as { games?: Array<Record<string, any>> };
    return data.games ?? [];
  };
  const rowFor = (accountId: string, savedAtMs: number, code = "ABCDE") => ({
    accountId,
    row: {
      code,
      navy: accountId === ANNE ? "British" : "French",
      gameMs: 60_000,
      savedAtMs,
      daysLeft: 30,
      players: [
        { name: "Captain Anne", navy: "British" },
        { name: "Captain Bob", navy: "French" },
      ],
      hostName: "Captain Anne",
    },
  });

  const now = Date.now();
  await post("/saved", { rows: [rowFor(ANNE, now), rowFor(BOB, now)] });
  const anneRows = await list(ANNE);
  assert.equal(anneRows.length, 1);
  assert.equal(anneRows[0]!.code, "ABCDE");
  assert.equal(anneRows[0]!.navy, "British", "the row shows the viewer's own navy");
  assert.equal(anneRows[0]!.daysLeft, 30);
  assert.equal(anneRows[0]!.players.length, 2);
  assert.equal((await list(BOB))[0]!.navy, "French");

  // Leave removes the row from one account only.
  await post("/saved/leave", { accountId: ANNE, code: "ABCDE" });
  assert.deepEqual(await list(ANNE), []);
  assert.equal((await list(BOB)).length, 1, "the other captain keeps the game");

  // A save nobody touched for the whole window is gone.
  await post("/saved", {
    rows: [rowFor(BOB, now - settings.lobby.savedGameDays * 86_400_000 - 1_000, "FGHJK")],
  });
  const bobRowsAfter = await list(BOB);
  assert.equal(bobRowsAfter.some((row) => row.code === "FGHJK"), false,
    "a saved game with no activity for 30 days is removed");
  assert.equal([...storage.values.keys()].includes("savedGames"), true, "the list is stored");
});

test("no save at all is reported as \"This save is damaged\"", async () => {
  const storage = new FakeStorage();
  const harness = await roomHarness(storage);
  try {
    const opened = await harness.open("ABCDE", ANNE);
    assert.equal(opened.ok, false);
    assert.equal(opened.error, "This save is damaged");
  } finally {
    harness.restore();
  }
});
