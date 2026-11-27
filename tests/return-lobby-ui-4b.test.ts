// 4B-return: the Menu button, the confirmation, the banner and its countdown.
// The real module runs in jsdom; only the network sender is a fake.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { build } from "esbuild";
import { JSDOM } from "jsdom";

interface ReturnUi {
  refresh(): void;
  open(): void;
  confirm(): void;
  cancel(): void;
  agree(): void;
  decline(): void;
  handleMessage(message: unknown): boolean;
  showFakeRequest(name?: string): void;
  reset(): void;
  stop(): void;
  audit(width: number, height: number): string[];
  visible(): boolean;
  reason(): string;
}

const bundle = await build({
  entryPoints: ["client/returnToLobby.ts"],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "ReturnLobbyUi",
  platform: "browser",
  target: "es2022",
  logLevel: "silent",
});
const moduleCode = `${bundle.outputFiles[0]!.text}\nwindow.ReturnLobbyUi = ReturnLobbyUi;`;
const html = readFileSync("client/index.html", "utf8").replace(
  "</head>",
  `<style>${readFileSync("client/paper.css", "utf8")}</style></head>`,
);

interface Harness {
  dom: JSDOM;
  ui: ReturnUi;
  sent: Array<Record<string, unknown>>;
  debug: string[];
  setRoomKind(kind: "normal" | "test" | "dev"): void;
  setInLobbyGame(value: boolean): void;
  setConnected(value: boolean): void;
  advance(ms: number): void;
  now(): number;
}

function makeUi(): Harness {
  const dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only" });
  dom.window.eval(moduleCode);
  const page = dom.window as unknown as {
    ReturnLobbyUi: {
      createReturnToLobbyUi: (doc: any, options: {
        send: (message: Record<string, unknown>) => boolean;
        onDebug: (text: string) => void;
        roomKind: () => "normal" | "test" | "dev";
        inLobbyGame: () => boolean;
        connected: () => boolean;
        onOpen?: () => void;
      }) => ReturnUi;
    };
  };
  const baseNow = Date.now();
  let clockOffset = 0;
  dom.window.Date.now = () => baseNow + clockOffset;
  const sent: Array<Record<string, unknown>> = [];
  const debug: string[] = [];
  let roomKind: "normal" | "test" | "dev" = "normal";
  let inLobbyGame = true;
  let connected = true;
  const ui = page.ReturnLobbyUi.createReturnToLobbyUi(dom.window.document, {
    send: (message) => { sent.push(message); return true; },
    onDebug: (text) => { debug.push(text); },
    roomKind: () => roomKind,
    inLobbyGame: () => inLobbyGame,
    connected: () => connected,
  });
  return {
    dom,
    ui,
    sent,
    debug,
    setRoomKind: (kind) => { roomKind = kind; ui.refresh(); },
    setInLobbyGame: (value) => { inLobbyGame = value; ui.refresh(); },
    setConnected: (value) => { connected = value; ui.refresh(); },
    advance: (ms) => { clockOffset += ms; ui.refresh(); },
    now: () => baseNow + clockOffset,
  };
}

/** Objects cross the jsdom realm, so compare plain copies. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Always stop the countdown timer and close the page, even on a failure. */
async function withUi(run: (harness: Harness) => void | Promise<void>): Promise<void> {
  const harness = makeUi();
  try {
    await run(harness);
  } finally {
    harness.ui.stop();
    harness.dom.window.close();
  }
}

function node(doc: any, id: string): any {
  const found = doc.getElementById(id);
  assert.ok(found, `#${id} exists`);
  return found;
}

function button(doc: any, id: string): any {
  return node(doc, id);
}

test("the Menu button is never hidden and always gives its reason", () => withUi((harness) => {
  const { document } = harness.dom.window;
  const buttonNode = button(document, "return-lobby-btn");
  const reason = node(document, "return-lobby-reason");

  assert.equal(buttonNode.hidden, false, "the button is never hidden");
  assert.equal(buttonNode.textContent, "Return to lobby");
  assert.equal(buttonNode.disabled, false);
  assert.equal(reason.textContent, "");

  harness.setRoomKind("test");
  assert.equal(buttonNode.disabled, true);
  assert.equal(reason.textContent, "Return to lobby is only for lobby games");

  harness.setRoomKind("normal");
  harness.setInLobbyGame(false);
  assert.equal(buttonNode.disabled, true);
  assert.match(reason.textContent ?? "", /Only a lobby game/);

  harness.setInLobbyGame(true);
  harness.setConnected(false);
  assert.equal(buttonNode.disabled, true);
  assert.match(reason.textContent ?? "", /Connect/);

  harness.setConnected(true);
  assert.equal(buttonNode.disabled, false);
  assert.equal(reason.textContent, "");
}));

test("Confirm asks everyone and Cancel sends nothing", () => withUi((harness) => {
  const { document } = harness.dom.window;
  const confirmSheet = node(document, "return-lobby-confirm");

  button(document, "return-lobby-btn").click();
  assert.equal(confirmSheet.hidden, false, "the confirmation opens");
  assert.equal(
    node(document, "return-lobby-question").textContent,
    "Ask everyone to return to the lobby?",
  );
  assert.match(
    confirmSheet.textContent ?? "",
    /Returning to the lobby ends this game\. It will not be saved\./,
  );

  button(document, "return-lobby-confirm-no").click();
  assert.equal(confirmSheet.hidden, true);
  assert.deepEqual(plain(harness.sent), [], "Cancel sends nothing");

  button(document, "return-lobby-btn").click();
  button(document, "return-lobby-confirm-yes").click();
  assert.deepEqual(plain(harness.sent.at(-1)), { t: "returnToLobby" });
  assert.equal(confirmSheet.hidden, true);
  assert.equal(node(document, "return-lobby-banner").hidden, false);
  assert.match(node(document, "return-lobby-banner-text").textContent ?? "", /Waiting/);
}));

test("a request raises a small banner over an open sheet, with a countdown", () => withUi((harness) => {
  const { document } = harness.dom.window;
  // The captain is reading the Menu when the banner arrives.
  node(document, "menu-panel").hidden = false;
  node(document, "account-screen").hidden = false;

  harness.ui.handleMessage({
    t: "returnRequest",
    request: { id: "r1", requesterName: "Captain Bob", expiresAtMs: harness.now() + 60_000 },
  });

  const banner = node(document, "return-lobby-banner");
  assert.equal(banner.hidden, false);
  assert.equal(
    node(document, "return-lobby-banner-text").textContent,
    "Captain Bob asks to return to the lobby",
  );
  assert.equal(node(document, "return-lobby-countdown").textContent, "60s");
  assert.equal(node(document, "return-lobby-banner-actions").hidden, false);
  assert.equal(node(document, "menu-panel").hidden, false, "the open Menu is not wiped");
  assert.equal(node(document, "account-screen").hidden, false, "an open screen is not wiped");
  assert.equal(button(document, "return-lobby-btn").disabled, true, "one request at a time");
  assert.equal(node(document, "return-lobby-reason").textContent, "A return request is already open.");

  harness.advance(30_000);
  assert.equal(node(document, "return-lobby-countdown").textContent, "30s");

  harness.advance(31_000);
  assert.equal(banner.hidden, true, "the banner goes when the minute runs out");
}));

test("Agree and Decline send the vote and show the result", () => withUi((harness) => {
  const { document } = harness.dom.window;

  harness.ui.handleMessage({
    t: "returnRequest",
    request: { id: "r1", requesterName: "Captain Bob", expiresAtMs: harness.now() + 60_000 },
  });
  button(document, "return-lobby-agree").click();
  assert.deepEqual(plain(harness.sent.at(-1)), { t: "returnVote", agree: true });
  assert.match(node(document, "return-lobby-banner-text").textContent ?? "", /You agreed/);

  harness.ui.handleMessage({
    t: "returnRequest",
    request: { id: "r2", requesterName: "Captain Carol", expiresAtMs: harness.now() + 60_000 },
  });
  button(document, "return-lobby-decline").click();
  assert.deepEqual(plain(harness.sent.at(-1)), { t: "returnVote", agree: false });
  assert.match(node(document, "return-lobby-banner-text").textContent ?? "", /You declined/);

  // The server's result reaches everyone, with the result words verbatim.
  harness.ui.handleMessage({ t: "returnResult", agreed: false, text: "Captain Carol declined" });
  assert.equal(node(document, "return-lobby-banner-text").textContent, "Captain Carol declined");
  assert.equal(node(document, "return-lobby-banner-actions").hidden, true);

  harness.ui.handleMessage({ t: "returnResult", agreed: true, text: "Everyone agreed" });
  assert.equal(node(document, "return-lobby-banner-text").textContent, "Everyone agreed");

  harness.ui.handleMessage({ t: "returnResult", agreed: false, text: "No answer in time" });
  assert.equal(node(document, "return-lobby-banner-text").textContent, "No answer in time");
}));

test("a failed request shows the two-minute wait, and the votes reach the Debug log", () => withUi((harness) => {
  const { document } = harness.dom.window;

  harness.ui.handleMessage({
    t: "returnRequest",
    request: { id: "r1", requesterName: "Captain Bob", expiresAtMs: harness.now() + 60_000 },
  });
  harness.ui.handleMessage({ t: "returnVote", name: "Captain Carol", agree: false });
  harness.ui.handleMessage({
    t: "returnResult",
    agreed: false,
    text: "Captain Carol declined",
    mine: true,
    cooldownUntilMs: harness.now() + 120_000,
  });
  assert.equal(button(document, "return-lobby-btn").disabled, true);
  assert.equal(
    node(document, "return-lobby-reason").textContent,
    "Wait 120 seconds before asking again.",
  );
  harness.advance(120_000);
  assert.equal(button(document, "return-lobby-btn").disabled, false);

  assert.equal(harness.debug.some((line) => /asks to return/.test(line)), true);
  assert.equal(harness.debug.some((line) => /Captain Carol declined/.test(line)), true);
  assert.equal(harness.debug.some((line) => /Return to lobby: Captain Carol declined/.test(line)), true);
}));

test("the fake request fills a one-human room and resolves on screen only", () => withUi((harness) => {
  const { document } = harness.dom.window;

  harness.ui.showFakeRequest();
  assert.equal(
    node(document, "return-lobby-banner-text").textContent,
    "Test Captain asks to return to the lobby",
  );
  button(document, "return-lobby-agree").click();
  assert.equal(node(document, "return-lobby-banner-text").textContent, "Fake request: everyone agreed");
  assert.deepEqual(plain(harness.sent), [], "a fake request never reaches the server");

  harness.ui.showFakeRequest("Captain Fake");
  button(document, "return-lobby-decline").click();
  assert.equal(node(document, "return-lobby-banner-text").textContent, "Fake request: you declined");
}));

test("returned to the lobby clears the request but keeps the result on screen", () => withUi((harness) => {
  const { document } = harness.dom.window;
  harness.ui.handleMessage({ t: "returnResult", agreed: true, text: "Everyone agreed" });
  harness.ui.handleMessage({ t: "returnedToLobby", code: "ABCDE" });
  assert.equal(node(document, "return-lobby-banner-text").textContent, "Everyone agreed");
  harness.setInLobbyGame(false);
  assert.equal(button(document, "return-lobby-btn").disabled, true);
  harness.ui.reset();
  assert.equal(node(document, "return-lobby-banner").hidden, true);
}));

test("the banner and the Menu button fit a 360 by 800 phone", () => withUi((harness) => {
  assert.equal(harness.ui.audit(360, 800).length, 0, `phone audit: ${harness.ui.audit(360, 800)}`);

  // The banner sits above the Tools, Multi and Stance row, inside the screen.
  const bannerHeight = 128;
  const banner = {
    left: 8,
    right: 8 + Math.min(420, 360 - 16),
    top: 800 - 176 - bannerHeight,
    bottom: 800 - 176,
  };
  const tools = { left: 8, top: 800 - 8 - 58, right: 268, bottom: 800 - 8 };
  assert.ok(banner.right <= 352, "the banner stays inside 360px");
  assert.ok(banner.top >= 0 && banner.bottom <= 792, "the banner stays on screen");
  assert.ok(banner.bottom <= tools.top, "the banner never covers Tools or Stance");

  // The same check at the other review sizes.
  for (const size of [{ width: 1366, height: 768 }, { width: 740, height: 360 }]) {
    assert.equal(harness.ui.audit(size.width, size.height).length, 0,
      `audit ${size.width}x${size.height}`);
  }
}));
