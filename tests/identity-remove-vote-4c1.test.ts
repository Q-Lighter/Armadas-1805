// 4C-fix-1: one identity everywhere, a working Remove, and an honest vote.
//
// The real GameRoom runs against an in-memory Durable Object storage, the same
// way the 4C saving tests do. No Supabase call leaves this process.

import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import { exportJWK, generateKeyPair, SignJWT } from "jose";

import type { World } from "@naval/shared/world";

const NativeResponse = globalThis.Response;

const ANNE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const CAROL = "33333333-3333-4333-8333-333333333333";
const DAVE = "44444444-4444-4444-8444-444444444444";

const names = new Map<string, string>([
  [ANNE, "Captain Anne"],
  [BOB, "Captain Bob"],
  [CAROL, "Captain Carol"],
  [DAVE, "Captain Dave"],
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
  disconnect() {
    for (const callback of this.listeners.get("close") ?? []) callback({});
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
  async get<T>(key: string): Promise<T | undefined> {
    return this.values.get(key) as T | undefined;
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.values.set(key, value);
  }
  async delete(key: string): Promise<boolean> {
    return this.values.delete(key);
  }
  async setAlarm(at: number): Promise<void> {
    this.alarmAt = at;
  }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await new Promise((done) => setTimeout(done, 5));
  }
}

interface Harness {
  room: Room;
  createLobby(code: string): Promise<void>;
  connect(code: string, userId: string, username: string): Promise<FakeServerSocket>;
  open(code: string, accountId: string): Promise<{ ok: boolean; error?: string; text?: string }>;
  restart(): Promise<Harness>;
  restore(): void;
}

let projectCounter = 0;
async function roomHarness(): Promise<Harness> {
  projectCounter += 1;
  const projectUrl = `https://identity-${projectCounter}.test`;
  const issuer = `${projectUrl}/auth/v1`;
  const pair = await generateKeyPair("ES256");
  const publicJwk = await exportJWK(pair.publicKey);
  publicJwk.kid = "identity-key";
  const jwks = { keys: [publicJwk] };
  const tokenFor = (userId: string, username: string) => new SignJWT({
    user_metadata: { username },
  })
    .setProtectedHeader({ alg: "ES256", kid: "identity-key" })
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

  const { GameRoom } = await import(
    pathToFileURL(resolve("server/dist/gameRoom.js")).href
  ) as { GameRoom: new (state?: unknown, env?: unknown) => Room };

  const storage = new FakeStorage();
  const roomEnv = {
    SUPABASE_URL: projectUrl,
    SUPABASE_PUBLISHABLE_KEY: "publishable",
    SUPABASE_SECRET_KEY: "secret",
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
    createLobby,
    connect,
    open,
    restart: async () => {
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
    },
  };
  return harness;
}

function lobbyOf(socket: FakeServerSocket): Record<string, any> {
  const row = socket.last("lobby") as { lobby?: Record<string, any> } | null;
  assert.ok(row?.lobby, `a lobby snapshot arrived: ${JSON.stringify(socket.messages().slice(-3))}`);
  return row.lobby;
}

function ackFor(socket: FakeServerSocket, id: string): Record<string, unknown> | null {
  return socket.messages().find((row) => row.id === id) ?? null;
}

async function readyUp(captains: Array<{ socket: FakeServerSocket; navy: string; flagship: string }>) {
  for (const captain of captains) {
    captain.socket.message(JSON.stringify({ t: "lobbyNavy", navy: captain.navy }));
    captain.socket.message(JSON.stringify({ t: "lobbyFlagship", name: captain.flagship }));
    captain.socket.message(JSON.stringify({ t: "lobbyReady", ready: true }));
  }
  await settle();
}

/** A three-navy lobby game that has been saved, then a fresh room on it. */
async function savedThreeCaptainGame() {
  const harness = await roomHarness();
  await harness.createLobby("ABCDE");
  const anne = await harness.connect("ABCDE", ANNE, "anne");
  const bob = await harness.connect("ABCDE", BOB, "bob");
  const carol = await harness.connect("ABCDE", CAROL, "carol");
  await readyUp([
    { socket: anne, navy: "British", flagship: "Victory" },
    { socket: bob, navy: "French", flagship: "Soleil" },
    { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
  ]);
  anne.message(JSON.stringify({ t: "lobbyStart", id: "start" }));
  await settle();
  assert.equal(harness.room.world.playerRecords.size, 3, "every captain is in the game");
  anne.message(JSON.stringify({ t: "gameSaveNow", id: "save" }));
  await settle();
  assert.equal((anne.last("saveStatus") as { ok: boolean } | null)?.ok, true, "the game was saved");

  const second = await harness.restart();
  const opened = await second.open("ABCDE", ANNE);
  assert.equal(opened.ok, true, opened.error);
  return { harness, second };
}

test("a returning captain is matched by account id and shown Here", async () => {
  const { harness, second } = await savedThreeCaptainGame();
  try {
    const anne = await second.connect("ABCDE", ANNE, "anne");
    const lobby = lobbyOf(anne);
    assert.equal(lobby.players.length, 3, "every original captain keeps a slot");
    const anneRow = lobby.players.find((row: { id: string }) => row.id === ANNE);
    assert.ok(anneRow, "lobby slots use the account id");
    assert.equal(anneRow.present, true, "the captain who is here is shown Here");
    const bobRow = lobby.players.find((row: { id: string }) => row.id === BOB);
    assert.equal(bobRow.present, false, "the captain who is not here is shown Not here");
    assert.equal(lobby.saved.missing, 2);

    // A second tab replaces the first. The old socket closing must not mark a
    // captain who is watching the lobby as "Not here".
    const anneAgain = await second.connect("ABCDE", ANNE, "anne");
    assert.equal(anne.closed?.code, 4001, "the replaced tab was closed");
    const afterReload = lobbyOf(anneAgain);
    assert.equal(
      afterReload.players.find((row: { id: string }) => row.id === ANNE).present,
      true,
      "a replaced tab does not make the host Not here",
    );
    assert.equal(afterReload.players.length, 3, "no captain was dropped by the stale close");

    const bob = await second.connect("ABCDE", BOB, "bob");
    const both = lobbyOf(bob);
    assert.equal(
      both.players.filter((row: { present: boolean }) => row.present).length,
      2,
      "both arrived captains are here",
    );
    assert.equal(both.saved.missing, 1);
  } finally {
    harness.restore();
  }
});

test("a saved game starts only when every original captain is Here and Ready", async () => {
  const { harness, second } = await savedThreeCaptainGame();
  try {
    const anne = await second.connect("ABCDE", ANNE, "anne");
    const bob = await second.connect("ABCDE", BOB, "bob");
    await readyUp([
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    const missing = lobbyOf(anne);
    assert.equal(missing.saved.missing, 1);
    assert.equal(missing.startReason, "1 player is missing");
    anne.message(JSON.stringify({ t: "lobbyStart", id: "early" }));
    await settle();
    assert.equal(ackFor(anne, "early")?.ok, false, "the start is refused while a captain is away");
    assert.equal(second.room.world.playerRecords.size, 0, "no world was started");

    const carol = await second.connect("ABCDE", CAROL, "carol");
    carol.message(JSON.stringify({ t: "lobbyReady", ready: true }));
    await settle();
    const ready = lobbyOf(anne);
    assert.equal(ready.saved.missing, 0, "every original captain is here");
    assert.equal(ready.startReason, "", "the start button is enabled");
    anne.message(JSON.stringify({ t: "lobbyStart", id: "go" }));
    await settle();
    assert.equal(second.room.world.playerRecords.size, 3, "the saved game starts");
    assert.ok(carol.last("gameStarted") || carol.last("full"));
  } finally {
    harness.restore();
  }
});

test("a stranger cannot take a slot in a saved game", async () => {
  const { harness, second } = await savedThreeCaptainGame();
  try {
    const anne = await second.connect("ABCDE", ANNE, "anne");
    await second.connect("ABCDE", BOB, "bob");
    await second.connect("ABCDE", CAROL, "carol");
    const stranger = await second.connect("ABCDE", DAVE, "dave");
    const status = stranger.last("takeoverStatus") as { ok: boolean; text: string } | null;
    assert.equal(status?.ok, false);
    assert.equal(status?.text, "Every captain's slot is filled.");
    assert.equal(stranger.last("lobby"), null, "a stranger gets no lobby slot");
    assert.equal(lobbyOf(anne).players.length, 3, "no extra slot was created");
    // The Debug log names the reason, with the account id shortened.
    const debug = stranger.all("debug").map((row) => String(row.text));
    assert.ok(
      debug.some((line) => line.includes(DAVE.slice(0, 6)) && line.includes("no slot found")),
      `the Debug log explains the miss: ${JSON.stringify(debug)}`,
    );
    assert.equal(debug.some((line) => line.includes(DAVE)), false, "the full account id is never logged");
  } finally {
    harness.restore();
  }
});

test("the host removes a captain in a normal lobby and the slot is freed", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    anne.message(JSON.stringify({ t: "lobbyKick", player: BOB, id: "kick" }));
    await settle();
    assert.equal(ackFor(anne, "kick")?.ok, true, "the host's Remove works");
    const kicked = bob.last("lobbyKicked") as { text: string } | null;
    assert.equal(kicked?.text, "The host removed you from the lobby");
    assert.equal(bob.closed?.code, 4002, "the removed captain's socket is closed");
    const after = lobbyOf(anne);
    assert.deepEqual(
      after.players.map((row: { id: string }) => row.id),
      [ANNE, CAROL],
      "the freed slot is gone",
    );
    assert.equal(lobbyOf(carol).players.length, 2);
  } finally {
    harness.restore();
  }
});

test("the host removes an original captain in a saved game and the slot stays missing", async () => {
  const { harness, second } = await savedThreeCaptainGame();
  try {
    const anne = await second.connect("ABCDE", ANNE, "anne");
    const bob = await second.connect("ABCDE", BOB, "bob");
    await second.connect("ABCDE", CAROL, "carol");
    anne.message(JSON.stringify({ t: "lobbyKick", player: BOB, id: "kick" }));
    await settle();
    assert.equal(ackFor(anne, "kick")?.ok, true, "the host's Remove works in a saved game");
    assert.equal(
      (bob.last("lobbyKicked") as { text: string } | null)?.text,
      "The host removed you from the lobby",
    );
    const after = lobbyOf(anne);
    assert.equal(after.players.length, 3, "the original slot is kept");
    const bobRow = after.players.find((row: { id: string }) => row.id === BOB);
    assert.equal(bobRow.present, false, "the removed captain is missing, not deleted");
    assert.equal(after.saved.missing, 1);

    // Logging in again puts the same captain back on the same slot.
    const bobAgain = await second.connect("ABCDE", BOB, "bob");
    const back = lobbyOf(bobAgain);
    const row = back.players.find((player: { id: string }) => player.id === BOB);
    assert.equal(row.present, true, "the captain rejoins by logging in");
    assert.equal(row.navy, "French", "the freed slot kept its navy");
    assert.equal(row.flagshipName, "Soleil");
  } finally {
    harness.restore();
  }
});

test("a non-host cannot remove anyone and is told why", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    carol.message(JSON.stringify({ t: "lobbyKick", player: BOB, id: "not-host" }));
    await settle();
    const refused = ackFor(carol, "not-host");
    assert.equal(refused?.ok, false);
    assert.equal(refused?.text, "Only the host can remove players.");
    assert.equal(lobbyOf(anne).players.length, 3, "nobody was removed");
    assert.equal((carol.last("lobby") as { text?: string } | null)?.text,
      "Only the host can remove players.", "the reason is shown on screen");
  } finally {
    harness.restore();
  }
});

test("the vote waits for every connected human who has not answered", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    await readyUp([
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
      { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
    ]);
    anne.message(JSON.stringify({ t: "lobbyStart", id: "start" }));
    await settle();

    anne.message(JSON.stringify({ t: "returnToLobby", id: "ask" }));
    await settle();
    assert.equal(ackFor(anne, "ask")?.ok, true);
    // The requester's banner lists every connected human with their answer.
    const sent = anne.last("returnSent") as {
      voters: Array<{ name: string; state: string }>;
    };
    assert.deepEqual(
      sent.voters.map((row) => `${row.name}: ${row.state}`),
      ["Captain Anne: agreed", "Captain Bob: waiting", "Captain Carol: waiting"],
    );

    bob.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    // Ticks must not turn a missing answer into a yes.
    for (let index = 0; index < 20; index += 1) harness.room.tick();
    await settle();
    assert.equal(anne.last("returnResult"), null, "one Agree out of two is not enough");
    assert.equal(harness.room.world.playerRecords.size, 3, "the game keeps running");
    const banner = anne.last("returnBanner") as {
      voters: Array<{ name: string; state: string }>;
    };
    assert.equal(banner.voters.find((row) => row.name === "Captain Bob")?.state, "agreed");
    assert.equal(banner.voters.find((row) => row.name === "Captain Carol")?.state, "waiting");

    carol.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    const result = anne.last("returnResult") as { agreed: boolean; text: string };
    assert.equal(result.agreed, true);
    assert.equal(result.text, "Everyone agreed");
    assert.ok(anne.last("returnedToLobby"));
    assert.equal(harness.room.world.playerRecords.size, 0);
  } finally {
    harness.restore();
  }
});

test("two connected humans and one Agree do not return the game", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    await readyUp([
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
      { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
    ]);
    anne.message(JSON.stringify({ t: "lobbyStart", id: "start" }));
    await settle();

    carol.disconnect();
    await settle();
    anne.message(JSON.stringify({ t: "returnToLobby", id: "ask" }));
    await settle();
    // Carol is not connected, so she is not asked; Bob is, and has not said yes.
    assert.equal(bob.last("returnRequest") !== null, true, "the connected captain is asked");
    for (let index = 0; index < 20; index += 1) harness.room.tick();
    await settle();
    assert.equal(anne.last("returnResult"), null, "the unanswered captain blocks the return");
    assert.equal(harness.room.world.playerRecords.size, 3);

    bob.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    assert.equal((anne.last("returnResult") as { agreed: boolean }).agreed, true);
    assert.ok(anne.last("returnedToLobby"));
  } finally {
    harness.restore();
  }
});

test("a request with exactly one connected human skips the vote", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await readyUp([
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    anne.message(JSON.stringify({ t: "lobbyStart", id: "start" }));
    await settle();
    bob.disconnect();
    await settle();

    anne.message(JSON.stringify({ t: "returnToLobby", id: "solo" }));
    await settle();
    assert.equal(anne.all("returnRequest").length, 0, "there is nobody to ask");
    const result = anne.last("returnResult") as { agreed: boolean; text: string };
    assert.equal(result.agreed, true);
    assert.equal(result.text, "Everyone agreed");
    assert.ok(anne.last("returnedToLobby"));
    assert.equal(harness.room.world.playerRecords.size, 0);
    assert.equal(lobbyOf(anne).players.length, 2, "the lobby keeps both seats");
  } finally {
    harness.restore();
  }
});

test("the Debug log names the matched slot with a shortened account id", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const lines = anne.all("debug").map((row) => String(row.text));
    assert.ok(
      lines.some((line) => line.includes(ANNE.slice(0, 6)) && line.includes("slot")),
      `the connection is logged with its slot: ${JSON.stringify(lines)}`,
    );
    assert.equal(lines.some((line) => line.includes(ANNE)), false, "only the short id is logged");
    assert.ok(lobbyOf(anne));
  } finally {
    harness.restore();
  }
});
