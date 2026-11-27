// 4B-return: the room's return-to-lobby request.
//
// The real GameRoom is driven through a fake WebSocket pair, the same way the
// 4B lobby tests are. No Supabase call leaves this process.

import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { settings } from "@naval/shared/settings";
import { resignPlayer, type World } from "@naval/shared/world";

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
  0: { target: FakeServerSocket | null; queue: string[] };
  1: FakeServerSocket;
  constructor() {
    const server = new FakeServerSocket();
    this[0] = { target: null, queue: [] };
    this[1] = server;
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
    return new FakeResponse(body, init);
  }
  async json() { return JSON.parse(String(this.body)); }
}

interface Room {
  fetch(request: Request): Promise<Response>;
  world: World;
  tick(): void;
}

async function settle(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await new Promise((done) => setTimeout(done, 5));
  }
}

let projectCounter = 0;
async function roomHarness() {
  projectCounter += 1;
  const projectUrl = `https://return-${projectCounter}.test`;
  const issuer = `${projectUrl}/auth/v1`;
  const pair = await generateKeyPair("ES256");
  const publicJwk = await exportJWK(pair.publicKey);
  publicJwk.kid = "return-key";
  const jwks = { keys: [publicJwk] };
  const tokenFor = (userId: string, username: string) => new SignJWT({
    user_metadata: { username },
  })
    .setProtectedHeader({ alg: "ES256", kid: "return-key" })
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

  const env = {
    SUPABASE_URL: projectUrl,
    SUPABASE_PUBLISHABLE_KEY: "publishable",
    SUPABASE_SECRET_KEY: "secret",
  };
  const room = new GameRoom(undefined, env);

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

  /** Two or three ready captains with navies and names, then a start. */
  async function startGame(code: string, captains: Array<{
    socket: FakeServerSocket;
    navy: string;
    flagship: string;
  }>) {
    for (const captain of captains) {
      captain.socket.message(JSON.stringify({ t: "lobbyNavy", navy: captain.navy }));
      captain.socket.message(JSON.stringify({ t: "lobbyFlagship", name: captain.flagship }));
      captain.socket.message(JSON.stringify({ t: "lobbyReady", ready: true }));
    }
    await settle();
    captains[0]!.socket.message(JSON.stringify({ t: "lobbyStart", id: "start" }));
    await settle();
    assert.equal(room.world.players.size, captains.length, "every captain is in the game");
  }

  return {
    room,
    createLobby,
    connect,
    startGame,
    restore() {
      globalThis.fetch = originalFetch;
      globalThis.Response = originalResponse;
      (globalThis as { WebSocketPair?: unknown }).WebSocketPair = originalPair;
      globalThis.setInterval = originalSetInterval;
      globalThis.clearInterval = originalClearInterval;
    },
  };
}

function lobbyOf(socket: FakeServerSocket): Record<string, any> {
  const row = socket.last("lobby") as { lobby?: Record<string, any> } | null;
  assert.ok(row?.lobby, "a lobby snapshot arrived");
  return row.lobby;
}

async function twoNavyGame() {
  const harness = await roomHarness();
  await harness.createLobby("ABCDE");
  const anne = await harness.connect("ABCDE", ANNE, "anne");
  const bob = await harness.connect("ABCDE", BOB, "bob");
  await harness.startGame("ABCDE", [
    { socket: anne, navy: "British", flagship: "Victory" },
    { socket: bob, navy: "French", flagship: "Soleil" },
  ]);
  return { harness, anne, bob };
}

test("every connected captain agreeing returns everyone to the same lobby", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    await harness.startGame("ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
      { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
    ]);
    const before = lobbyOf(anne);

    anne.message(JSON.stringify({ t: "returnToLobby", id: "ask" }));
    await settle();
    assert.equal(anne.messages().find((row) => row.id === "ask")?.ok, true);
    assert.ok(anne.last("returnSent"), "the captain who asked is told the request went out");
    assert.equal(anne.all("returnRequest").length, 0, "the asker is not asked to agree");

    // Every other connected human sees the banner question, never the asker.
    const request = bob.last("returnRequest")?.request as {
      requesterName: string; expiresAtMs: number;
    };
    assert.equal(request.requesterName, "Captain Anne");
    assert.ok(request.expiresAtMs > Date.now() + 50_000, "the request lasts a real minute");
    assert.ok(carol.last("returnRequest"));
    assert.equal(JSON.stringify(request).includes(ANNE), false, "no account id leaves the room");

    bob.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    assert.equal(harness.room.world.playerRecords.size, 3, "one yes is not enough");
    assert.equal(carol.last("returnResult"), null);

    carol.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();

    for (const socket of [anne, bob, carol]) {
      const result = socket.last("returnResult") as { agreed: boolean; text: string };
      assert.equal(result.agreed, true);
      assert.equal(result.text, "Everyone agreed");
      assert.ok(socket.last("returnedToLobby"), "everyone goes back at the same moment");
    }
    assert.equal(harness.room.world.playerRecords.size, 0, "the finished world is discarded");

    const after = lobbyOf(anne);
    assert.equal(after.code, "ABCDE");
    assert.equal(after.hostId, before.hostId, "the host stays the host");
    assert.deepEqual(
      after.players.map((player: { name: string }) => player.name),
      before.players.map((player: { name: string }) => player.name),
    );
    assert.deepEqual(
      after.players.map((player: { navy: string }) => player.navy),
      before.players.map((player: { navy: string }) => player.navy),
    );
    assert.deepEqual(
      after.players.map((player: { flagshipName: string }) => player.flagshipName),
      ["Victory", "Soleil", "Vrijheid"],
    );
    assert.equal(after.players.every((player: { ready: boolean }) => !player.ready), true,
      "ready resets to not ready");

    // The names are editable again, because nobody is ready any more.
    anne.message(JSON.stringify({ t: "lobbyFlagship", name: "Royal George" }));
    await settle();
    assert.equal(
      lobbyOf(anne).players.find((player: { name: string }) => player.name === "Captain Anne")
        .flagshipName,
      "Royal George",
      "flagship names unlock after returning",
    );
  } finally {
    harness.restore();
  }
});

test("one decline cancels the request, keeps the game and starts a cooldown", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    await harness.startGame("ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
      { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
    ]);

    anne.message(JSON.stringify({ t: "returnToLobby" }));
    await settle();
    bob.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    carol.message(JSON.stringify({ t: "returnVote", agree: false }));
    await settle();

    for (const socket of [anne, bob, carol]) {
      const result = socket.last("returnResult") as { agreed: boolean; text: string };
      assert.equal(result.agreed, false);
      assert.equal(result.text, "Captain Carol declined");
      assert.equal(socket.last("returnedToLobby"), null, "the game is not ended");
    }
    assert.equal(harness.room.world.playerRecords.size, 3);
    assert.equal((anne.last("returnVote") as { name: string }).name, "Captain Carol");

    // The same captain must wait before asking again.
    anne.message(JSON.stringify({ t: "returnToLobby", id: "again" }));
    await settle();
    const refused = anne.messages().find((row) => row.id === "again") as { ok: boolean; text: string };
    assert.equal(refused.ok, false);
    assert.match(refused.text, /Wait \d+ seconds before asking again\./);
  } finally {
    harness.restore();
  }
});

test("the cooldown ends after the draft two minutes", async () => {
  const harness = await roomHarness();
  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  try {
    harness.room; // keep the harness alive across the clock change
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await harness.startGame("ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    anne.message(JSON.stringify({ t: "returnToLobby" }));
    await settle();
    bob.message(JSON.stringify({ t: "returnVote", agree: false }));
    await settle();
    assert.ok(anne.last("returnResult"));

    offset = (settings.lobby.returnToLobbyCooldownSeconds + 1) * 1_000;
    anne.message(JSON.stringify({ t: "returnToLobby", id: "later" }));
    await settle();
    assert.equal(anne.messages().find((row) => row.id === "later")?.ok, true,
      "the same captain may ask again after two minutes");
  } finally {
    Date.now = realNow;
    harness.restore();
  }
});

test("no answer before the deadline cancels the request", async () => {
  const harness = await roomHarness();
  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    await harness.startGame("ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
    ]);
    anne.message(JSON.stringify({ t: "returnToLobby" }));
    await settle();
    assert.ok(bob.last("returnRequest"));

    offset = (settings.lobby.returnToLobbyRequestSeconds + 1) * 1_000;
    harness.room.tick();
    await settle();

    const result = bob.last("returnResult") as { agreed: boolean; text: string };
    assert.equal(result.agreed, false);
    assert.equal(result.text, "No answer in time");
    assert.equal(harness.room.world.playerRecords.size, 2, "the game is not ended");
    assert.equal(anne.last("returnedToLobby"), null);
  } finally {
    Date.now = realNow;
    harness.restore();
  }
});

test("a disconnected captain never blocks the vote", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    await harness.startGame("ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
      { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
    ]);

    carol.disconnect();
    await settle();
    assert.equal(harness.room.world.playerRecords.has(CAROL), true, "the ship stays in the world");

    anne.message(JSON.stringify({ t: "returnToLobby" }));
    await settle();
    assert.equal(bob.last("returnRequest") !== null, true);
    assert.equal(carol.last("returnRequest"), null, "a disconnected captain is not asked");

    bob.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    assert.equal((bob.last("returnResult") as { agreed: boolean }).agreed, true,
      "the connected captains alone can agree");
    assert.ok(bob.last("returnedToLobby"));
    assert.equal(lobbyOf(bob).players.length, 3, "the disconnected captain keeps a lobby seat");
  } finally {
    harness.restore();
  }
});

test("only one request is open at a time", async () => {
  const { harness, anne, bob } = await twoNavyGame();
  try {
    anne.message(JSON.stringify({ t: "returnToLobby" }));
    await settle();
    bob.message(JSON.stringify({ t: "returnToLobby", id: "mine" }));
    await settle();
    const refused = bob.messages().find((row) => row.id === "mine") as { ok: boolean; text: string };
    assert.equal(refused.ok, false);
    assert.equal(refused.text, "A return request is already open.");
    assert.equal(anne.all("returnRequest").length, 0, "the first request is unchanged");
  } finally {
    harness.restore();
  }
});

test("one connected captain skips the vote and returns at once", async () => {
  const { harness, anne, bob } = await twoNavyGame();
  try {
    bob.disconnect();
    await settle();

    anne.message(JSON.stringify({ t: "returnToLobby", id: "solo" }));
    await settle();
    assert.equal(anne.messages().find((row) => row.id === "solo")?.ok, true);
    assert.equal(anne.all("returnRequest").length, 0, "there is nobody to ask");
    const result = anne.last("returnResult") as { agreed: boolean; text: string };
    assert.equal(result.agreed, true);
    assert.equal(result.text, "Everyone agreed");
    assert.ok(anne.last("returnedToLobby"));
    assert.equal(harness.room.world.playerRecords.size, 0);
    assert.equal(lobbyOf(anne).players.every((player: { ready: boolean }) => !player.ready), true);
  } finally {
    harness.restore();
  }
});

test("an eliminated captain still votes", async () => {
  const harness = await roomHarness();
  try {
    await harness.createLobby("ABCDE");
    const anne = await harness.connect("ABCDE", ANNE, "anne");
    const bob = await harness.connect("ABCDE", BOB, "bob");
    const carol = await harness.connect("ABCDE", CAROL, "carol");
    await harness.startGame("ABCDE", [
      { socket: anne, navy: "British", flagship: "Victory" },
      { socket: bob, navy: "French", flagship: "Soleil" },
      { socket: carol, navy: "Dutch", flagship: "Vrijheid" },
    ]);
    assert.equal(resignPlayer(harness.room.world, CAROL, null), true);
    assert.ok(harness.room.world.playerRecords.get(CAROL)?.eliminated, "Carol is eliminated");
    assert.equal(harness.room.world.gameOver, null, "two navies still fight");

    anne.message(JSON.stringify({ t: "returnToLobby" }));
    await settle();
    assert.ok(carol.last("returnRequest"), "an eliminated captain is still asked");

    bob.message(JSON.stringify({ t: "returnVote", agree: true }));
    await settle();
    carol.message(JSON.stringify({ t: "returnVote", agree: true, id: "el" }));
    await settle();
    assert.equal(carol.messages().find((row) => row.id === "el")?.ok, true,
      "the eliminated captain's vote is accepted");
    assert.equal((anne.last("returnResult") as { agreed: boolean }).agreed, true);
    assert.ok(anne.last("returnedToLobby"));
  } finally {
    harness.restore();
  }
});

test("a test or dev room has no lobby to return to", async () => {
  const realFetch = globalThis.fetch;
  const originalResponse = globalThis.Response;
  const originalPair = (globalThis as { WebSocketPair?: unknown }).WebSocketPair;
  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;
  globalThis.setInterval = (() => 1) as unknown as typeof setInterval;
  globalThis.clearInterval = (() => {}) as typeof clearInterval;
  globalThis.Response = FakeResponse as unknown as typeof Response;
  (globalThis as { WebSocketPair?: unknown }).WebSocketPair = FakePair;
  try {
    const { GameRoom } = await import(
      pathToFileURL(resolve("server/dist/gameRoom.js")).href
    ) as { GameRoom: new (state?: unknown, env?: unknown) => Room };
    const room = new GameRoom(undefined, {});
    const response = await room.fetch(new Request(
      "https://game.test/ws?room=test&player=tester",
      { headers: { Upgrade: "websocket" } },
    ));
    assert.equal(response.status, 101);
    const socket = (globalThis as unknown as { __lastPair: FakePair }).__lastPair[1];
    socket.message(JSON.stringify({ t: "returnToLobby", id: "no" }));
    await settle();
    const refused = socket.messages().find((row) => row.id === "no") as { ok: boolean; text: string };
    assert.equal(refused.ok, false);
    assert.equal(refused.text, "Return to lobby is only for lobby games.");
  } finally {
    globalThis.fetch = realFetch;
    globalThis.Response = originalResponse;
    (globalThis as { WebSocketPair?: unknown }).WebSocketPair = originalPair;
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
  }
});
