// 4B-return: the "Return to lobby" button, its confirmation and the banner
// every other captain sees.
//
// The banner is a small fixed strip, never a full page: an open sheet stays
// open underneath it. The countdown is real time, from the shared settings.

import { settings } from "@naval/shared/settings";
import { fixedGameSlots } from "@naval/shared/screen-3k";

/** How long a result line stays on screen. Not a game rule. */
const RESULT_VISIBLE_MS = 6_000;
/** The banner sits this far above the bottom edge, clear of Tools and Stance. */
const BANNER_LIFT_PX = 176;
/** The tallest the compact banner is allowed to grow, for the layout audit. */
const BANNER_HEIGHT_PX = 176;
/** The widest the banner grows, matching `.return-banner` in paper.css. */
const BANNER_MAX_WIDTH_PX = 420;

/** One captain in the requester's banner, with their live answer. */
export interface ReturnVoterRow {
  name: string;
  state: "agreed" | "waiting" | "declined";
}

export type ReturnBannerState =
  | { kind: "request"; requesterName: string; expiresAtMs: number; fake: boolean }
  | { kind: "wait"; text: string; expiresAtMs: number; voters?: ReturnVoterRow[] }
  | { kind: "result"; text: string; untilMs: number };

export interface ReturnToLobbyUiOptions {
  /** The client's own order sender, so a refusal still shows its reason. */
  send: (message: Record<string, unknown>) => boolean;
  /** One line for the Debug log. Never pass anything private here. */
  onDebug: (text: string) => void;
  roomKind: () => "normal" | "test" | "dev";
  /** True while this page is in a started game that has a lobby behind it. */
  inLobbyGame: () => boolean;
  connected: () => boolean;
  /** Called before the confirmation opens, so the Menu can step aside. */
  onOpen?: () => void;
}

export interface ReturnToLobbyUi {
  refresh: () => void;
  open: () => void;
  confirm: () => void;
  cancel: () => void;
  agree: () => void;
  decline: () => void;
  handleMessage: (message: unknown) => boolean;
  showFakeRequest: (name?: string) => void;
  reset: () => void;
  stop: () => void;
  audit: (width: number, height: number) => string[];
  visible: () => boolean;
  reason: () => string;
}

function byId<T extends HTMLElement>(doc: Document, id: string): T {
  const node = doc.getElementById(id);
  if (!node) throw new Error(`Return to lobby is missing #${id}`);
  return node as T;
}

function overlaps(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
    Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1;
}

export function createReturnToLobbyUi(
  doc: Document,
  options: ReturnToLobbyUiOptions,
): ReturnToLobbyUi {
  const button = byId<HTMLButtonElement>(doc, "return-lobby-btn");
  const reasonLine = byId<HTMLElement>(doc, "return-lobby-reason");
  const confirmSheet = byId<HTMLElement>(doc, "return-lobby-confirm");
  const confirmYes = byId<HTMLButtonElement>(doc, "return-lobby-confirm-yes");
  const confirmNo = byId<HTMLButtonElement>(doc, "return-lobby-confirm-no");
  const banner = byId<HTMLElement>(doc, "return-lobby-banner");
  const bannerText = byId<HTMLElement>(doc, "return-lobby-banner-text");
  const bannerCountdown = byId<HTMLElement>(doc, "return-lobby-countdown");
  const bannerVoters = byId<HTMLElement>(doc, "return-lobby-voters");
  const bannerActions = byId<HTMLElement>(doc, "return-lobby-banner-actions");
  const agreeButton = byId<HTMLButtonElement>(doc, "return-lobby-agree");
  const declineButton = byId<HTMLButtonElement>(doc, "return-lobby-decline");

  let state: ReturnBannerState | null = null;
  let cooldownUntilMs = 0;
  let timer = 0;

  function cooldownSeconds(): number {
    return Math.max(0, Math.ceil((cooldownUntilMs - Date.now()) / 1_000));
  }

  function reason(): string {
    const kind = options.roomKind();
    if (kind !== "normal") return "Return to lobby is only for lobby games";
    if (!options.inLobbyGame()) return "Only a lobby game can return to the lobby.";
    if (!options.connected()) return "Connect to the game server first.";
    if (state?.kind === "request") return "A return request is already open.";
    if (state?.kind === "wait") return "Waiting for the other captains…";
    const wait = cooldownSeconds();
    if (wait > 0) {
      return `Wait ${wait} second${wait === 1 ? "" : "s"} before asking again.`;
    }
    return "";
  }

  function showResult(text: string): void {
    state = { kind: "result", text, untilMs: Date.now() + RESULT_VISIBLE_MS };
  }

  function renderBanner(): void {
    if (!state) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    banner.dataset.mode = state.kind;
    bannerText.textContent = state.kind === "request"
      ? `${state.requesterName} asks to return to the lobby`
      : state.text;
    if (state.kind === "result") {
      bannerCountdown.textContent = "";
      bannerActions.hidden = true;
      bannerVoters.hidden = true;
    } else {
      const left = Math.max(0, Math.ceil((state.expiresAtMs - Date.now()) / 1_000));
      bannerCountdown.textContent = `${left}s`;
      bannerActions.hidden = state.kind !== "request";
      renderVoters(state.kind === "wait" ? state.voters ?? [] : []);
    }
  }

  /** The requester sees every asked captain and their answer, live. */
  function renderVoters(rows: ReturnVoterRow[]): void {
    if (rows.length === 0) {
      bannerVoters.hidden = true;
      bannerVoters.replaceChildren();
      return;
    }
    bannerVoters.hidden = false;
    bannerVoters.replaceChildren();
    for (const row of rows) {
      const item = doc.createElement("li");
      item.dataset.state = row.state;
      const name = doc.createElement("span");
      name.className = "return-voter-name";
      name.textContent = row.name;
      const answer = doc.createElement("span");
      answer.className = "return-voter-state";
      answer.textContent = row.state === "agreed"
        ? "Agreed"
        : row.state === "declined" ? "Declined" : "Waiting";
      item.append(name, answer);
      bannerVoters.append(item);
    }
  }

  function voterRows(message: unknown): ReturnVoterRow[] {
    const raw = (message as { voters?: unknown }).voters;
    if (!Array.isArray(raw)) return [];
    const rows: ReturnVoterRow[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const name = (entry as { name?: unknown }).name;
      const state = (entry as { state?: unknown }).state;
      rows.push({
        name: typeof name === "string" && name ? name : "A captain",
        state: state === "agreed" || state === "declined" ? state : "waiting",
      });
    }
    return rows;
  }

  function clearTimer(): void {
    if (timer === 0) return;
    doc.defaultView?.clearInterval(timer);
    timer = 0;
  }

  function syncTimer(): void {
    const needed = state !== null || cooldownSeconds() > 0;
    if (needed && timer === 0) {
      timer = (doc.defaultView?.setInterval(refresh, 500) ?? 0) as unknown as number;
    } else if (!needed && timer !== 0) {
      clearTimer();
    }
  }

  function refresh(): void {
    const now = Date.now();
    if (state && state.kind !== "result" && now >= state.expiresAtMs) state = null;
    if (state?.kind === "result" && now >= state.untilMs) state = null;
    if (cooldownUntilMs > 0 && now >= cooldownUntilMs) cooldownUntilMs = 0;
    const text = reason();
    button.disabled = text !== "";
    reasonLine.textContent = text;
    renderBanner();
    syncTimer();
  }

  function open(): void {
    if (button.disabled) return;
    options.onOpen?.();
    confirmSheet.hidden = false;
    confirmYes.focus?.();
  }

  function cancel(): void {
    confirmSheet.hidden = true;
  }

  function confirm(): void {
    confirmSheet.hidden = true;
    if (!options.send({ t: "returnToLobby" })) return;
    options.onDebug("Return to lobby requested.");
    state = {
      kind: "wait",
      text: "Waiting for the other captains…",
      expiresAtMs: Date.now() + settings.lobby.returnToLobbyRequestSeconds * 1_000,
    };
    refresh();
  }

  function agree(): void {
    if (state?.kind !== "request") return;
    const request = state;
    if (request.fake) {
      showResult("Fake request: everyone agreed");
      refresh();
      return;
    }
    if (!options.send({ t: "returnVote", agree: true })) return;
    options.onDebug("You agreed to return to the lobby.");
    state = {
      kind: "wait",
      text: "You agreed. Waiting for the other captains…",
      expiresAtMs: request.expiresAtMs,
    };
    refresh();
  }

  function decline(): void {
    if (state?.kind !== "request") return;
    const request = state;
    if (request.fake) {
      showResult("Fake request: you declined");
      refresh();
      return;
    }
    if (!options.send({ t: "returnVote", agree: false })) return;
    options.onDebug("You declined to return to the lobby.");
    state = {
      kind: "wait",
      text: "You declined. Waiting for the result…",
      expiresAtMs: request.expiresAtMs,
    };
    refresh();
  }

  function showFakeRequest(name = "Test Captain"): void {
    state = {
      kind: "request",
      requesterName: name,
      expiresAtMs: Date.now() + settings.lobby.returnToLobbyRequestSeconds * 1_000,
      fake: true,
    };
    options.onDebug(`Fake return request from ${name}.`);
    refresh();
  }

  function reset(): void {
    state = null;
    cooldownUntilMs = 0;
    confirmSheet.hidden = true;
    bannerVoters.hidden = true;
    bannerVoters.replaceChildren();
    refresh();
  }

  function stop(): void {
    clearTimer();
  }

  function handleMessage(message: unknown): boolean {
    if (!message || typeof message !== "object") return false;
    const type = (message as { t?: unknown }).t;
    if (type === "returnRequest") {
      const request = (message as {
        request?: { requesterName?: unknown; expiresAtMs?: unknown };
      }).request;
      if (!request) return true;
      const name = typeof request.requesterName === "string" && request.requesterName
        ? request.requesterName
        : "A captain";
      state = {
        kind: "request",
        requesterName: name,
        expiresAtMs: typeof request.expiresAtMs === "number"
          ? request.expiresAtMs
          : Date.now() + settings.lobby.returnToLobbyRequestSeconds * 1_000,
        fake: false,
      };
      options.onDebug(`${name} asks to return to the lobby.`);
      refresh();
      return true;
    }
    if (type === "returnSent") {
      const expiresAtMs = (message as { expiresAtMs?: unknown }).expiresAtMs;
      const voters = voterRows(message);
      state = {
        kind: "wait",
        text: `Waiting for ${voters.length === 1 ? "the other captain" : "the other captains"}…`,
        expiresAtMs: typeof expiresAtMs === "number"
          ? expiresAtMs
          : Date.now() + settings.lobby.returnToLobbyRequestSeconds * 1_000,
        voters,
      };
      refresh();
      return true;
    }
    if (type === "returnBanner") {
      const voters = voterRows(message);
      if (state?.kind === "wait") {
        state = { ...state, voters };
        const waiting = voters.filter((row) => row.state === "waiting").map((row) => row.name);
        options.onDebug(waiting.length > 0
          ? `Waiting for ${waiting.join(", ")}.`
          : "Every captain has answered.");
        refresh();
      }
      return true;
    }
    if (type === "returnVote") {
      const row = message as { name?: unknown; agree?: unknown };
      const name = typeof row.name === "string" && row.name ? row.name : "A captain";
      options.onDebug(row.agree === true ? `${name} agreed.` : `${name} declined.`);
      return true;
    }
    if (type === "returnResult") {
      const row = message as {
        agreed?: unknown;
        text?: unknown;
        mine?: unknown;
        cooldownUntilMs?: unknown;
      };
      const text = typeof row.text === "string" && row.text ? row.text : "No answer in time";
      if (row.agreed !== true && row.mine === true && typeof row.cooldownUntilMs === "number") {
        cooldownUntilMs = row.cooldownUntilMs;
      }
      showResult(text);
      options.onDebug(`Return to lobby: ${text}.`);
      refresh();
      return true;
    }
    if (type === "returnedToLobby") {
      confirmSheet.hidden = true;
      options.onDebug("Returned to the lobby.");
      return true;
    }
    return false;
  }

  /** The banner and the Menu button at one screen size. */
  function audit(width: number, height: number): string[] {
    const issues: string[] = [];
    const slots = fixedGameSlots(width, height);
    const slotRect = (id: string) => {
      const slot = slots.slots.find((row) => row.id === id);
      if (!slot) return null;
      return {
        left: slot.rect.left,
        top: slot.rect.top,
        right: slot.rect.left + slot.rect.width,
        bottom: slot.rect.top + slot.rect.height,
      };
    };
    const bannerWidth = Math.min(BANNER_MAX_WIDTH_PX, width - 16);
    const bannerRect = {
      left: 8,
      right: 8 + bannerWidth,
      top: height - BANNER_LIFT_PX - BANNER_HEIGHT_PX,
      bottom: height - BANNER_LIFT_PX,
    };
    if (bannerWidth < 200) {
      issues.push(`the banner is only ${bannerWidth}px wide in ${width}px`);
    }
    if (bannerRect.top < 8 || bannerRect.right > width - 8 || bannerRect.bottom > height - 8) {
      issues.push(`the banner does not fit in ${width}x${height}`);
    }
    const tools = slotRect("bottom-left-slot");
    if (tools && overlaps(bannerRect, tools)) {
      issues.push("the banner covers the Stance or Tools buttons");
    }
    const menu = slotRect("top-right-slot");
    if (menu && overlaps(bannerRect, menu)) {
      issues.push("the banner covers the Menu button");
    }
    const menuInnerWidth = Math.min(384, width - 16) - 24;
    if (menuInnerWidth < 180) {
      issues.push(`the Menu sheet is only ${menuInnerWidth}px wide in ${width}px`);
    }
    return issues;
  }

  button.addEventListener("click", open);
  confirmYes.addEventListener("click", confirm);
  confirmNo.addEventListener("click", cancel);
  agreeButton.addEventListener("click", agree);
  declineButton.addEventListener("click", decline);
  refresh();

  return {
    refresh,
    open,
    confirm,
    cancel,
    agree,
    decline,
    handleMessage,
    showFakeRequest,
    reset,
    stop,
    audit,
    visible: () => !banner.hidden,
    reason,
  };
}
