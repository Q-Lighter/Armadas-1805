// 4B-return: asking every captain to go back to the lobby together.
//
// One request is open at a time. The captain who asks counts as agreed; every
// other connected human player must press Agree. Nobody is ever counted as
// agreed because of a timeout, a missing connection or an unknown player: the
// voter list is fixed when the request opens, and only an explicit Agree from
// each listed captain passes it. An eliminated captain is still a connected
// human and answers like everyone else. AI players never appear here because
// the caller only lists real lobby captains.
//
// The caller owns the clock and decides which humans are connected when the
// request opens. This module is plain TypeScript so the rules can be tested
// without a room.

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
  /** Display names of the voters, for "[name] declined" and the banner. */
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

/** One row of the requester's banner: a connected human and their answer. */
export interface ReturnVoterRow {
  name: string;
  state: "agreed" | "waiting" | "declined";
}

/** The requester counts as agreed; everyone else starts as waiting. */
export function returnVoterList(request: ReturnToLobbyRequest): ReturnVoterRow[] {
  const rows: ReturnVoterRow[] = [{
    name: request.requesterName,
    state: "agreed",
  }];
  for (const voter of request.voters) {
    rows.push({
      name: request.names[voter] ?? "A captain",
      state: request.declinedBy === voter
        ? "declined"
        : request.agrees.includes(voter) ? "agreed" : "waiting",
    });
  }
  return rows;
}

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

/** Every listed voter agreed. A missing connection never counts as a yes. */
function everyVoterAgreed(request: ReturnToLobbyRequest): boolean {
  if (request.voters.length === 0) return false;
  const agreed = new Set(request.agrees);
  for (const voter of request.voters) {
    if (!agreed.has(voter)) return false;
  }
  return true;
}

/** Answer the open request. The requester and strangers cannot vote. */
export function voteReturnToLobby(
  state: ReturnToLobbyState,
  playerId: string,
  agree: boolean,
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
  if (everyVoterAgreed(request)) return { ok: true, outcome: "agreed" };
  return { ok: true, outcome: "pending" };
}

/**
 * The outcome the room should finish now, or null while the request is still
 * waiting. Only the deadline ends a request that nobody declined: a captain
 * who stops answering never turns into a yes.
 */
export function settleReturnToLobby(
  state: ReturnToLobbyState,
  nowMs: number,
): ReturnToLobbyOutcome | null {
  const request = state.request;
  if (!request) return null;
  if (request.declinedBy) return "declined";
  if (everyVoterAgreed(request)) return "agreed";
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
