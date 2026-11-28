// 4C: the "My games" list on the home screen.
//
// Every row is one save this account was in: its join code, the viewer's navy,
// the game clock, when it was saved, who the captains are and the days left
// before it is removed. Open puts the room back into its lobby; Leave only
// takes the row off this account's list.
//
// The list never replaces the home screen or another sheet: it is one section
// inside the home screen.

import { savedClockText, type SavedGameRow } from "@naval/shared/save-game";
import { fixedGameSlots } from "@naval/shared/screen-3k";

export interface MyGamesUiOptions {
  signedIn: () => boolean;
  list: () => Promise<{ games?: unknown; error?: string }>;
  open: (code: string) => Promise<{ code?: string; error?: string; text?: string }>;
  leave: (code: string) => Promise<{ error?: string }>;
  enterRoom: (code: string) => void;
  /** One line for the Debug log. Never pass anything private here. */
  onDebug: (text: string) => void;
  /** The home screen's own message line, so a refusal is never silent. */
  onMessage: (text: string) => void;
}

export interface MyGamesUi {
  refresh: () => void;
  render: (rows: SavedGameRow[]) => void;
  rows: () => SavedGameRow[];
  audit: (width: number, height: number) => string[];
  stop: () => void;
}

function byId<T extends HTMLElement>(doc: Document, id: string): T {
  const node = doc.getElementById(id);
  if (!node) throw new Error(`My games is missing #${id}`);
  return node as T;
}

function savedTimeText(atMs: number): string {
  if (!Number.isFinite(atMs) || atMs <= 0) return "unknown";
  const date = new Date(atMs);
  const day = date.getDate();
  const month = date.toLocaleString("en-GB", { month: "short" });
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${hours}:${minutes}`;
}

function rowFrom(value: unknown): SavedGameRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.code !== "string" || row.code.length === 0) return null;
  const players = Array.isArray(row.players)
    ? row.players.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const player = entry as { name?: unknown; navy?: unknown };
      if (typeof player.name !== "string") return [];
      return [{
        name: player.name,
        navy: typeof player.navy === "string" ? player.navy as SavedGameRow["navy"] : null,
      }];
    })
    : [];
  return {
    code: row.code,
    navy: typeof row.navy === "string" ? row.navy as SavedGameRow["navy"] : null,
    gameMs: typeof row.gameMs === "number" ? row.gameMs : 0,
    savedAtMs: typeof row.savedAtMs === "number" ? row.savedAtMs : 0,
    daysLeft: typeof row.daysLeft === "number" ? row.daysLeft : 0,
    players,
    hostName: typeof row.hostName === "string" ? row.hostName : "",
  };
}

export function createMyGamesUi(doc: Document, options: MyGamesUiOptions): MyGamesUi {
  const section = byId<HTMLElement>(doc, "my-games");
  const list = byId<HTMLElement>(doc, "my-games-list");
  const empty = byId<HTMLElement>(doc, "my-games-empty");
  const reason = byId<HTMLElement>(doc, "my-games-reason");
  const refreshButton = byId<HTMLButtonElement>(doc, "my-games-refresh");
  const openMessage = byId<HTMLElement>(doc, "my-games-message");

  let games: SavedGameRow[] = [];
  let loading = false;
  let pendingLeave: string | null = null;
  let requestId = 0;

  function setMessage(text: string, error = false): void {
    openMessage.textContent = text;
    openMessage.dataset.state = error ? "error" : "ok";
  }

  function render(rows: SavedGameRow[]): void {
    games = rows;
    list.replaceChildren();
    empty.hidden = rows.length > 0;
    for (const game of rows) {
      const item = doc.createElement("li");
      item.className = "my-game";
      item.dataset.code = game.code;

      const head = doc.createElement("div");
      head.className = "my-game-head";
      const code = doc.createElement("strong");
      code.className = "my-game-code";
      code.textContent = game.code;
      head.append(code);
      const navy = doc.createElement("span");
      navy.className = "my-game-navy";
      navy.textContent = game.navy ?? "No navy";
      head.append(navy);
      const days = doc.createElement("span");
      days.className = "my-game-days";
      days.textContent = game.daysLeft === 1 ? "1 day left" : `${game.daysLeft} days left`;
      head.append(days);
      item.append(head);

      const detail = doc.createElement("p");
      detail.className = "my-game-detail";
      const captainNames = game.players.map((player) => player.name).join(", ");
      detail.textContent =
        `Clock ${savedClockText(game.gameMs)} · saved ${savedTimeText(game.savedAtMs)} · ` +
        `${game.players.length} player${game.players.length === 1 ? "" : "s"}${captainNames ? `: ${captainNames}` : ""}`;
      item.append(detail);

      const actions = doc.createElement("div");
      actions.className = "my-game-actions";
      const open = doc.createElement("button");
      open.type = "button";
      open.className = "btn btn-seal my-game-open";
      open.textContent = "Open";
      open.addEventListener("click", () => openGame(game));
      actions.append(open);

      const leave = doc.createElement("button");
      leave.type = "button";
      leave.className = "btn my-game-leave";
      leave.textContent = "Leave";
      leave.addEventListener("click", () => {
        pendingLeave = game.code;
        render(games);
      });
      actions.append(leave);

      if (pendingLeave === game.code) {
        const question = doc.createElement("span");
        question.className = "my-game-question";
        question.textContent = "Remove from your list?";
        actions.append(question);
        const yes = doc.createElement("button");
        yes.type = "button";
        yes.className = "btn btn-seal my-game-leave-yes";
        yes.textContent = "Remove";
        yes.addEventListener("click", () => void leaveGame(game));
        actions.append(yes);
        const no = doc.createElement("button");
        no.type = "button";
        no.className = "btn my-game-leave-no";
        no.textContent = "Cancel";
        no.addEventListener("click", () => {
          pendingLeave = null;
          render(games);
        });
        actions.append(no);
      }

      const rowReason = doc.createElement("p");
      rowReason.className = "my-game-reason";
      rowReason.setAttribute("role", "status");
      actions.append(rowReason);
      item.append(actions);
      list.append(item);
    }
  }

  function refresh(): void {
    const signed = options.signedIn();
    refreshButton.disabled = !signed || loading;
    reason.textContent = signed
      ? loading ? "Reading your saved games…" : ""
      : "Log in to see your saved games.";
    if (!signed) {
      render([]);
      return;
    }
    loading = true;
    requestId += 1;
    const mine = requestId;
    void options.list().then((result) => {
      if (mine !== requestId) return;
      loading = false;
      refreshButton.disabled = false;
      if (result.error) {
        reason.textContent = result.error;
        options.onDebug(`My games: ${result.error}`);
        return;
      }
      const rows = Array.isArray(result.games)
        ? result.games.flatMap((entry) => {
          const row = rowFrom(entry);
          return row ? [row] : [];
        })
        : [];
      reason.textContent = "";
      pendingLeave = null;
      render(rows);
    }).catch(() => {
      if (mine !== requestId) return;
      loading = false;
      refreshButton.disabled = false;
      reason.textContent = "Could not reach the game server. Try again.";
    });
  }

  async function openGame(game: SavedGameRow): Promise<void> {
    setMessage(`Opening ${game.code}…`);
    const result: { code?: string; error?: string; text?: string } =
      await options.open(game.code).catch(() => ({
        error: "Could not reach the game server. Try again.",
      }));
    if (result.error) {
      setMessage(result.error, true);
      options.onMessage(result.error);
      options.onDebug(`Open ${game.code}: ${result.error}`);
      return;
    }
    const note = typeof result.text === "string" ? result.text : "";
    options.onDebug(`Opened saved game ${game.code}.${note ? ` ${note}` : ""}`);
    setMessage(/damaged/i.test(note)
      ? `${game.code} opened. ${note}`
      : `${game.code} opened. Every original captain must be here to start.`);
    options.enterRoom(game.code);
  }

  async function leaveGame(game: SavedGameRow): Promise<void> {
    pendingLeave = null;
    const result = await options.leave(game.code).catch(() => ({
      error: "Could not reach the game server. Try again.",
    }));
    if (result.error) {
      setMessage(result.error, true);
      options.onDebug(`Leave ${game.code}: ${result.error}`);
      render(games);
      return;
    }
    options.onDebug(`Left saved game ${game.code}.`);
    render(games.filter((row) => row.code !== game.code));
    setMessage(`${game.code} removed from your list. The game is still saved.`);
  }

  refreshButton.addEventListener("click", () => refresh());

  /** The list and its buttons at one screen size. */
  function audit(width: number, height: number): string[] {
    const issues: string[] = [];
    const slots = fixedGameSlots(width, height);
    if (!slots.slots.some((slot) => slot.id === "bottom-left-slot")) {
      issues.push(`My games has no game layout in ${width}x${height}`);
    }
    const inner = Math.min(420, width) - 32;
    if (inner < 240) {
      issues.push(`a saved game row is only ${inner}px wide in ${width}px`);
    }
    const style = doc.defaultView?.getComputedStyle(section);
    const declared = Number.parseFloat(style?.width ?? "");
    if (Number.isFinite(declared) && declared > width) {
      issues.push(`#my-games is ${declared}px wide in ${width}px`);
    }
    if (section.scrollWidth > section.clientWidth + 1) {
      issues.push(`#my-games content is ${section.scrollWidth}px wide in ${section.clientWidth}px`);
    }
    for (const node of section.querySelectorAll<HTMLElement>("button")) {
      if (node.hidden) continue;
      const raw = doc.defaultView?.getComputedStyle(node).minHeight ?? "";
      const minimum = raw === "var(--tap)" ? 44 : Number.parseFloat(raw);
      if (Number.isFinite(minimum) && minimum < 44) {
        issues.push(`${node.id || node.className} has a ${minimum}px target`);
      }
    }
    return issues;
  }

  refresh();
  return {
    refresh,
    render,
    rows: () => [...games],
    audit,
    stop: () => {
      requestId += 1;
    },
  };
}
