// 4C-fix-1: Remove asks first, and the vote banner lists every captain live.
// The real client modules run in jsdom; only the network sender is a fake.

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

const lobbyCode = await bundleModule("client/lobby.ts", "LobbyUi");
const returnCode = await bundleModule("client/returnToLobby.ts", "ReturnLobbyUi");

function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function node(doc: any, id: string): any {
  const found = doc.getElementById(id);
  assert.ok(found, `#${id} exists`);
  return found;
}

function lobbySnapshot(overrides: Record<string, unknown> = {}): any {
  return {
    code: "ABCDE",
    you: "p1",
    hostId: "p1",
    players: [
      {
        id: "p1", name: "Captain Anne", navy: "British", flagshipName: "Victory",
        ready: false, host: true,
      },
      {
        id: "p2", name: "Captain Bob", navy: "French", flagshipName: "Soleil",
        ready: false, host: false,
      },
      {
        id: "p3", name: "Captain Carol", navy: "Dutch", flagshipName: "Vrijheid",
        ready: false, host: false,
      },
    ],
    items: false,
    ai: false,
    minNavies: 2,
    startReason: "Every player must be ready.",
    ...overrides,
  };
}

interface LobbyHarness {
  window: any;
  doc: any;
  ui: any;
  sent: Array<Record<string, unknown>>;
  left: number;
}

function lobbyPage(): LobbyHarness {
  const dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only" });
  dom.window.eval(lobbyCode);
  const sent: Array<Record<string, unknown>> = [];
  let left = 0;
  const ui = (dom.window as any).LobbyUi.createLobbyUi(dom.window.document, {
    signedIn: () => true,
    openAccount: () => {},
    createGame: async () => ({}),
    lookupGame: async () => ({}),
    enterRoom: () => {},
    leaveRoom: () => { left += 1; },
    send: (message: Record<string, unknown>) => { sent.push(message); },
  });
  return {
    window: dom.window,
    doc: dom.window.document,
    ui,
    sent,
    get left() { return left; },
  };
}

interface ReturnHarness {
  window: any;
  doc: any;
  ui: any;
  sent: Array<Record<string, unknown>>;
  debug: string[];
  stop(): void;
}

function returnPage(): ReturnHarness {
  const dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only" });
  dom.window.eval(returnCode);
  const sent: Array<Record<string, unknown>> = [];
  const debug: string[] = [];
  const ui = (dom.window as any).ReturnLobbyUi.createReturnToLobbyUi(dom.window.document, {
    send: (message: Record<string, unknown>) => { sent.push(message); return true; },
    onDebug: (text: string) => { debug.push(text); },
    roomKind: () => "normal",
    inLobbyGame: () => true,
    connected: () => true,
  });
  return {
    window: dom.window,
    doc: dom.window.document,
    ui,
    sent,
    debug,
    stop: () => ui.stop(),
  };
}

test("Remove asks first: Confirm removes, Cancel changes nothing", () => {
  const harness = lobbyPage();
  try {
    const { doc, ui } = harness;
    ui.handleMessage({ t: "lobby", lobby: lobbySnapshot() });
    const sheet = node(doc, "lobby-remove-confirm");
    assert.equal(sheet.hidden, true, "the question is closed until Remove is pressed");

    const removeBob = doc.querySelector('[data-remove="p2"]');
    assert.ok(removeBob, "the host sees a Remove button for every other captain");
    removeBob.click();
    assert.equal(sheet.hidden, false, "Remove asks first");
    assert.equal(node(doc, "lobby-remove-question").textContent, "Remove Captain Bob from the lobby?");

    node(doc, "lobby-remove-no").click();
    assert.equal(sheet.hidden, true, "Cancel closes the question");
    assert.deepEqual(plain(harness.sent), [], "Cancel removes nobody");

    removeBob.click();
    node(doc, "lobby-remove-yes").click();
    assert.equal(sheet.hidden, true);
    assert.deepEqual(plain(harness.sent), [{ t: "lobbyKick", player: "p2" }],
      "Confirm sends the removal by the captain's id");
  } finally {
    harness.window.close();
  }
});

test("an open Remove question is never wiped by a lobby update", () => {
  const harness = lobbyPage();
  try {
    const { doc, ui } = harness;
    ui.handleMessage({ t: "lobby", lobby: lobbySnapshot() });
    doc.querySelector('[data-remove="p3"]').click();
    assert.equal(node(doc, "lobby-remove-confirm").hidden, false);
    ui.handleMessage({ t: "lobby", lobby: lobbySnapshot({ startReason: "1 player is missing" }) });
    assert.equal(node(doc, "lobby-remove-confirm").hidden, false, "the question stays open");
    assert.equal(node(doc, "lobby-remove-question").textContent, "Remove Captain Carol from the lobby?");
    node(doc, "lobby-remove-yes").click();
    assert.deepEqual(plain(harness.sent), [{ t: "lobbyKick", player: "p3" }]);
  } finally {
    harness.window.close();
  }
});

test("Remove is never hidden: a non-host sees it disabled with the reason", () => {
  const harness = lobbyPage();
  try {
    const { doc, ui } = harness;
    ui.handleMessage({ t: "lobby", lobby: lobbySnapshot({ you: "p2" }) });
    const removeHost = doc.querySelector('[data-remove="p1"]');
    assert.ok(removeHost, "the button exists for a non-host too");
    assert.equal(removeHost.hidden, false, "the button is never hidden");
    assert.equal(removeHost.disabled, true);
    assert.match(doc.querySelector(".lobby-inline-reason")?.textContent ?? "", /Only the host/);
    removeHost.click();
    assert.equal(node(doc, "lobby-remove-confirm").hidden, true,
      "a refused Remove never asks a useless question");
    assert.deepEqual(plain(harness.sent), []);
    assert.equal(doc.querySelector('[data-remove="p2"]'), null,
      "a captain's own row has Leave, not Remove");
  } finally {
    harness.window.close();
  }
});

test("a removed captain is sent to the Captain's orders screen with the message", () => {
  const harness = lobbyPage();
  try {
    const { doc, ui } = harness;
    ui.handleMessage({ t: "lobby", lobby: lobbySnapshot({ you: "p2" }) });
    assert.equal(ui.visibleScreen(), "lobby");
    ui.handleMessage({ t: "lobbyKicked", text: "The host removed you from the lobby" });
    assert.equal(ui.visibleScreen(), "home");
    assert.equal(node(doc, "home-title").textContent, "Captain's orders");
    assert.equal(node(doc, "home-message").textContent, "The host removed you from the lobby");
    assert.equal(harness.left, 1, "the room connection is closed");
  } finally {
    harness.window.close();
  }
});

test("the requester's banner lists every captain with Waiting, Agreed or Declined", () => {
  const harness = returnPage();
  try {
    const { doc, ui } = harness;
    const expiresAtMs = Date.now() + 60_000;
    ui.handleMessage({
      t: "returnSent",
      requesterName: "Captain Anne",
      expiresAtMs,
      voters: [
        { name: "Captain Anne", state: "agreed" },
        { name: "Captain Bob", state: "waiting" },
        { name: "Captain Carol", state: "waiting" },
      ],
    });
    const banner = node(doc, "return-lobby-banner");
    assert.equal(banner.hidden, false);
    const list = node(doc, "return-lobby-voters");
    assert.equal(list.hidden, false);
    const rows = () => [...list.querySelectorAll("li")].map((row: any) => ({
      name: row.querySelector(".return-voter-name").textContent,
      state: row.querySelector(".return-voter-state").textContent,
    }));
    assert.deepEqual(plain(rows()), [
      { name: "Captain Anne", state: "Agreed" },
      { name: "Captain Bob", state: "Waiting" },
      { name: "Captain Carol", state: "Waiting" },
    ]);

    ui.handleMessage({
      t: "returnBanner",
      voters: [
        { name: "Captain Anne", state: "agreed" },
        { name: "Captain Bob", state: "agreed" },
        { name: "Captain Carol", state: "declined" },
      ],
    });
    assert.deepEqual(plain(rows().map((row: any) => row.state)), ["Agreed", "Agreed", "Declined"]);
    assert.ok(harness.debug.some((line) => /Every captain has answered/.test(line)),
      "the answers reach the Debug log");

    ui.handleMessage({
      t: "returnResult",
      agreed: false,
      text: "Captain Carol declined",
      mine: true,
      cooldownUntilMs: Date.now() + 120_000,
    });
    assert.equal(list.hidden, true, "the list goes away with the result");
    assert.equal(node(doc, "return-lobby-banner-text").textContent, "Captain Carol declined");
  } finally {
    harness.stop();
    harness.window.close();
  }
});

test("the remove question and the vote banner fit a 360 by 800 phone", () => {
  const harness = lobbyPage();
  const votes = returnPage();
  try {
    harness.window.innerWidth = 360;
    harness.window.innerHeight = 800;
    harness.ui.handleMessage({ t: "lobby", lobby: lobbySnapshot() });
    assert.deepEqual(plain(harness.ui.audit(360, 800)), [], "the lobby fits 360x800");
    harness.doc.querySelector('[data-remove="p2"]').click();
    assert.deepEqual(plain(harness.ui.audit(360, 800)), [],
      "the open remove question fits 360x800");

    votes.ui.handleMessage({
      t: "returnSent",
      requesterName: "Captain Anne",
      expiresAtMs: Date.now() + 60_000,
      voters: [
        { name: "Captain Anne", state: "agreed" },
        { name: "Captain Bob", state: "waiting" },
        { name: "Captain Carol", state: "waiting" },
        { name: "Captain Dave", state: "declined" },
      ],
    });
    assert.deepEqual(plain(votes.ui.audit(360, 800)), [], "the vote banner fits 360x800");
    assert.deepEqual(plain(votes.ui.audit(740, 360)), [], "the vote banner fits a short screen");
  } finally {
    votes.stop();
    votes.window.close();
    harness.window.close();
  }
});
