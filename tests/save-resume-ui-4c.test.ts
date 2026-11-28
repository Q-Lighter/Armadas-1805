// 4C: the My games list, Save now, and a lobby opened from a save.
// The real client modules run in jsdom; only the network calls are fakes.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { build } from "esbuild";
import { JSDOM } from "jsdom";

const html = readFileSync("client/index.html", "utf8").replace(
  "</head>",
  `<style>${readFileSync("client/paper.css", "utf8")}</style></head>`,
);

async function bundleModule(entry: string, globalName: string): Promise<string> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "iife",
    globalName,
    platform: "browser",
    target: "es2022",
    logLevel: "silent",
  });
  return `${result.outputFiles[0]!.text}\nwindow.${globalName} = ${globalName};`;
}

const myGamesCode = await bundleModule("client/myGames.ts", "MyGamesUi");
const saveCode = await bundleModule("client/gameSave.ts", "GameSaveUi");
const lobbyCode = await bundleModule("client/lobby.ts", "LobbyUi");

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function node(doc: any, id: string): any {
  const found = doc.getElementById(id);
  assert.ok(found, `#${id} exists`);
  return found;
}

interface Page {
  dom: JSDOM;
  window: any;
  doc: any;
}

function page(): Page {
  const dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only" });
  dom.window.eval(myGamesCode);
  dom.window.eval(saveCode);
  dom.window.eval(lobbyCode);
  return { dom, window: dom.window as any, doc: dom.window.document };
}

interface Row {
  code: string;
  navy: string | null;
  gameMs: number;
  savedAtMs: number;
  daysLeft: number;
  players: Array<{ name: string; navy: string | null }>;
  hostName: string;
}

const SAVED_AT = Date.UTC(2026, 10, 26, 12, 0, 0);

function row(code: string, navy: string, daysLeft = 27): Row {
  return {
    code,
    navy,
    gameMs: 37 * 60_000,
    savedAtMs: SAVED_AT,
    daysLeft,
    players: [
      { name: "Captain Anne", navy: "British" },
      { name: "Captain Bob", navy: "French" },
      { name: "Captain Carol", navy },
    ],
    hostName: "Captain Anne",
  };
}

test("My games lists every save with its code, navy, clock, save time and players", async () => {
  const { window, doc } = page();
  try {
    const rows = [row("ABCDE", "Dutch"), row("FGHJK", "Spanish", 2)];
    const ui = window.MyGamesUi.createMyGamesUi(doc, {
      signedIn: () => true,
      list: async () => ({ games: rows }),
      open: async (code: string) => ({ code }),
      leave: async () => ({}),
      enterRoom: () => {},
      onDebug: () => {},
      onMessage: () => {},
    });
    ui.refresh();
    await new Promise((done) => setTimeout(done, 0));
    const items = doc.querySelectorAll(".my-game");
    assert.equal(items.length, 2, "one row per saved game");
    const first = items[0]!;
    assert.equal(first.dataset.code, "ABCDE");
    assert.equal(first.querySelector(".my-game-code").textContent, "ABCDE");
    assert.equal(first.querySelector(".my-game-navy").textContent, "Dutch");
    assert.equal(first.querySelector(".my-game-days").textContent, "27 days left");
    const detail = first.querySelector(".my-game-detail").textContent as string;
    assert.match(detail, /Clock 37m/);
    assert.match(detail, /3 players: Captain Anne, Captain Bob, Captain Carol/);
    assert.match(detail, /saved/);
    assert.equal(items[1]!.querySelector(".my-game-days").textContent, "2 days left");
    assert.ok(first.querySelector(".my-game-open"));
    assert.ok(first.querySelector(".my-game-leave"));
    assert.equal(node(doc, "my-games-empty").hidden, true);
  } finally {
    window.close();
  }
});

test("Open enters the saved game, and a refusal is shown on the row", async () => {
  const { window, doc } = page();
  try {
    const entered: string[] = [];
    const messages: string[] = [];
    let fail = false;
    const ui = window.MyGamesUi.createMyGamesUi(doc, {
      signedIn: () => true,
      list: async () => ({ games: [row("ABCDE", "British")] }),
      open: async () => (fail ? { error: "Only the original captains can open this game." } : { code: "ABCDE" }),
      leave: async () => ({}),
      enterRoom: (code: string) => entered.push(code),
      onDebug: () => {},
      onMessage: (text: string) => messages.push(text),
    });
    ui.refresh();
    await new Promise((done) => setTimeout(done, 0));
    const open = doc.querySelector(".my-game-open") as any;
    open.click();
    await new Promise((done) => setTimeout(done, 0));
    assert.deepEqual(entered, ["ABCDE"], "Open enters the room");
    assert.match(node(doc, "my-games-message").textContent, /Every original captain must be here/);

    fail = true;
    ui.render([row("FGHJK", "French")]);
    (doc.querySelector(".my-game-open") as any).click();
    await new Promise((done) => setTimeout(done, 0));
    assert.deepEqual(entered, ["ABCDE"], "a refused open enters nothing");
    assert.match(node(doc, "my-games-message").textContent, /Only the original captains/);
    assert.deepEqual(messages.at(-1), "Only the original captains can open this game.");
  } finally {
    window.close();
  }
});

test("Leave asks first and only removes the row from this list", async () => {
  const { window, doc } = page();
  try {
    const left: string[] = [];
    const ui = window.MyGamesUi.createMyGamesUi(doc, {
      signedIn: () => true,
      list: async () => ({ games: [row("ABCDE", "British"), row("FGHJK", "French")] }),
      open: async () => ({}),
      leave: async (code: string) => { left.push(code); return {}; },
      enterRoom: () => {},
      onDebug: () => {},
      onMessage: () => {},
    });
    ui.refresh();
    await new Promise((done) => setTimeout(done, 0));

    (doc.querySelectorAll(".my-game-leave")[0] as any).click();
    assert.deepEqual(left, [], "nothing is sent before the question is answered");
    assert.match(doc.querySelector(".my-game-question").textContent, /Remove from your list\?/);
    (doc.querySelector(".my-game-leave-no") as any).click();
    assert.deepEqual(left, [], "Cancel leaves the game alone");
    assert.equal(doc.querySelector(".my-game-question"), null);

    (doc.querySelectorAll(".my-game-leave")[0] as any).click();
    (doc.querySelector(".my-game-leave-yes") as any).click();
    await new Promise((done) => setTimeout(done, 0));
    assert.deepEqual(left, ["ABCDE"], "Remove asks the server for that one row");
    assert.equal(doc.querySelectorAll(".my-game").length, 1, "the row is gone from the list");
    assert.equal(doc.querySelector(".my-game-code").textContent, "FGHJK");
    assert.match(node(doc, "my-games-message").textContent, /The game is still saved/);
  } finally {
    window.close();
  }
});

test("My games stays read-only when signed out, with its reason shown", () => {
  const { window, doc } = page();
  try {
    const ui = window.MyGamesUi.createMyGamesUi(doc, {
      signedIn: () => false,
      list: async () => ({ games: [row("ABCDE", "British")] }),
      open: async () => ({}),
      leave: async () => ({}),
      enterRoom: () => {},
      onDebug: () => {},
      onMessage: () => {},
    });
    ui.refresh();
    assert.equal(node(doc, "my-games-refresh").disabled, true);
    assert.equal(node(doc, "my-games-reason").textContent, "Log in to see your saved games.");
    assert.equal(doc.querySelectorAll(".my-game").length, 0);
    assert.deepEqual(plain(ui.rows()), []);
  } finally {
    window.close();
  }
});

interface SaveHarness {
  window: any;
  doc: any;
  sent: Array<Record<string, unknown>>;
  debug: string[];
  ui: any;
  setHost(value: boolean): void;
  setInGame(value: boolean): void;
  setConnected(value: boolean): void;
  setRoomKind(value: "normal" | "test" | "dev"): void;
}

function saveHarness(): SaveHarness {
  const { window, doc } = page();
  const sent: Array<Record<string, unknown>> = [];
  const debug: string[] = [];
  let host = true;
  let inGame = true;
  let connected = true;
  let kind: "normal" | "test" | "dev" = "normal";
  const ui = window.GameSaveUi.createGameSaveUi(doc, {
    send: (message: Record<string, unknown>) => { sent.push(message); return true; },
    onDebug: (text: string) => debug.push(text),
    roomKind: () => kind,
    inLobbyGame: () => inGame,
    connected: () => connected,
    isHost: () => host,
  });
  return {
    window,
    doc,
    sent,
    debug,
    ui,
    setHost: (value) => { host = value; ui.refresh(); },
    setInGame: (value) => { inGame = value; ui.refresh(); },
    setConnected: (value) => { connected = value; ui.refresh(); },
    setRoomKind: (value) => { kind = value; ui.refresh(); },
  };
}

test("Save now is never hidden: it is disabled with the reason it cannot be used", () => {
  const harness = saveHarness();
  try {
    const { doc } = harness;
    const button = node(doc, "save-now-btn");
    assert.equal(button.hidden, false, "the button is always on screen");
    assert.equal(button.disabled, false, "the host may save at once");

    harness.setHost(false);
    assert.equal(button.disabled, true);
    assert.equal(button.hidden, false);
    assert.equal(node(doc, "save-now-reason").textContent, "Only the host can save the game.");

    harness.setHost(true);
    harness.setInGame(false);
    assert.equal(button.disabled, true);
    assert.equal(node(doc, "save-now-reason").textContent, "Start a lobby game to save it.");

    harness.setRoomKind("test");
    assert.equal(node(doc, "save-now-reason").textContent, "Saving is only for online lobby games.");

    harness.setRoomKind("normal");
    harness.setInGame(true);
    harness.setConnected(false);
    assert.equal(node(doc, "save-now-reason").textContent, "Connect to the game server first.");
  } finally {
    harness.window.close();
  }
});

test("Save now sends the order and reports the time and size", () => {
  const harness = saveHarness();
  try {
    const { doc } = harness;
    node(doc, "save-now-btn").click();
    assert.deepEqual(plain(harness.sent), [{ t: "gameSaveNow" }]);
    assert.match(node(doc, "save-now-reason").textContent, /Saving/);

    harness.ui.handleMessage({
      t: "saveStatus",
      ok: true,
      text: "Saved at 12:34 UTC (86 KB)",
      savedAtMs: SAVED_AT,
      bytes: 88_064,
    });
    assert.equal(node(doc, "save-now-reason").textContent, "Last save 12:00, 86 KB");
    assert.match(node(doc, "dev-save-info-text").textContent, /86 KB/);
    assert.ok(harness.debug.some((line) => /Save: Saved at/.test(line)));

    // A refusal is shown in the same place, never as a silent failure.
    harness.ui.handleMessage({ t: "saveStatus", ok: false, text: "Only the host can save the game." });
    assert.equal(node(doc, "save-now-reason").textContent, "Only the host can save the game.");

    // The Developer sheet asks the room for the stored save's time and size.
    node(doc, "dev-save-info").click();
    assert.deepEqual(plain(harness.sent.at(-1)), { t: "gameSaveInfo" });
    harness.ui.handleMessage({
      t: "saveInfo",
      text: "Last save 12:05 UTC, 90 KB in 2 pieces",
      savedAtMs: SAVED_AT + 300_000,
      bytes: 92_160,
      chunks: 2,
      fallback: "",
    });
    assert.match(node(doc, "dev-save-info-text").textContent, /90 KB in 2 pieces/);
  } finally {
    harness.window.close();
  }
});

test("the Developer Save now button obeys the same rule and is visible", () => {
  const harness = saveHarness();
  try {
    const { doc } = harness;
    assert.equal(node(doc, "dev-save-now").hidden, false);
    assert.equal(node(doc, "dev-save-info").hidden, false);
    harness.setHost(false);
    assert.equal(node(doc, "dev-save-now").disabled, true);
    assert.equal(node(doc, "dev-save-now").hidden, false);
    harness.setHost(true);
    node(doc, "dev-save-now").click();
    assert.deepEqual(plain(harness.sent.at(-1)), { t: "gameSaveNow" });
  } finally {
    harness.window.close();
  }
});

interface LobbyHarness {
  window: any;
  doc: any;
  ui: any;
  sent: Array<Record<string, unknown>>;
}

function lobbyHarness(): LobbyHarness {
  const { window, doc } = page();
  const sent: Array<Record<string, unknown>> = [];
  const ui = window.LobbyUi.createLobbyUi(doc, {
    signedIn: () => true,
    openAccount: () => {},
    createGame: async () => ({}),
    lookupGame: async () => ({}),
    enterRoom: () => {},
    leaveRoom: () => {},
    send: (message: Record<string, unknown>) => { sent.push(message); },
  });
  return { window, doc, ui, sent };
}

function savedSnapshot(missing: number): any {
  return {
    code: "ABCDE",
    you: "saved-1",
    hostId: "saved-1",
    players: [
      {
        id: "saved-1", name: "Captain Anne", navy: "British",
        flagshipName: "Victory", ready: false, host: true, present: true,
      },
      {
        id: "saved-2", name: "Captain Bob", navy: "French",
        flagshipName: "Soleil", ready: false, host: false, present: missing === 0,
      },
    ],
    items: false,
    ai: false,
    minNavies: 2,
    startReason: missing > 0 ? `${missing} player${missing === 1 ? " is" : "s are"} missing` : "Every player must be ready.",
    saved: {
      savedAtMs: SAVED_AT,
      gameMs: 37 * 60_000,
      missing,
      missingNames: missing > 0 ? ["Captain Bob"] : [],
    },
  };
}

test("a lobby opened from a save is marked Saved game and counts missing players", () => {
  const harness = lobbyHarness();
  try {
    const { doc, ui } = harness;
    ui.handleMessage({ t: "lobby", lobby: savedSnapshot(1) });
    const badge = node(doc, "lobby-saved-badge");
    assert.equal(badge.hidden, false, "the Saved game badge is shown");
    assert.equal(node(doc, "lobby-saved-detail").hidden, false);
    assert.match(node(doc, "lobby-saved-detail").textContent, /Clock 37m/);
    assert.match(node(doc, "lobby-saved-detail").textContent, /1 player is missing: Captain Bob/);
    assert.equal(node(doc, "lobby-start").disabled, true);
    assert.equal(node(doc, "lobby-start-reason").textContent, "1 player is missing");
    assert.equal(node(doc, "lobby-start").hidden, false, "the start button is never hidden");

    // Locked slots: navies and the flagship name cannot be changed.
    const navyButton = doc.querySelector('.lobby-navy-pick[data-navy="Dutch"]') as any;
    assert.equal(navyButton.disabled, true);
    assert.match(doc.querySelector(".lobby-navy-reason").textContent, /keeps every navy/);
    assert.equal(node(doc, "lobby-flagship").disabled, true);
    assert.match(node(doc, "lobby-flagship-reason").textContent, /keeps every navy/);

    // The absent captain is shown as not here, and keeps a row.
    const absent = doc.querySelector(".lobby-player-absent");
    assert.ok(absent, "the missing captain still has a row");
    assert.match(absent.textContent, /Not here/);

    // Everyone here: no missing line, the ready rule takes over.
    ui.handleMessage({ t: "lobby", lobby: savedSnapshot(0) });
    assert.match(node(doc, "lobby-saved-detail").textContent, /Every original captain is here/);
    assert.equal(node(doc, "lobby-start-reason").textContent, "Every player must be ready.");

    // A fresh lobby is not marked as a saved game.
    const fresh = savedSnapshot(0);
    delete (fresh as any).saved;
    fresh.players = fresh.players.map((player: any) => ({ ...player, present: undefined }));
    ui.handleMessage({ t: "lobby", lobby: fresh });
    assert.equal(node(doc, "lobby-saved-badge").hidden, true);
    assert.equal(node(doc, "lobby-saved-detail").hidden, true);
  } finally {
    harness.window.close();
  }
});

test("an update never closes a sheet that is open", async () => {
  const { window, doc } = page();
  try {
    const menu = node(doc, "menu-panel");
    menu.hidden = false;
    const ui = window.MyGamesUi.createMyGamesUi(doc, {
      signedIn: () => true,
      list: async () => ({ games: [row("ABCDE", "British")] }),
      open: async () => ({}),
      leave: async () => ({}),
      enterRoom: () => {},
      onDebug: () => {},
      onMessage: () => {},
    });
    ui.refresh();
    await new Promise((done) => setTimeout(done, 0));
    const save = window.GameSaveUi.createGameSaveUi(doc, {
      send: () => true,
      onDebug: () => {},
      roomKind: () => "normal",
      inLobbyGame: () => true,
      connected: () => true,
      isHost: () => true,
    });
    save.handleMessage({ t: "saveStatus", ok: true, text: "Saved.", savedAtMs: SAVED_AT, bytes: 1024 });
    ui.render([row("FGHJK", "French")]);
    assert.equal(menu.hidden, false, "the open Menu sheet stays open");
    assert.equal(doc.querySelectorAll(".my-game").length, 1, "the list itself still updates");
  } finally {
    window.close();
  }
});

test("the saved game screens fit a 360 by 800 phone", async () => {
  const { window, doc } = page();
  try {
    const ui = window.MyGamesUi.createMyGamesUi(doc, {
      signedIn: () => true,
      list: async () => ({ games: [row("ABCDE", "British"), row("FGHJK", "French")] }),
      open: async () => ({}),
      leave: async () => ({}),
      enterRoom: () => {},
      onDebug: () => {},
      onMessage: () => {},
    });
    ui.refresh();
    await new Promise((done) => setTimeout(done, 0));
    const save = window.GameSaveUi.createGameSaveUi(doc, {
      send: () => true,
      onDebug: () => {},
      roomKind: () => "normal",
      inLobbyGame: () => true,
      connected: () => true,
      isHost: () => true,
    });
    const lobby = window.LobbyUi.createLobbyUi(doc, {
      signedIn: () => true,
      openAccount: () => {},
      createGame: async () => ({}),
      lookupGame: async () => ({}),
      enterRoom: () => {},
      leaveRoom: () => {},
      send: () => {},
    });
    lobby.handleMessage({ t: "lobby", lobby: savedSnapshot(1) });
    assert.deepEqual(plain(ui.audit(360, 800)), [], "My games fits 360x800");
    assert.deepEqual(plain(save.audit(360, 800)), [], "the save controls fit 360x800");
    assert.deepEqual(plain(lobby.audit(360, 800)), [], "the saved lobby fits 360x800");
    assert.deepEqual(plain(ui.audit(1366, 768)), [], "My games fits a desktop too");
    assert.deepEqual(plain(save.audit(1366, 768)), []);
  } finally {
    window.close();
  }
});
