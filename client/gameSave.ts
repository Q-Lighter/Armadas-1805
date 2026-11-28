// 4C: "Save now" in the Menu and the two save tools in the Developer sheet.
//
// Saving belongs to the host of a running lobby game. The button is never
// hidden: when it cannot be used, the reason sits beside it.

export interface GameSaveUiOptions {
  send: (message: Record<string, unknown>) => boolean;
  /** One line for the Debug log. Never pass anything private here. */
  onDebug: (text: string) => void;
  roomKind: () => "normal" | "test" | "dev";
  inLobbyGame: () => boolean;
  connected: () => boolean;
  isHost: () => boolean;
}

export interface GameSaveUi {
  refresh: () => void;
  saveNow: () => void;
  showInfo: () => void;
  handleMessage: (message: unknown) => boolean;
  reason: () => string;
  lastSave: () => { savedAtMs: number; bytes: number } | null;
  audit: (width: number, height: number) => string[];
}

function byId<T extends HTMLElement>(doc: Document, id: string): T {
  const node = doc.getElementById(id);
  if (!node) throw new Error(`Saving is missing #${id}`);
  return node as T;
}

function byteText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function clockText(atMs: number): string {
  const date = new Date(atMs);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function createGameSaveUi(doc: Document, options: GameSaveUiOptions): GameSaveUi {
  const button = byId<HTMLButtonElement>(doc, "save-now-btn");
  const reasonLine = byId<HTMLElement>(doc, "save-now-reason");
  const devSave = byId<HTMLButtonElement>(doc, "dev-save-now");
  const devInfo = byId<HTMLButtonElement>(doc, "dev-save-info");
  const devText = byId<HTMLElement>(doc, "dev-save-info-text");

  let last: { savedAtMs: number; bytes: number } | null = null;
  let note = "";

  function reason(): string {
    const kind = options.roomKind();
    if (kind !== "normal") return "Saving is only for online lobby games.";
    if (!options.connected()) return "Connect to the game server first.";
    if (!options.inLobbyGame()) return "Start a lobby game to save it.";
    if (!options.isHost()) return "Only the host can save the game.";
    return "";
  }

  function refresh(): void {
    const text = reason();
    const lastText = last
      ? `Last save ${clockText(last.savedAtMs)}, ${byteText(last.bytes)}`
      : "";
    button.disabled = text !== "";
    button.title = text;
    reasonLine.textContent = note || text || lastText;
    // The Developer tools use the same rule but say it in their own place.
    devSave.disabled = text !== "";
    devSave.title = text;
    devInfo.disabled = !options.connected();
    devInfo.title = devInfo.disabled ? "Connect to the game server first." : "";
    if (!devText.textContent) devText.textContent = "No save yet.";
  }

  function saveNow(): void {
    if (button.disabled) return;
    // The busy line comes first: a very fast reply must not be overwritten.
    note = "Saving…";
    devText.textContent = "Saving…";
    options.onDebug("Saving the game…");
    refresh();
    if (!options.send({ t: "gameSaveNow" })) {
      note = "Not connected yet; the game was not saved.";
      refresh();
    }
  }

  function showInfo(): void {
    if (devInfo.disabled) return;
    devText.textContent = "Reading the last save…";
    if (!options.send({ t: "gameSaveInfo" })) {
      devText.textContent = "Not connected yet.";
    }
  }

  function handleMessage(message: unknown): boolean {
    if (!message || typeof message !== "object") return false;
    const type = (message as { t?: unknown }).t;
    if (type === "saveStatus") {
      const row = message as {
        ok?: unknown; text?: unknown; savedAtMs?: unknown; bytes?: unknown;
      };
      const text = typeof row.text === "string" ? row.text : "The game was not saved.";
      if (row.ok === true && typeof row.savedAtMs === "number") {
        last = {
          savedAtMs: row.savedAtMs,
          bytes: typeof row.bytes === "number" ? row.bytes : 0,
        };
        note = "";
        devText.textContent = `Last save ${clockText(last.savedAtMs)}, ${byteText(last.bytes)}`;
      } else {
        note = text;
        devText.textContent = text;
      }
      options.onDebug(`Save: ${text}`);
      refresh();
      return true;
    }
    if (type === "saveInfo") {
      const row = message as {
        text?: unknown; fallback?: unknown; savedAtMs?: unknown; bytes?: unknown;
      };
      const text = typeof row.text === "string" ? row.text : "No save yet.";
      const fallback = typeof row.fallback === "string" ? row.fallback : "";
      if (typeof row.savedAtMs === "number" && row.savedAtMs > 0) {
        last = {
          savedAtMs: row.savedAtMs,
          bytes: typeof row.bytes === "number" ? row.bytes : 0,
        };
      }
      devText.textContent = fallback ? `${text}. ${fallback}` : text;
      options.onDebug(`Save info: ${fallback ? `${text}. ${fallback}` : text}`);
      refresh();
      return true;
    }
    return false;
  }

  /** The Menu line and the Developer save tools at one screen size. */
  function audit(width: number, height: number): string[] {
    const issues: string[] = [];
    const inner = Math.min(384, width - 16) - 24;
    if (inner < 180) {
      issues.push(`the save line is only ${inner}px wide in ${width}px`);
    }
    const rowWidth = Math.min(inner, width - 40);
    if (rowWidth < 160) {
      issues.push(`the Developer save buttons are only ${rowWidth}px wide in ${width}px`);
    }
    if (height < 360) issues.push("the Menu is shorter than the smallest supported screen");
    for (const node of [button, devSave, devInfo]) {
      if (node.hidden) continue;
      const raw = doc.defaultView?.getComputedStyle(node).minHeight ?? "";
      const minimum = raw === "var(--tap)" ? 44 : Number.parseFloat(raw);
      if (Number.isFinite(minimum) && minimum < 44) {
        issues.push(`${node.id} has a ${minimum}px target`);
      }
    }
    return issues;
  }

  button.addEventListener("click", saveNow);
  devSave.addEventListener("click", saveNow);
  devInfo.addEventListener("click", showInfo);
  refresh();

  return {
    refresh,
    saveNow,
    showInfo,
    handleMessage,
    reason,
    lastSave: () => (last ? { ...last } : null),
    audit,
  };
}
