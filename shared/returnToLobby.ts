// 4B-return: asking every captain to go back to the lobby together.
//
// One request is open at a time. The captain who asks does not vote; every
// other connected human player must agree. A disconnected player is skipped
// rather than blocking the vote, and an eliminated player is still a connected
// human, so they answer like everyone else. AI players never appear here
// because the caller only lists real lobby captains.
//
// The caller owns the clock and the list of connected players. This module is
// plain TypeScript so the server rules can be tested without a room.

import { settings } from "./settings.js";

export interface ReturnToLobbyVoter {
  /** The player id used by the room (the account id in a lobby game). */
  id: string;
  /** The display name shown in the banner and the result line. */
  name: string;
}

export interface ReturnToLobbyRequest {
  id: string;
  requesterId: string;
  requesterName: string;
  startedAtMs: number;
  expiresAtMs: number;
  /** The connected human players who must agree, fixed when it opened. */
  voters: string[];
  /** Display names of the voters, for "[name] declined". */
  names: Record<string, string>;
  agrees: string[];
  declinedBy: string | null;
}

export interface ReturnToLobbyState {
  request: ReturnToLobbyRequest | null;
  /** Player id to the time they may ask again after a failed request. */
  cooldownUntilMs: Record<string, number>;
}

export type ReturnToLobbyOutcome = "agreed" | "declined" | "timeout";

export type ReturnToLobbyStartResult =
  | { ok: true; request: ReturnToLobbyRequest; passed: boolean }
  | { ok: false; error: string };

export type ReturnToLobbyVoteResult =
  | { ok: true; outcome: ReturnToLobbyOutcome | "pending" }
  | { ok: false; error: string };

export function newReturnToLobbyState(): ReturnToLobbyState {
  return { request: null, cooldownUntilMs: {} };
}

/** Whole seconds the player still has to wait before asking again. */
export function returnCooldownSecondsLeft(
  state: ReturnToLobbyState,
  playerId: string,
  nowMs: number,
): number {
  const until = state.cooldownUntilMs[playerId] ?? 0;
  return Math.max(0, Math.ceil((until - nowMs) / 1_000));
}

/**
 * Open a request. With no other connected human the vote is skipped and the
 * caller returns everyone at once, which is the single-human rule.
 */
export function startReturnToLobby(
  state: ReturnToLobbyState,
  input: {
    id: string;
    requesterId: string;
    requesterName: string;
    /** Every other connected human player, in lobby order. */
    voters: readonly ReturnToLobbyVoter[];
  },
  nowMs: number,
): ReturnToLobbyStartResult {
  if (state.request) {
    return { ok: false, error: "A return request is already open." };
  }
  const wait = returnCooldownSecondsLeft(state, input.requesterId, nowMs);
  if (wait > 0) {
    return {
      ok: false,
      error: `Wait ${wait} second${wait === 1 ? "" : "s"} before asking again.`,
    };
  }
  const voters = input.voters.filter((voter) => voter.id !== input.requesterId);
  const names: Record<string, string> = {};
  for (const voter of voters) names[voter.id] = voter.name;
  const request: ReturnToLobbyRequest = {
    id: input.id,
    requesterId: input.requesterId,
    requesterName: input.requesterName,
    startedAtMs: nowMs,
    expiresAtMs: nowMs + settings.lobby.returnToLobbyRequestSeconds * 1_000,
    voters: voters.map((voter) => voter.id),
    names,
    agrees: [],
    declinedBy: null,
  };
  state.request = request;
  return { ok: true, request, passed: request.voters.length === 0 };
}

function connectedAgreed(
  request: ReturnToLobbyRequest,
  connectedIds: ReadonlySet<string>,
): boolean {
  const agreed = new Set(request.agrees);
  for (const voter of request.voters) {
    if (!connectedIds.has(voter)) continue;
    if (!agreed.has(voter)) return false;
  }
  return true;
}

/** Answer the open request. The requester and strangers cannot vote. */
export function voteReturnToLobby(
  state: ReturnToLobbyState,
  playerId: string,
  agree: boolean,
  connectedIds: ReadonlySet<string>,
  nowMs: number,
): ReturnToLobbyVoteResult {
  const request = state.request;
  if (!request) return { ok: false, error: "No return request is open." };
  if (nowMs >= request.expiresAtMs) {
    return { ok: false, error: "That return request has run out of time." };
  }
  if (playerId === request.requesterId) {
    return { ok: false, error: "You asked to return; no vote is needed." };
  }
  if (!request.voters.includes(playerId)) {
    return { ok: false, error: "Only the other captains can answer this request." };
  }
  if (request.declinedBy) {
    return { ok: false, error: "That request has already been declined." };
  }
  if (request.agrees.includes(playerId)) {
    return { ok: false, error: "You have already agreed." };
  }
  if (!agree) {
    request.declinedBy = playerId;
    return { ok: true, outcome: "declined" };
  }
  request.agrees.push(playerId);
  if (connectedAgreed(request, connectedIds)) return { ok: true, outcome: "agreed" };
  return { ok: true, outcome: "pending" };
}

/**
 * The outcome the room should finish now, or null while the request is still
 * waiting. A disconnect can pass a request, so the room asks on every tick.
 */
export function settleReturnToLobby(
  state: ReturnToLobbyState,
  connectedIds: ReadonlySet<string>,
  nowMs: number,
): ReturnToLobbyOutcome | null {
  const request = state.request;
  if (!request) return null;
  if (request.declinedBy) return "declined";
  if (connectedAgreed(request, connectedIds)) return "agreed";
  if (nowMs >= request.expiresAtMs) return "timeout";
  return null;
}

/**
 * Close the open request. A failed request starts its author's cooldown; a
 * request that passed does not, because nobody needs to ask again.
 */
export function finishReturnToLobby(
  state: ReturnToLobbyState,
  outcome: ReturnToLobbyOutcome,
  nowMs: number,
): ReturnToLobbyRequest | null {
  const request = state.request;
  state.request = null;
  if (!request) return null;
  if (outcome === "agreed") {
    delete state.cooldownUntilMs[request.requesterId];
  } else {
    state.cooldownUntilMs[request.requesterId] =
      nowMs + settings.lobby.returnToLobbyCooldownSeconds * 1_000;
  }
  return request;
}

/** The result everyone sees, in plain words. */
export function returnToLobbyResultText(
  request: ReturnToLobbyRequest,
  outcome: ReturnToLobbyOutcome,
): string {
  if (outcome === "agreed") return "Everyone agreed";
  if (outcome === "declined") {
    const name = request.declinedBy ? request.names[request.declinedBy] : "";
    return `${name || "A captain"} declined`;
  }
  return "No answer in time";
}
