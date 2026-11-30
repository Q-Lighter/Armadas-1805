// The game world. Plain TypeScript, so the server runs it and the tests can
// run it without a browser or a network.
//
// The world lives in kilometres. A human player has one ship; the temporary
// load test adds multi-ship fake fleets. The server is authoritative: it checks
// every movement against the land lookup and chart frame.

import { settings } from "./settings.js";
import {
  appendRecorded,
  buildSessionReport,
  recordedForPlayer,
  type RecordedData,
  type RecordedEvent,
  type SessionNote,
} from "./recorder.js";
import {
  angleOffWindDeg,
  chooseTackSide,
  createShip,
  holdPosition,
  manoeuvreStateLabel,
  sailTo,
  shipSpecFor,
  shortestTurnDegrees,
  speedForHeading,
  stepShip,
  type Ship,
  type ShipClassId,
  type ShipRoute,
} from "./sailing.js";
import { isLandAt } from "./land.js";
import { maxTurnRateDegPerGameSecond } from "./turning.js";
import {
  MAP_HEIGHT_KM,
  MAP_WIDTH_KM,
  isInsideMapFrame,
  lonLatToMap,
  type MapPoint,
} from "./map.js";
import {
  blockIdForCell,
  createChart,
  isCellDiscovered,
  requestChartResume as markChartForResume,
  revealCircle,
  roomKindForCode,
  takeChartUpdate,
  type ChartBlock,
  type ChartState,
  type ChartUpdate,
  type RoomKind,
} from "./fog.js";
import { addBots, refreshBotOrders } from "./bots.js";
import {
  DEFAULT_FLEET_STANCE,
  FLEET_STANCES,
  FORMATION_IDS,
  addFleetMember,
  changeFleetLeader,
  createFleet,
  detachFleetMember,
  fleetHasShip,
  formationForLeg,
  formationSlots,
  isOutOfStation,
  nextFleetName,
  rejoinFleetMember,
  removeFleetMember,
  type Fleet,
  type FleetStance,
  type FormationId,
} from "./fleets.js";
import {
  advanceOrderProgress,
  followStation,
  groupSpreadPoint,
  headingTarget,
  initialOrderProgress,
  patrolTarget,
  withQueuedOrder,
  type FleetOrder,
  type OrderProgress,
} from "./fleetOrders.js";
import {
  hasRouteClearance,
  nearestSeaPoint,
  planRoute,
  ROUTE_LAND,
  ROUTE_NEAREST_SEA,
  remainingRouteCurve,
  routeSegmentClear,
  routeLookAheadPoint,
  routeSteeringPoint,
  routeSegmentHasClearance,
  routeWithinCorridor,
  sampleRouteCurve,
  smoothRoute,
} from "./route.js";
import {
  advancePredictionJob,
  createPredictionJob,
  jobPath,
  predictionSendPoints,
  type PredictionJob,
} from "./prediction.js";
import { recordJourneys, simplifyTrail, startJourney, stopJourney, stopAllJourneys } from "./journey.js";
import type { JourneyState } from "./journey.js";
import type { DebugStats } from "./loadMetrics.js";
import { SpatialGrid } from "./spatialGrid.js";
import { gameClockAt, GAME_HOUR_MS, moonPhase } from "./time.js";
import { sightRangeKm } from "./sight.js";
import {
  contactAttackGivenUp,
  contactIgnitionInRange,
  hullTooLowToWait,
  igniteRefusal,
  isTowerClass,
  towRefusal,
  towSpeedKnots,
} from "./fireShip.js";
import {
  captureRangeKm,
  captureStatus,
  canDockAtPort,
  damagePort,
  eliminatePorts,
  firePortBatteries,
  newPortBattle,
  portAttackProblem,
  portBuildCost,
  portCondition,
  portGuns,
  portMaxHealthFor,
  repairPort,
  resolveDockedShips,
  startPortBuild,
  tickPortBuild,
  tickPortCapture,
  type CaptureStatus,
  type PortBattle,
  type PortBattlePort,
} from "./portBattle.js";
import {
  ammunitionBroadsideCount,
  applyDriftingHullDamage,
  bearingGunGroups,
  bearingRad,
  crewPercent,
  crewTooLow,
  createSeededRandom,
  createShipDamage,
  damageCapacities,
  damagePercents,
  isInCombat,
  reloadRealSeconds,
  portRepairQuote,
  repairShip,
  resolveFiring,
  shipPerformance,
  type CombatObjective,
  type DamagePercents,
  type PortRepairMode,
  type SeededRandom,
} from "./combat.js";
import {
  abandonedHullAfter, autoBoardingAllowed, boardingCasualties, boardingOdds,
  boardingProblem, boardingStrength, capturedCrewPlan, capturedChoiceAfterTimeout,
  claimAbandoned, explosionBlast, explosionChance, fightFire, fireDamage,
  fireSpreadChance, friendlyFireTarget, growFire, igniteFire, minimumCrewFor,
  prisonerBounty, provisionCrewEquivalent, shouldAbandon, startSinking,
  sinkingComplete, transferCrew, withinRange, type CapturedChoice, type FireState,
  type SinkingState,
} from "./boarding.js";
import { firingReadout, sailingStateLabel } from "./combatReadout.js";
import {
  damageCredit, directCredit, distributeByValue, emptyStats, isDamageLoss,
  naviesWithFlagships, reasonText, splitMoney, survivingTeammate, victoryFor,
  type DamageCredit, type EliminationReason, type GameOverState, type PlayerStanding,
  type SimpleStats,
} from "./elimination.js";
import { NAVY_IDS, type NavyId } from "./navies.js";
import type { LobbyStartPlayer } from "./lobby.js";
import type { DummyBehaviour } from "./testSetup.js";
import {
  objectiveForOrder,
  runEscaped,
  runHeadingAway,
  surrenderAcceptProblem,
  type BattleOrder,
  type RunState,
} from "./battleOrders.js";
import {
  findPortByName,
  PORT_BY_ID,
  PLACED_PORTS,
  type PlacedPort,
  type PortSize,
} from "./data/ports.js";
import { SHIP_NAMES, shipTypeFor, type ShipClassId as DataShipClassId } from "./data/ships.js";
import {
  canAddShip,
  canShipSail,
  cleanShipName,
  crewHireCost,
  deliveryGameMs,
  parseShipClass,
  portSellsShip,
  refillCrewPool,
  shipPrice,
} from "./shipRules.js";
import {
  applyCaptureUnlocks,
  awardDiscoveredBlocks,
  awardPortCapture,
  awardPortDiscovery,
  buyResearch,
  canBuildFortification,
  computeResearchModifiers,
  emptyResearch,
  fireShipsUnlockedFor,
  fittedAfterUpgrade,
  fittingPlan,
  fortificationResearchTier,
  hotShotLevel,
  mergeResearchLevels,
  newShipUpgrades,
  perShipSightKm,
  portOutputMultiplier,
  researchCostPoints,
  researchTreeFor,
  researchUnits,
  researchUpgrade,
  type NavyResearch,
  type ResearchModifiers,
} from "./research.js";
import {
  TRADE_GOOD_IDS,
  isCargoGoodId,
  isGoodId,
  isResourceId,
  goodName,
  type CargoGoodId,
  type GoodId,
} from "./data/goods.js";
import {
  addGoodToStores,
  addLimitedProduction,
  advanceProvisions,
  cargoTotal,
  cloneStores,
  createPriceState,
  emptyGoods,
  freeSpaceForGood,
  fullStores,
  goodAmount,
  initialNpcStock,
  initialPortStorage,
  portProduction,
  portStorageLimit,
  postedPrice,
  priceList,
  provisionsDaysLeft,
  quoteBuy,
  quoteSell,
  quoteTransfer,
  refillNpcStock,
  removeGoodFromStores,
  shipIsStarving,
  shipStoreCapacities,
  shiftPrices,
  totalGoods,
  type GoodsAmounts,
  type PriceState,
  type ShipStoreCapacities,
  type ShipStores,
  type TransferDirection,
} from "./trade.js";
import { DEFAULT_STANCE, STANCES, type Stance } from "./stances.js";

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/** The short messages sent to a player when the sea refuses an order. */
export const COAST_NOTICE = "Your ship stopped at the coast.";
export const EDGE_NOTICE = "Edge of the charted world.";
export const PORT_FULL_NOTICE = "Port is full: waiting at anchor.";

/** One player's money and current selection. */
export type TradeRoutePhase = "toA" | "toB";

/** One player-run trading loop. Owned by the player, never shared. */
export interface TradeRoute {
  id: string;
  shipId: string;
  portA: string;
  portB: string;
  good: CargoGoodId;
  tonnes: number;
  limitMinutes: number;
  phase: TradeRoutePhase;
  startedGameMs: number;
  lateNotified: boolean;
  lastProfit: number;
  cargoTonnes: number;
  cargoCost: number;
  pausedReason: string | null;
}

export interface TradeRouteSnapshot {
  id: string;
  shipId: string;
  shipName: string;
  portA: string;
  portB: string;
  portAName: string;
  portBName: string;
  good: CargoGoodId;
  tonnes: number;
  limitMinutes: number;
  lastProfit: number;
  status: "loading" | "outbound" | "returning" | "paused" | "late";
  late: boolean;
  reason: string | null;
}

export interface PortIncomeRow {
  id: string;
  name: string;
  size: PortSize;
  income: number;
  routes: number;
}

export interface PortIncomeSnapshot {
  total: number;
  nextGameMs: number;
  nextGameDays: number;
  nextRealMinutes: number;
  ports: PortIncomeRow[];
}

export interface OwnerState {
  money: number;
  selectedShipId: string | null;
  /** This player's own ship journeys, keyed by ship id. */
  journeys: Map<string, JourneyState>;
  /** X marks where this player's ships were lost, for the chart. */
  lostMarks: MapPoint[];
  /** Menu setting; off stops route prediction work and sending. */
  routeLineEnabled: boolean;
  /** 3L-d: this player's trade routes, keyed by route id. */
  tradeRoutes: Map<string, TradeRoute>;
  nextTradeRouteId?: number;
}

/** One human player's identity and game record, kept after their ships go. */
export interface PlayerRecord {
  id: string;
  name: string;
  navy: NavyId;
  /** The one flagship, or null once it has been lost. */
  flagshipId: string | null;
  flagshipName: string | null;
  /** Real milliseconds when this player's current flagship joined. */
  flagshipStartedRealMs: number;
  stats: SimpleStats;
  eliminated?: EliminationRecord;
}

export interface EliminationRecord {
  reason: EliminationReason;
  atGameMs: number;
  /** Players credited with the defeat, empty for "no one". */
  byIds: string[];
  /** Players who received the remaining property, empty if it was abandoned. */
  heirIds: string[];
  shipsGiven: number;
  moneyGiven: number;
}

/** The shared crew pool at a port. Lazy-created full. */
export interface PortCrewPool {
  crew: number;
  capacity: number;
}

export type ScenarioOutcome = "ongoing" | "won" | "lost" | "ended";

/** 3J-b: test-only scoreboard and report state for one scenario run. */
export interface TestScenarioState {
  id: string;
  name: string;
  seed: string;
  startedRealMs: number;
  myStart: number;
  enemyStart: number;
  enemyOwners: string[];
  outcome: ScenarioOutcome;
  /** 3J-b: a port-capture scenario wins when this port changes hands. */
  objectivePortId?: string;
  resultId?: string;
}

export interface ScenarioStatus {
  id: string;
  name: string;
  seed: string;
  elapsedRealMs: number;
  myShips: number;
  myLosses: number;
  theirShips: number;
  theirLosses: number;
  outcome: ScenarioOutcome;
  /** True once End scenario recorded the result. */
  ended: boolean;
}

export interface World {
  /** Number of world steps taken. */
  tick: number;
  /** Game seconds since the room started, for last-seen ages. */
  gameSeconds: number;
  /** Integer game milliseconds since the room started; the clock authority. */
  gameMs: number;
  /** Dev/test only: pin the moon phase without moving the clock. */
  testMoonPhase?: number;
  /** Dev/test only: pin daylight (1 day, 0 night) for deterministic runs. */
  testDaylight?: number;
  /** The room code and its kind (normal, test or debug). */
  roomCode: string;
  kind: RoomKind;
  /** The navy every player in this room starts with. */
  navy: NavyId;
  /** Test/dev port start, or null for the navy's real start. */
  startPort: PlacedPort | null;
  /** All placed ports. They have no owner yet. */
  ports: ReadonlyMap<string, PlacedPort>;
  /** The first ship of each human player, kept as the old single-ship alias. */
  players: Map<string, Ship>;
  /** Every ship belonging to each human player. */
  fleets: Map<string, Ship[]>;
  /** Player-created fleets, keyed by player then fleet id. */
  fleetModels: Map<string, Map<string, Fleet>>;
  /** Saved numbered control groups, by player. */
  controlGroups: Map<string, Record<number, string[]>>;
  /** A fleet order being carried out by its leader and followers. */
  fleetCommands: Map<string, FleetCommand>;
  /** Direct non-route orders for one ship, such as heading or follow. */
  shipCommands: Map<string, ShipCommand>;
  /** Recent leader paths used by line ahead. */
  fleetPaths: Map<string, Array<{ x: number; y: number }>>;
  /** Raw trail index already sent per player and ship. */
  trailSent: Map<string, Map<string, number>>;
  /** Port battle state, by port id. Not saved yet. */
  portBattles: Map<string, PortBattle>;
  /** 3I: one shared research pool per navy in this room. */
  research: Map<NavyId, NavyResearch>;
  /** Port upgrades a port had from its previous owner, by port id. */
  portResearch: Map<string, Map<string, number>>;
  /** Ship id to the port it is attacking. */
  portAttackTargets: Map<string, string>;
  /** Real second when each port's batteries can fire again. */
  portBatteryReady: Map<string, number>;
  /** 3L-e: next game millisecond each port pays its owner. */
  portIncomeNextGameMs: Map<string, number>;
  /** Test-room &capturehold override; AGREED default is 300. */
  captureHoldRealSeconds: number;
  /** Cached and in-progress ghost paths for the owner's chart, by ship id. */
  routePredictions: Map<string, {
    points: Array<{ x: number; y: number }>;
    routeTick: number;
    windFromDeg: number;
    windSpeedKnots: number;
    computedGameMs: number;
    speedFactor: number;
    turnRate: number;
    reached: boolean;
    truncated: boolean;
    job?: PredictionJob;
  }>;
  /** Placeholder weather authority until the weather phase. */
  windFromDeg: number;
  windSpeedKnots: number;
  /** Test/dev helper spawns only once per player id. */
  testFleetsSpawned: Set<string>;
  /** Next internal fleet id. */
  nextFleetId: number;
  /** Money and selected ship, by human player id. */
  owners: Map<string, OwnerState>;
  /** Shared crew available at each port that has been used. */
  crewPools: Map<string, PortCrewPool>;
  /** Reserved for future port ownership; empty means every port is unowned. */
  portOwners: Map<string, string>;
  /** Next internal id for a bought ship. */
  nextShipId: number;
  /** Starting money for a player joining this room. */
  startMoney: number;
  /** Class the room's first ship uses unless the join chooses another. */
  startShipClass: ShipClassId;
  /** TEMP-DEBUG: fake load-test owners and their fleets. */
  botFleets: Map<string, Ship[]>;
  /** Each player's discovered ground and last-seen records. */
  charts: Map<string, ChartState>;
  /** Short messages waiting for each player; never part of the world state. */
  notices: Map<string, string[]>;
  /** 3J-a: structured test-room events, newest last, capped by settings. */
  recorder: RecordedEvent[];
  /** 3J-a: saved one-line notes and their snapshots. */
  sessionNotes: SessionNote[];
  /** 3J-a: when the previous performance sample was taken. */
  lastPerfSampleRealMs: number;
  /** 3J-b: the scenario currently running in a test/dev room. */
  testScenario?: TestScenarioState;
  /** 3J-a: last recorded manoeuvre signature, so only changes are logged. */
  lastManoeuvre: Map<string, string>;
  /** Shared storage at every capturable port, all goods together. */
  portStorage: Map<string, GoodsAmounts>;
  /** Resource stock held by NPC merchants, by port. */
  npcStocks: Map<string, GoodsAmounts>;
  /** 3H-c: neutral merchants, whalers and privateers, never player property. */
  npcShips: Ship[];
  /** A test/dev room may switch the whole neutral traffic layer off with &npc=0. */
  npcEnabled: boolean;
  /** Neutral hulls waiting to return after being lost or claimed. */
  npcReplacements: NpcReplacement[];
  /** Next internal neutral hull number; replacement hulls get a fresh id. */
  nextNpcId: number;
  /** Last game time the 2 Hz neutral brain ran. */
  npcLastBrainGameMs: number;
  /** Count of neutral route plans, for the 3H-c load check. */
  npcPlans: number;
  /** Outcome counters for neutral route planning, for the 3H-c load check. */
  npcPlanResults: { ok: number; land: number; empty: number; outside: number };
  /** Round-robin position for the one neutral route plan per brain tick. */
  npcPlanCursor: number;
  /** The current regional trends and per-port price factors. */
  priceState: PriceState;
  /** Game time of the next production cycle. */
  nextProductionGameMs: number;
  /** Game time of the next regional/port price shift. */
  nextPriceShiftGameMs: number;
  /** Provisions multiplier; normal rooms always use one. */
  hungerMultiplier: number;
  /** Automatic re-plan budget per player, counted in server ticks. */
  routePlans: Map<string, { tick: number; count: number }>;
  /** 3H-b2: game time of the last fixed-cadence coast safety pass. */
  lastCoastSafetyGameMs: number;
  /** Ships currently under an Engage ship order, by ship id. */
  engagements: Map<string, Engagement>;
  /** Short, non-damaging combat events for visible players. */
  combatEvents: CombatEvent[];
  /** Rebuilt once per tick for neighbour queries. */
  spatial?: SpatialGrid<{ ownerId: string; ship: Ship; x: number; y: number }>;
  /** Rebuilt with the grid so id lookups do not scan the whole world. */
  shipIndex?: Map<string, { ownerId: string; ship: Ship }>;
  nextCombatEventId: number;
  /** Deterministic gunnery RNG for this room. */
  combatRandom: SeededRandom;
  /** Commanders lost, kept for old clients and tests. */
  flagshipLost: FlagshipLostEvent[];
  /** One record per human player, including players who are out. */
  playerRecords: Map<string, PlayerRecord>;
  /** Every navy that ever had a player with a flagship in this room. */
  startedNavies: Set<NavyId>;
  /** Navies already announced as eliminated. */
  eliminatedNavies: Set<NavyId>;
  /** Recent damage by ship, used to credit a sinking. */
  damageCredits: Map<string, DamageCredit[]>;
  /** Ships that were destroyed by an explosion instead of gunfire. */
  explodedShips: Set<string>;
  /** Set once one navy is the last one standing. */
  gameOver: GameOverState | null;
  /** Test/dev helper: the enemy dummy fleet has already been spawned. */
  testEnemiesSpawned: Set<string>;
  /** Fleet orders queued behind a Run, per ship. */
  queuedRunOrders: Map<string, FleetOrder[]>;
  /** Per-ship notification cooldowns, keyed by owner:ship:kind. */
  noticeCooldowns: Map<string, number>;
  /** Private short battle-log lines, by player. */
  battleLogs: Map<string, string[]>;
  /** Next battle-log sequence number. */
  nextBattleLogId: number;
  /** 3D: ownerless abandoned hulls, still afloat and decaying. */
  abandonedShips: Ship[];
  /** 3D: actively boarding pairs, keyed by attacker ship id. */
  boardingFights: Map<string, BoardingFight>;
  /** 3D: ships that have started sinking and will be removed shortly. */
  sinkingShips: SinkingShip[];
}

/** One boarding fight, decided at the start and played out over time. */
export interface BoardingFight {
  attackerId: string;
  defenderId: string;
  attackerOwnerId: string;
  defenderOwnerId: string;
  startedRealMs: number;
  endsRealMs: number;
  winner: "attacker" | "defender";
  attackerLost: number;
  defenderLost: number;
  capturedCrew: number;
  applied: boolean;
  fullSeconds: number;
}

/** A hull that reached zero is greyed and removed after 20 seconds. */
export interface SinkingShip {
  ship: Ship;
  ownerId: string;
  startedRealMs: number;
  state: SinkingState;
}

/**
 * One ship in a state message: [id, class, x, y, heading, knots, navy,
 * docked port id, waiting port id]. The two port fields are null at sea.
 */
export type ShipSnapshot = [
  id: string,
  classId: string,
  x: number,
  y: number,
  headingDeg: number,
  speedKnots: number,
  navy: NavyId,
  dockedPortId: string | null,
  waitingPortId: string | null,
  /** 3H-c: neutral traffic, rendered with its own colour and sheet. */
  npc: 0 | 1,
  npcKind: NpcKind | null,
];

export type NpcKind = "merchant" | "whaler" | "privateer";

/** One visible cargo line on a neutral hull that may now be looted. */
export interface NpcLootCargoSnapshot {
  good: GoodId;
  tonnes: number;
}

/**
 * Public neutral identity. Cargo is deliberately absent until the hull is
 * abandoned or has struck, so an unboarded ship never reveals its hold.
 */
export interface NpcContactSnapshot {
  id: string;
  name: string;
  kind: NpcKind;
  groupId: string;
  homePortId: string | null;
  hiredBy: string | null;
  mode: "patrol" | "escort" | "raid";
  contractRemainingGameSeconds: number;
  fee: number;
  /** Present only after surrender or abandonment. */
  lootCargo?: NpcLootCargoSnapshot[];
  /** True once another player has already emptied this prize. */
  looted?: boolean;
}

/** A hired privateer that is always listed to its owner, even out of sight. */
export interface EscortSnapshot {
  id: string;
  name: string;
  mode: "patrol" | "escort" | "raid";
  targetId: string | null;
  targetName: string | null;
  contractRemainingGameSeconds: number;
}

/** What a player may see of one port's trade. */
export interface PortTradeSnapshot {
  /** Prices in pieces of eight per tonne, only when this player may know them. */
  prices: Record<GoodId, number> | null;
  /** Shared storage, only for a port this player may use. */
  storage: GoodsAmounts | null;
  storageLimit: number;
  /** NPC resources for sale, only when this player is docked there. */
  npcStock: GoodsAmounts | null;
}

/**
 * A found port: [id, name, size, npc 0/1, x, y, region, good,
 * free places or null, shipyard open 0/1, crew pool, trade or null].
 */
export type PortSnapshot = [
  id: string,
  name: string,
  size: PortSize,
  npc: 0 | 1,
  x: number,
  y: number,
  region: string,
  good: string,
  freePlaces: number | null,
  buyable: 0 | 1,
  crewAvailable: number,
  trade: PortTradeSnapshot | null,
];

/** A port battle row visible only after this player has found the port. */
export interface PortBattleSnapshot {
  id: string;
  /** Public owner id, or null for an unowned port. */
  owner: string | null;
  /** Owner navy for the marker colour; null for an unowned port. */
  navy: NavyId | null;
  tier: 0 | 1 | 2 | 3;
  condition: "Healthy" | "Damaged" | "Heavily damaged" | "Silenced";
  silenced: boolean;
  /** Capture range today, after night and weather. */
  rangeKm: number;
  /** Owner-only exact detail. */
  health?: number;
  maxHealth?: number;
  stock?: { timber: number; repairMaterials: number };
  build?: { toTier: number; startedGameMs: number; endsGameMs: number };
  nextCost?: { timber: number; repairMaterials: number };
  aggressors?: string[];
  guns?: { heavy: number; medium: number; light: number };
  /** Capture progress for the owner and the capturing side only. */
  capture?: { seconds: number; requiredSeconds: number; sideId: string | null; reason: string | null };
}

/** A short event message, separate from world state. */
export interface NoticeMessage {
  /** "n" means notice. */
  t: "n";
  text: string;
}

/** Last-seen marker: class, navy, position, age in game seconds. */
export type LastSeenSnapshot = [string, string, number, number, number, NpcKind?];

export type ShipStatus = "sailing" | "docked" | "waiting" | "delivery";

/** Full private detail for one of the receiving player's own ships. */
export interface OwnShipSnapshot {
  id: string;
  name: string;
  classId: ShipClassId;
  navy: NavyId;
  crew: number;
  fullCrew: number;
  status: ShipStatus;
  portId: string | null;
  deliveryLeftMs: number;
  x: number;
  y: number;
  stores: ShipStores;
  capacities: ShipStoreCapacities;
  cargoUsed: number;
  provisionsDays: number;
  starving: boolean;
  /** The selected ship's planned route, own ships only. */
  route?: Array<[number, number]> | null;
  /** The current order or route destination, own ships only. */
  destination?: [number, number] | null;
  /** 4C-fix-2: metres sideways from the route line, own ships only. */
  crossTrackM?: number | null;
  /** Real-steering prediction for the planned route, own ships only. */
  predictedPath?: Array<[number, number]> | null;
  /** This ship's journey trail, own ships only, on a full fleet update. */
  trail?: Array<[number, number]> | null;
  /** Journey distance and start, own ships only. */
  journey?: { distanceKm: number; startedGameMs: number } | null;
  /** Fleet membership and direct-order route geometry, own ships only. */
  fleetId?: string | null;
  detached?: boolean;
  stance?: FleetStance;
  orderLines?: OrderLineSnapshot[];
  /** Private damage detail: percentages for the six bars. */
  damage?: DamagePercents;
  damagePoints?: { hull: number; sails: number; masts: number; rudder: number; guns: number; crew: number };
  damageCapacities?: { hull: number; sails: number; masts: number; rudder: number; guns: number; crew: number };
  ammunitionBroadsides?: number;
  reloadProgress?: number;
  reloadLeftSeconds?: number;
  inCombat?: boolean;
  canRepair?: boolean;
  repairEnabled?: boolean;
  crewTooLow?: boolean;
  /** A pending repair quote at a usable port, or the active job at one. */
  portRepair?: {
    mode: PortRepairMode;
    materials: number;
    money: number;
    rateMultiplier: number;
    active: boolean;
  };
  /** Normal and damage-limited values for the ship sheet. */
  effectiveSpeedKnots?: number;
  normalSpeedKnots?: number;
  effectiveTurnDegPerSecond?: number;
  normalTurnDegPerSecond?: number;
  engagement?: { targetId: string; objective: CombatObjective } | null;
  /** Battle order and white flag, own ships only. */
  battleOrder?: import("./battleOrders.js").BattleOrder;
  surrendered?: boolean;
  running?: boolean;
  /** 3D private details, own ships only. */
  abandoned?: boolean;
  burning?: boolean;
  fireStrength?: number;
  /** 3G fire ship, tow and lights detail. Own ships only. */
  fireShipIgnited?: boolean;
  fireShipMode?: "now" | "contact";
  fireShipTargetId?: string | null;
  towedBy?: string | null;
  towingId?: string | null;
  lightsOn?: boolean;
  prisoners?: number;
  capturedCrew?: number;
  capturedChoiceSeconds?: number;
  autoBoard?: boolean;
  boardingProgress?: number;
  boardingSecondsLeft?: number;
  /** Hove to / In irons / Drifting / Sailing, from the real movement state. */
  stateLabel?: string;
  /** 3H anchoring: held, or the anchor is coming aweigh. */
  anchored?: boolean;
  weighingAnchor?: boolean;
  /** Test/dev only: order step and the first reason the guns are silent. */
  debugCombat?: string;
  /** 3E: this is the player's one flagship. Own ships only. */
  isFlagship?: boolean;
  /** 3I: fitted versus unlocked levels. Own ships only. */
  research?: {
    fitted: Record<string, number>;
    unlocked: Record<string, number>;
    dockUntilGameMs: number;
    fitting: boolean;
    missingLevels: number;
    cost: number;
    gameDays: number;
    canFit: boolean;
    reason: string | null;
  };
}

/** One dotted order line for the selected ship or fleet. */
export interface OrderLineSnapshot {
  kind: "heading" | "patrol" | "follow" | "escort" | "rendezvous" | "queue" | "engage";
  points: Array<[number, number]>;
  label: string;
  /** One-based position in a queue, when this is a queued waypoint. */
  queueNumber?: number;
}

/** A fleet member's card state. */
export type FleetMemberState =
  | "leader"
  | "inStation"
  | "outOfStation"
  | "detached"
  | "docked"
  | "needsCrew";

export interface FleetMemberSnapshot {
  id: string;
  state: FleetMemberState;
}

export interface FleetStationSnapshot {
  /** The leader counts as in station when the fleet is formed. */
  inStation: number;
  total: number;
  /** Members out of station, with a short player-facing reason. */
  out: Array<{ id: string; reason: string }>;
}

export interface FleetSnapshot {
  id: string;
  name: string;
  leaderId: string;
  formation: FormationId;
  stance: FleetStance;
  members: FleetMemberSnapshot[];
  station: FleetStationSnapshot;
}

interface FleetCommand {
  ownerId: string;
  fleetId: string;
  order: FleetOrder;
  progress: OrderProgress;
  queue: FleetOrder[];
  startedX: number;
  startedY: number;
  lastX: number;
  lastY: number;
  targetX: number | null;
  targetY: number | null;
  memberIds: string[];
  arrivedIds: Set<string>;
  targetShipId: string | null;
  targetMissingSinceGameMs: number;
}

interface ShipCommand {
  ownerId: string;
  shipId: string;
  order: FleetOrder;
  progress: OrderProgress;
  startedX: number;
  startedY: number;
  targetX: number | null;
  targetY: number | null;
  targetShipId: string | null;
  targetMissingSinceGameMs: number;
}

/** One ship engaging an enemy under the minimal 3B attack order. */
export interface Engagement {
  ownerId: string;
  shipId: string;
  targetShipId: string;
  objective: CombatObjective;
  /** Game time the target was first out of sight, or 0. */
  targetMissingSinceGameMs: number;
  /** True when a stance, not a player order, started this engagement. */
  stanceEngagement?: boolean;
}

/** A short visual event. It deliberately carries no damage numbers. */
export type CombatEventKind =
  | "fire"
  | "hit"
  | "miss"
  | "sunk"
  | "flagshipLost"
  | "fireStarted"
  | "fireOut"
  | "explosion"
  | "boarding"
  | "claim"
  | "friendlyFire"
  | "sinking"
  | "portFire"
  | "portHit"
  | "portSilenced"
  | "portCaptured";

export interface CombatEvent {
  id: number;
  kind: CombatEventKind;
  x: number;
  y: number;
  /** Port/starboard side for a firing puff, when known. */
  side?: "port" | "starboard" | "bow" | "stern";
  /** Ship that fired or was sunk, for the client's lookup. */
  shipId?: string;
}

export interface FlagshipLostEvent {
  ownerId: string;
  shipId: string;
  atGameMs: number;
}

/**
 * The only shape of world information that is ever sent to a client.
 * Ships outside the player's live sight circles are omitted; chart data and
 * last-seen markers are added by `visibleStateFor` only.
 */
export interface StateMessage {
  /** "s" means world state. */
  t: "s";
  /** Stream sequence, set by the room for full and delta messages. */
  seq?: number;
  /** True only for a full state that starts or restarts a stream. */
  full?: boolean;
  tick: number;
  /** The receiving player's own id. */
  you: string;
  /** Wind direction in compass degrees (where it blows FROM). */
  w: number;
  /** Room kind, so the client can show the dev chart correctly. */
  k: RoomKind;
  /** Game time in milliseconds since the room started. */
  g: number;
  /** Dev/test moon-phase override, when one is pinned. */
  moon?: number;
  ships: ShipSnapshot[];
  /** Faded last-seen markers. */
  l: LastSeenSnapshot[];
  /** Newly discovered cells and private map blocks. */
  chart: ChartUpdate;
  /** Only ports this player has found. */
  ports: PortSnapshot[];
  /** Battle state for found ports. Exact detail is owner-only. */
  portBattle: PortBattleSnapshot[];
  /** This player's money in pieces of eight. Never another player's. */
  m: number;
  /** 3I: this player's navy research and shared pool. Never another navy's. */
  research?: {
    points: number;
    units: number;
    levels: Record<string, number>;
    capturePoints: Record<string, number>;
  };
  /** 3L-d: only this player's trade routes. Never another player's. */
  routes?: TradeRouteSnapshot[];
  /** 3L-e: this player's owned-port income and next payment. */
  pi?: PortIncomeSnapshot;
  /** This player's selected ship id, if one is selectable. */
  sel: string | null;
  /** Full private detail for this player's own fleet only. */
  fleet: OwnShipSnapshot[];
  /** This player's saved fleets. Other players' fleets are never included. */
  fleets: FleetSnapshot[];
  /** This player's numbered control groups. */
  groups: Record<number, string[]>;
  /** Visible combat events since the previous update. No damage numbers. */
  events?: CombatEvent[];
  /** Private battle-log lines. Only events involving this player's ships. */
  log?: string[];
  /** Visible foreign ships with a white flag flying. */
  sf?: string[];
  /** The room's shared test start port, so the invite link can keep it. */
  sp?: string;
  /** Test/dev provisions multiplier, shown by TEMP-DEBUG only. */
  h?: number;
  /** Average server world-step time over the last five seconds, in ms. */
  sv?: number;
  /** TEMP-DEBUG: dev-room load-test counters. */
  d?: DebugStats;
  /** 3D public flags. No crew, prisoner or fire-strength numbers. */
  abandoned?: string[];
  burning?: string[];
  /** Visible burning ships' strength, for scaling the fire ink. */
  burningStrength?: Record<string, number>;
  /** Visible ships with their lights off at night, for the 5 km ring. */
  nightLightsOff?: string[];
  grappled?: Array<[string, string]>;
  sinking?: string[];
  /** 3E: this player's own elimination, never another player's. */
  out?: {
    reason: string;
    flagshipName: string | null;
    byNames: string[];
    byNavies: NavyId[];
    heirNames: string[];
    shipsGiven: number;
    moneyGiven: number;
    stats: SimpleStats;
  };
  /** 3E: public names and navies, used only by the resign recipient list. */
  roster?: Array<{ id: string; name: string; navy: NavyId }>;
  /** 3E: the final table, only after one navy has won. */
  go?: GameOverState;
  /** New own trail points since the last update, never another player's. */
  trailAdds?: Record<string, Array<[number, number]>>;
  /** 3H-c/D: visible neutral identities; cargo only after surrender. */
  npcs?: NpcContactSnapshot[];
  /** 3H-d: the player's hired privateers and their remaining contract time. */
  escorts?: EscortSnapshot[];
  /** Own trails that ended or were cleared since the last update. */
  trailReset?: string[];
  /** Own lost-ship X marks, kept until the game ends. */
  lostMarks?: Array<[number, number]>;
}

export interface WorldOptions {
  navy?: NavyId;
  startPort?: PlacedPort | null;
  shipClass?: ShipClassId;
  startMoney?: number;
  /** Test/dev only; normal rooms force one. */
  hungerMultiplier?: number;
  /** Fixed room seed for repeatable prices. */
  priceSeed?: number;
  /** Neutral traffic is opt-in for direct world tests; the server defaults it on. */
  npcs?: boolean;
}

/** One neutral hull due to return after a loss or a claim. */
export interface NpcReplacement {
  kind: "merchant" | "whaler" | "privateer";
  groupId: string;
  homePortId: string;
  /** Spawn slot, so a replacement keeps a different berth. */
  slot: number;
  dueGameMs: number;
}

function hashText(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function gameCycleMs(gameDays: number): number {
  return gameDays * settings.time.hoursPerDay * 60 * 60 * 1_000;
}

/** All port economies start with local production in their stores. */
function startingPortStorage(): Map<string, GoodsAmounts> {
  const storage = new Map<string, GoodsAmounts>();
  for (const port of PLACED_PORTS) {
    if (!port.npc) storage.set(port.id, initialPortStorage(port));
  }
  return storage;
}

function startingNpcStocks(): Map<string, GoodsAmounts> {
  const stocks = new Map<string, GoodsAmounts>();
  for (const port of PLACED_PORTS) {
    if (port.npc) stocks.set(port.id, initialNpcStock(port));
  }
  return stocks;
}

export function createWorld(roomCode = "main", options: WorldOptions = {}): World {
  const kind = roomKindForCode(roomCode);
  const navy = kind === "normal" ? "British" : options.navy ?? "British";
  const firstPort = findPortByName(settings.navies[navy].firstNpcPort);
  const startPort =
    kind === "test"
      ? options.startPort ?? firstPort
      : kind === "dev"
        ? options.startPort ?? null
        : null;

  const defaultClass: ShipClassId = kind === "normal" ? "flagship" : "frigate";
  const startMoney = kind === "normal"
    ? settings.ships.startMoney.normal
    : options.startMoney ?? settings.ships.startMoney[kind];
  const hungerMultiplier = kind === "normal"
    ? settings.trade.normalHungerMultiplier
    : options.hungerMultiplier ?? settings.trade.testHungerMultiplier;
  const priceSeed = options.priceSeed ?? hashText(roomCode);

  const world: World = {
    tick: 0,
    gameSeconds: 0,
    gameMs: 0,
    roomCode,
    kind,
    navy,
    startPort,
    ports: PORT_BY_ID,
    players: new Map(),
    fleets: new Map(),
    fleetModels: new Map(),
    controlGroups: new Map(),
    fleetCommands: new Map(),
    shipCommands: new Map(),
    fleetPaths: new Map(),
    trailSent: new Map(),
    routePredictions: new Map(),
    portBattles: new Map(
      [...PORT_BY_ID.values()].map((port) => [
        port.id,
        newPortBattle(port, { timber: 0, repairMaterials: 0 }),
      ]),
    ),
    research: new Map(NAVY_IDS.map((id) => [id, emptyResearch()])),
    portResearch: new Map(),
    portAttackTargets: new Map(),
    portBatteryReady: new Map(),
    portIncomeNextGameMs: new Map(),
    captureHoldRealSeconds: settings.ports.battle.captureHoldRealSeconds,
    windFromDeg: settings.weather.windFromDeg,
    windSpeedKnots: settings.weather.windStrengthKnots,
    testFleetsSpawned: new Set(),
    nextFleetId: 1,
    owners: new Map(),
    crewPools: new Map(),
    portOwners: new Map(),
    nextShipId: 1,
    startMoney,
    startShipClass: kind === "normal" ? "flagship" : options.shipClass ?? defaultClass,
    botFleets: new Map(),
    charts: new Map(),
    notices: new Map(),
    recorder: [],
    sessionNotes: [],
    lastPerfSampleRealMs: 0,
    testScenario: undefined,
    lastManoeuvre: new Map(),
    portStorage: startingPortStorage(),
    npcStocks: startingNpcStocks(),
    priceState: createPriceState(priceSeed),
    nextProductionGameMs: gameCycleMs(settings.trade.production.cycleGameDays),
    nextPriceShiftGameMs: gameCycleMs(settings.trade.pricesCycle.shiftGameDays),
    hungerMultiplier: Math.max(0, hungerMultiplier),
    routePlans: new Map(),
    lastCoastSafetyGameMs: 0,
    engagements: new Map(),
    combatEvents: [],
    nextCombatEventId: 1,
    combatRandom: createSeededRandom(hashText(roomCode) ^ 0x9e3779b9),
    flagshipLost: [],
    playerRecords: new Map(),
    startedNavies: new Set(),
    eliminatedNavies: new Set(),
    damageCredits: new Map(),
    explodedShips: new Set(),
    gameOver: null,
    testEnemiesSpawned: new Set(),
    queuedRunOrders: new Map(),
    noticeCooldowns: new Map(),
    battleLogs: new Map(),
    nextBattleLogId: 1,
    abandonedShips: [],
    boardingFights: new Map(),
    sinkingShips: [],
    npcShips: [],
    // Direct world tests stay fast and deterministic. The server opts in by
    // default, and a test/dev room can still ask for &npc=1.
    npcEnabled: options.npcs === true,
    npcReplacements: [],
    nextNpcId: 1,
    npcLastBrainGameMs: 0,
    npcPlans: 0,
    npcPlanResults: { ok: 0, land: 0, empty: 0, outside: 0 },
    npcPlanCursor: 0,
  };
  if (world.npcEnabled) spawnNeutralTraffic(world);
  return world;
}

/** A small deterministic hash, so a returning player gets the same berth. */
function hashPlayerId(playerId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < playerId.length; i += 1) {
    hash ^= playerId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const navyStartCentres = new Map<string, { x: number; y: number }>();
const portStartCentres = new Map<string, { x: number; y: number }>();

function navyStartCentre(navy: NavyId): { x: number; y: number } {
  const cached = navyStartCentres.get(navy);
  if (cached) return cached;
  const start = settings.navies[navy].start;
  const centre = lonLatToMap(start.lonDeg, start.latDeg);
  navyStartCentres.set(navy, centre);
  return centre;
}

/** A sea point exactly the port-start distance from a port's anchorage. */
function portStartCentre(port: PlacedPort): { x: number; y: number } {
  const cached = portStartCentres.get(port.id);
  if (cached) return cached;

  const distance = settings.ports.startDistanceKm;
  let fallback: { x: number; y: number } | null = null;
  for (let ray = 0; ray < 72; ray += 1) {
    const angle = (ray / 72) * Math.PI * 2;
    const candidate = {
      x: port.anchorage.x + Math.sin(angle) * distance,
      y: port.anchorage.y - Math.cos(angle) * distance,
    };
    if (!isInsideMapFrame(candidate.x, candidate.y) || isLandAt(candidate.x, candidate.y)) {
      continue;
    }
    fallback ??= candidate;
    if (hasOffshoreClearance(candidate.x, candidate.y, settings.world.startRadiusKm + 2)) {
      portStartCentres.set(port.id, candidate);
      return candidate;
    }
  }

  const centre = fallback ?? port.anchorage;
  portStartCentres.set(port.id, centre);
  return centre;
}

function startCentreFor(world: World, navy: NavyId = world.navy): { x: number; y: number } {
  if (world.startPort && world.kind !== "normal") return portStartCentre(world.startPort);
  return navyStartCentre(navy);
}

/** A stable spot in the start area, different for each player id. */
function startSpot(
  playerId: string,
  centre: { x: number; y: number },
): { x: number; y: number; headingRad: number } {
  const hash = hashPlayerId(playerId);

  const bearingRad = (hash % 360) * DEG;
  const share = 0.55 + (((hash >>> 8) % 1000) / 1000) * 0.45;
  const distanceKm = settings.world.startRadiusKm * share;

  // The chart's y grows south, so a compass bearing points along
  // (sin bearing, -cos bearing).
  const x = centre.x + Math.sin(bearingRad) * distanceKm;
  const y = centre.y - Math.cos(bearingRad) * distanceKm;

  return {
    x,
    y,
    // Face the middle of the start area.
    headingRad: Math.atan2(centre.x - x, y - centre.y),
  };
}

/** Distance between two map points, in km. */
function distanceKm(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}


/** Neutral traffic belongs to nobody, so it uses one reserved owner key. */
const NPC_OWNER = "npc";

const NPC_MERCHANT_NAMES = [
  "Hannah", "Lively", "Betsey", "Friendship", "Dolphin", "Sally",
  "Polly", "Nancy", "Peggy", "Adventure", "Supply", "Good Intent",
];
const NPC_WHALER_NAMES = [
  "Jason", "Nantucket", "Tryal", "Amazon", "Hope", "Britannia",
];
const NPC_PRIVATEER_NAMES = ["Swift", "Rover", "Vixen"];

/** A deterministic neutral spawn point just outside a port's anchorage. */
function npcSpawnSpot(
  world: World,
  port: PlacedPort,
  slot: number,
  random: () => number,
): { x: number; y: number; headingRad: number } {
  const base = portStartCentre(port);
  for (let attempt = 0; attempt < 28; attempt += 1) {
    const degrees = slot * 137.508 + attempt * 19 + random() * 11;
    const distance = 1.2 + random() * 2.8;
    const x = base.x + Math.sin(degrees * DEG) * distance;
    const y = base.y - Math.cos(degrees * DEG) * distance;
    if (!isInsideMapFrame(x, y) || isLandAt(x, y)) continue;
    if (!hasOffshoreClearance(x, y, 0.45)) continue;
    if (world.npcShips.some((other) => distanceKm(other, { x, y }) < 1.2)) continue;
    return {
      x,
      y,
      headingRad: Math.atan2(port.anchorage.x - x, port.anchorage.y - y),
    };
  }
  return {
    x: base.x,
    y: base.y,
    headingRad: Math.atan2(port.anchorage.x - base.x, port.anchorage.y - base.y),
  };
}

function npcCargoTonnes(kind: "merchant" | "whaler" | "privateer", random: () => number): number {
  const low = kind === "whaler" ? settings.npcs.whalerCargoMinTonnes : settings.npcs.merchantCargoMinTonnes;
  const high = kind === "whaler" ? settings.npcs.whalerCargoMaxTonnes : settings.npcs.merchantCargoMaxTonnes;
  return Math.round(low + random() * Math.max(0, high - low));
}

/** Create one neutral hull. The caller decides when it enters world.npcShips. */
function createNeutralShip(
  world: World,
  kind: "merchant" | "whaler" | "privateer",
  groupId: string,
  homePort: PlacedPort,
  slot: number,
  random: () => number,
  leaderId?: string,
): Ship {
  const id = `npc-${world.nextNpcId++}`;
  const classId: ShipClassId = kind === "privateer" ? "raider" : "trade";
  const spot = npcSpawnSpot(world, homePort, slot, random);
  const names = kind === "privateer"
    ? NPC_PRIVATEER_NAMES
    : kind === "whaler"
      ? NPC_WHALER_NAMES
      : NPC_MERCHANT_NAMES;
  const name = names[(slot + world.nextNpcId) % names.length];
  const ship = createShip(id, classId, spot.x, spot.y, spot.headingRad, "British", name);
  ship.isNpc = true;
  ship.npcKind = kind;
  ship.npcGroupId = groupId;
  ship.npcGroupLeaderId = leaderId;
  ship.npcHomePortId = homePort.id;
  ship.npcDestinationPortId = null;
  ship.npcNextDecisionGameMs = 0;
  ship.npcMode = "patrol";
  ship.npcHiredBy = null;
  ship.npcContractUntilGameMs = 0;
  ship.npcEscortTargetId = null;
  ship.npcFee = kind === "privateer" ? settings.npcs.privateerFee : 0;
  ship.autoAnchor = false;
  ship.stance = kind === "privateer" ? "engage" : "avoid";
  // Neutrals are not in a player's hunger path, so they must start with full
  // provisions and stores or the sailing model treats them as too weak to move.
  ship.stores = fullStores(shipSpecFor(ship));
  // Cargo lives in the ordinary hold, but it is never put in a public snapshot.
  if (kind !== "privateer") {
    const tonnes = npcCargoTonnes(kind, random);
    const good: CargoGoodId = kind === "whaler"
      ? "whaleOil"
      : TRADE_GOOD_IDS[Math.floor(random() * TRADE_GOOD_IDS.length)] ?? "hides";
    ship.stores.cargo[good] = tonnes;
  }
  world.npcShips.push(ship);
  return ship;
}

/** The initial neutral traffic: 12 merchants, two whaling groups, 3 privateers. */
function spawnNeutralTraffic(world: World): void {
  const random = createSeededRandom(hashText(world.roomCode) ^ 0x6a09e667);
  const ports = PLACED_PORTS.length > 0 ? PLACED_PORTS : [];
  if (ports.length === 0) return;
  for (let index = 0; index < settings.npcs.merchantCount; index += 1) {
    const port = ports[index % ports.length];
    if (port) createNeutralShip(world, "merchant", "merchants", port, index, random);
  }
  for (let group = 0; group < settings.npcs.whalerGroups; group += 1) {
    const groupId = `whalers-${group + 1}`;
    const port = ports[(group * 7 + 1) % ports.length];
    if (!port) continue;
    const size = settings.npcs.whalerGroupSizes[group] ?? 2;
    let leaderId: string | undefined;
    for (let member = 0; member < size; member += 1) {
      const ship = createNeutralShip(
        world,
        "whaler",
        groupId,
        port,
        20 + group * 5 + member,
        random,
        leaderId,
      );
      leaderId ??= ship.id;
    }
  }
  for (let index = 0; index < settings.npcs.privateerCount; index += 1) {
    const port = ports[(index * 9 + 5) % ports.length];
    if (port) createNeutralShip(world, "privateer", `privateers-${index + 1}`, port, 40 + index, random);
  }
}

function npcDestinationPort(world: World, ship: Ship, excludeId?: string | null): PlacedPort {
  // Coastal trade stays local. Planning a Jamaica-to-Brazil route for a
  // 40-crew merchant was both unrealistic and far too expensive at 2 Hz.
  const nearby = PLACED_PORTS.filter((port) =>
    distanceKm(ship, port.anchorage) <= settings.npcs.voyageRangeKm,
  );
  const ports = nearby.length > 0 ? nearby : PLACED_PORTS;
  const seed = hashText(`${ship.id}:${Math.floor(world.gameMs / (10 * 60 * 1000))}`);
  let index = seed % ports.length;
  if (ports.length > 1 && (ports[index]?.id === ship.npcHomePortId || ports[index]?.id === excludeId)) {
    index = (index + 1) % ports.length;
  }
  return ports[index] ?? PLACED_PORTS[0]!;
}

interface NpcPlanBudget {
  left: number;
}

function npcPlanAllowed(budget?: NpcPlanBudget): boolean {
  if (!budget) return true;
  if (budget.left <= 0) return false;
  budget.left -= 1;
  return true;
}

/** An offshore cruise point for a lone local trader with no second port near. */
function npcCruisePoint(world: World, ship: Ship): { x: number; y: number } {
  const seed = hashText(`${ship.id}:${Math.floor(world.gameMs / (15 * 60 * 1000))}`);
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const angle = ((seed % 360) + attempt * 37) * DEG;
    const distance = 12 + ((seed >>> 8) % 12) + attempt * 0.4;
    const x = ship.x + Math.sin(angle) * distance;
    const y = ship.y - Math.cos(angle) * distance;
    if (!isInsideMapFrame(x, y) || isLandAt(x, y)) continue;
    if (!hasOffshoreClearance(x, y, 0.6)) continue;
    return { x, y };
  }
  return { x: ship.x, y: ship.y };
}

/** A point away from the goal a stopped neutral was trying to reach. */
function npcRecoveryPoint(
  world: World,
  ship: Ship,
  blockedGoal: { x: number; y: number } | undefined,
): { x: number; y: number } {
  if (blockedGoal) {
    const away = Math.atan2(ship.x - blockedGoal.x, -(ship.y - blockedGoal.y));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const angle = away + (attempt % 2 === 0 ? 1 : -1) * Math.ceil(attempt / 2) * 0.25;
      const distance = 12 + attempt * 0.8;
      const x = ship.x + Math.sin(angle) * distance;
      const y = ship.y - Math.cos(angle) * distance;
      if (!isInsideMapFrame(x, y) || isLandAt(x, y)) continue;
      if (!hasOffshoreClearance(x, y, 0.6)) continue;
      return { x, y };
    }
  }
  return npcCruisePoint(world, ship);
}

/** Give a neutral hull a fresh planned course to a port anchorage. */
function sendNpcToPort(
  world: World,
  ship: Ship,
  port: PlacedPort,
  budget?: NpcPlanBudget,
): boolean {
  ship.npcDestinationPortId = port.id;
  // Neutral traffic meets a port at its offshore rendezvous. The anchorage
  // itself is a shallow, crowded pilotage problem that is not modelled here.
  const base = portStartCentre(port);
  const goal = { x: base.x, y: base.y };
  if (!npcPlanAllowed(budget)) return false;
  if (installRoute(world, NPC_OWNER, ship, goal, "point", null, true)) return true;
  const sea = nearestSeaPoint(goal, isLandAt, 50, isInsideMapFrame);
  if (!sea || !npcPlanAllowed(budget)) return false;
  return installRoute(world, NPC_OWNER, ship, sea, "point", null, true);
}

function npcCourseGoalNear(ship: Ship, goal: { x: number; y: number }, toleranceKm: number): boolean {
  return Boolean(ship.route && distanceKm(ship.route.goal, goal) <= toleranceKm);
}

function sendNpcToPoint(
  world: World,
  ship: Ship,
  goal: { x: number; y: number },
  budget?: NpcPlanBudget,
): boolean {
  if (npcCourseGoalNear(ship, goal, settings.npcs.followReplanKm)) return true;
  if (!npcPlanAllowed(budget)) return false;
  return installRoute(world, NPC_OWNER, ship, goal, "point", null, true);
}

function npcGroupLeader(world: World, ship: Ship): Ship | undefined {
  if (!ship.npcGroupLeaderId) return undefined;
  return world.npcShips.find((other) =>
    other.id === ship.npcGroupLeaderId && !other.abandoned && !other.npcClaimed,
  );
}

/** Position an escort or formation follower beside the hull it protects. */
function npcFollowGoal(target: Ship, offsetKm: number): { x: number; y: number } {
  return {
    x: target.x - Math.sin(target.headingRad) * offsetKm,
    y: target.y + Math.cos(target.headingRad) * offsetKm,
  };
}

function expireNpcContract(world: World, ship: Ship): void {
  if (!ship.npcHiredBy || !ship.npcContractUntilGameMs) return;
  if (world.gameMs < ship.npcContractUntilGameMs) return;
  const playerId = ship.npcHiredBy;
  ship.npcHiredBy = null;
  ship.npcContractUntilGameMs = 0;
  ship.npcEscortTargetId = null;
  ship.npcMode = "patrol";
  ship.route = null;
  ship.order = null;
  pushNotice(world, playerId, `${ship.name}'s privateer contract has ended.`);
  recordWorldEvent(world, "npc", `privateer contract ended: ${ship.name}`, {
    privateTo: playerId,
    data: { action: "contractFailed", kind: "privateer" },
  });
}

function scheduleNpcReplacement(world: World, ship: Ship): void {
  const due = world.gameMs +
    settings.npcs.replacementRealMinutes * 60 * 1000 * settings.time.sailingTimeScale;
  world.npcReplacements.push({
    kind: ship.npcKind ?? "merchant",
    groupId: ship.npcGroupId ?? "merchants",
    homePortId: ship.npcHomePortId ?? PLACED_PORTS[0]?.id ?? "",
    slot: world.nextNpcId,
    dueGameMs: due,
  });
}

function replaceDueNpcs(world: World): void {
  if (world.npcReplacements.length === 0) return;
  const due = world.npcReplacements.filter((entry) => entry.dueGameMs <= world.gameMs);
  if (due.length === 0) return;
  world.npcReplacements = world.npcReplacements.filter((entry) => entry.dueGameMs > world.gameMs);
  const random = createSeededRandom(hashText(`${world.roomCode}:${world.gameMs}:npcs`));
  for (const entry of due) {
    const port = PORT_BY_ID.get(entry.homePortId);
    if (!port) continue;
    createNeutralShip(world, entry.kind, entry.groupId, port, entry.slot, random);
  }
}

/** A privateer's simple choices, run at the 2 Hz neutral cadence. */
function steerNeutralShip(world: World, ship: Ship, budget?: NpcPlanBudget): void {
  if (ship.abandoned || ship.surrendered || ship.boardingShipId || world.boardingFights.has(ship.id)) return;
  expireNpcContract(world, ship);
  // Neutral hulls do not use the player's startRouteLeg arrival path, so clear
  // their own finished leg here instead of lying stopped with a stale route.
  if (ship.route) {
    const arrivalKm = ship.route.arrivalKm ?? settings.sailing.arrivalRadiusKm;
    if (distanceKm(ship, ship.route.goal) <= arrivalKm + 0.25) {
      ship.route = null;
      ship.order = null;
      ship.helmTarget = undefined;
      ship.arrived = true;
    }
  }

  // A neutral hull pinned on a coast gets one seaward course of its own. The
  // player stuck-recovery path is deliberately not used for neutral traffic.
  if (ship.speedKnots >= 0.5) {
    ship.npcStoppedSinceGameMs = undefined;
    ship.npcRecovering = false;
    ship.npcRecoveryGoal = undefined;
  } else {
    ship.npcStoppedSinceGameMs ??= world.gameMs;
    if (world.gameMs - ship.npcStoppedSinceGameMs >=
      settings.npcs.stuckRecoverGameMinutes * 60 * 1000) {
      ship.npcRecoveryGoal = npcRecoveryPoint(world, ship, ship.route?.goal);
      ship.route = null;
      ship.order = null;
      ship.helmTarget = undefined;
      ship.npcDestinationPortId = null;
      ship.npcRecovering = true;
      ship.npcStoppedSinceGameMs = world.gameMs;
    }
  }
  if (ship.npcRecovering) {
    if (!ship.route && !ship.order) {
      const goal = ship.npcRecoveryGoal ?? npcCruisePoint(world, ship);
      if (sendNpcToPoint(world, ship, goal, budget)) ship.npcRecoveryGoal = undefined;
    }
    return;
  }

  if (ship.npcKind === "privateer" && ship.npcMode === "escort" && ship.npcHiredBy) {
    const target = shipsForOwner(world, ship.npcHiredBy).find((candidate) =>
      candidate.id === ship.npcEscortTargetId,
    );
    if (target) {
      sendNpcToPoint(world, ship, npcFollowGoal(target, settings.npcs.escortOffsetKm), budget);
      return;
    }
  }

  if (ship.npcKind === "privateer" && ship.npcMode === "raid" && ship.npcHiredBy) {
    let best: Ship | null = null;
    let bestKm: number = settings.npcs.sightKm;
    for (const other of world.npcShips) {
      if (other === ship || other.abandoned || other.npcClaimed) continue;
      if (other.npcKind === "privateer") continue;
      const km = distanceKm(ship, other);
      if (km < bestKm) {
        bestKm = km;
        best = other;
      }
    }
    if (best) {
      sendNpcToPoint(world, ship, npcFollowGoal(best, 0.6), budget);
      return;
    }
  }

  const leader = npcGroupLeader(world, ship);
  if (leader) {
    // A whaler follower copies the group leader's one planned track instead of
    // re-planning its own route every few seconds. That keeps the 2 Hz brain
    // cheap and the group visibly together.
    if (leader.route) {
      if (!ship.route || ship.route.plannedTick !== leader.route.plannedTick) {
        ship.route = { ...leader.route, index: 0 };
        ship.order = { type: "sailTo", x: leader.route.goal.x, y: leader.route.goal.y };
        ship.helmTarget = undefined;
      }
    } else if (!ship.route && !ship.order) {
      sendNpcToPoint(world, ship, npcFollowGoal(leader, 0.35), budget);
    }
    return;
  }

  if (ship.route || ship.order) return;

  if (ship.npcKind === "privateer") {
    const nearby = PLACED_PORTS.filter((port) =>
      port.id !== ship.npcDestinationPortId &&
      distanceKm(ship, port.anchorage) <= settings.npcs.voyageRangeKm
    );
    if (nearby.length === 0) {
      sendNpcToPoint(world, ship, npcCruisePoint(world, ship), budget);
      return;
    }
    const port = npcDestinationPort(world, ship, ship.npcDestinationPortId);
    sendNpcToPort(world, ship, port, budget);
    return;
  }

  let destination = ship.npcDestinationPortId
    ? PORT_BY_ID.get(ship.npcDestinationPortId) ?? null
    : null;
  // Reaching the rendezvous clears the destination, otherwise the next brain
  // tick would order the same short approach again and again. The old id is
  // still used as the exclusion when choosing the next port.
  if (destination && distanceKm(ship, portStartCentre(destination)) <= 4) destination = null;
  if (!destination) {
    const nearby = PLACED_PORTS.filter((port) =>
      port.id !== ship.npcDestinationPortId &&
      distanceKm(ship, port.anchorage) <= settings.npcs.voyageRangeKm
    );
    if (nearby.length === 0) {
      sendNpcToPoint(world, ship, npcCruisePoint(world, ship), budget);
      return;
    }
    destination = npcDestinationPort(world, ship, ship.npcDestinationPortId);
  }
  sendNpcToPort(world, ship, destination, budget);
}

/** 3I: the shared research pool for one navy. */
export function researchStateForNavy(world: World, navy: NavyId): NavyResearch {
  let state = world.research.get(navy);
  if (!state) {
    state = emptyResearch();
    world.research.set(navy, state);
  }
  return state;
}

export function navyForPlayer(world: World, playerId: string): NavyId | null {
  return world.playerRecords.get(playerId)?.navy ?? world.fleets.get(playerId)?.[0]?.navy ?? null;
}

export function researchStateForPlayer(world: World, playerId: string): NavyResearch | null {
  const navy = navyForPlayer(world, playerId);
  return navy ? researchStateForNavy(world, navy) : null;
}

export function setResearchStateForNavy(world: World, navy: NavyId, state: NavyResearch): void {
  world.research.set(navy, state);
}

const EMPTY_RESEARCH_MODIFIERS: ResearchModifiers = computeResearchModifiers(new Map());

/** Modifiers for fitted ship levels only; an unfitted ship costs nothing. */
export function shipResearchModifiers(ship: Pick<Ship, "research">): ResearchModifiers {
  const fitted = ship.research?.fitted;
  if (!fitted || fitted.size === 0) return EMPTY_RESEARCH_MODIFIERS;
  return computeResearchModifiers(fitted);
}

/** 3I: class base sight (25 km, 15 km for a fire ship) times Chronometer. */
export function shipSightRadiusKm(ship: Pick<Ship, "classId" | "research">): number {
  return perShipSightKm(ship.classId, shipResearchModifiers(ship));
}

/** Port upgrades include levels carried over from the port's previous owner. */
export function portResearchLevelsFor(world: World, portId: string): Map<string, number> {
  const battle = world.portBattles.get(portId);
  const navy = battle?.ownerId ? navyForPlayer(world, battle.ownerId) : null;
  const navyLevels = navy ? researchStateForNavy(world, navy).levels : new Map<string, number>();
  return mergeResearchLevels(navyLevels, world.portResearch.get(portId));
}

export function portModifiersFor(world: World, portId: string): ResearchModifiers["port"] {
  return computeResearchModifiers(portResearchLevelsFor(world, portId)).port;
}

/** Warehouse research increases every owned port's shared storage. */
export function portStorageLimitFor(world: World, port: Pick<PlacedPort, "id" | "size">): number {
  return Math.round(portStorageLimit(port) * portModifiersFor(world, port.id).storage);
}

/** A ship can fit upgrades only while docked at a port its player may use. */
export function canFitAtDock(world: World, playerId: string, ship: Ship): boolean {
  if (!ship.dockedPortId || ship.deliveryPortId) return false;
  const port = world.ports.get(ship.dockedPortId);
  return Boolean(port && portUsableForBuying(world, port, playerId));
}

/** Buy one level from the navy's shared pool, with a reason on rejection. */
export function researchUpgradeOrder(
  world: World,
  playerId: string,
  upgradeId: unknown,
  level: unknown,
): boolean {
  if (world.gameOver || typeof upgradeId !== "string" || typeof level !== "number") return false;
  const navy = navyForPlayer(world, playerId);
  if (!navy) return false;
  if (!researchTreeFor(navy).some((upgrade) => upgrade.id === upgradeId)) {
    pushNotice(world, playerId, "That upgrade is not in your navy's tree.");
    return false;
  }
  const state = researchStateForNavy(world, navy);
  const result = buyResearch(state, upgradeId, level);
  if (result.problem) {
    pushNotice(world, playerId, result.problem);
    return false;
  }
  world.research.set(navy, result.state);
  const upgrade = researchUpgrade(upgradeId);
  pushNotice(world, playerId, `Unlocked ${upgrade?.name ?? upgradeId} L${level}.`);
  recordWorldEvent(world, "research",
    `unlocked ${upgrade?.name ?? upgradeId} L${level} for ${state.points.toFixed(0)} points left`, {
      privateTo: playerId,
      data: { upgrade: upgradeId, level, cost: researchCostPoints(upgradeId, level) },
    });
  return true;
}

/** Fit every unlocked ship upgrade to one docked ship. */
export function fitShipUpgrades(world: World, playerId: string, shipId: unknown): boolean {
  if (world.gameOver) return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship) return false;
  if (!canFitAtDock(world, playerId, ship)) {
    pushNotice(world, playerId, "Not docked at your port");
    return false;
  }
  const state = researchStateForPlayer(world, playerId);
  const owner = world.owners.get(playerId);
  if (!state || !owner) return false;
  const portModifiers = ship.dockedPortId ? portModifiersFor(world, ship.dockedPortId) : undefined;
  const plan = fittingPlan({
    classId: ship.classId,
    fitted: ship.research?.fitted ?? new Map(),
    unlocked: state.levels,
    portModifiers,
  });
  if (plan.missingLevels <= 0) {
    pushNotice(world, playerId, "All unlocked upgrades are fitted");
    return false;
  }
  if (owner.money < plan.cost) {
    pushNotice(world, playerId, "Not enough money");
    return false;
  }
  owner.money -= plan.cost;
  ship.research = {
    fitted: fittedAfterUpgrade(ship.research?.fitted ?? new Map(), plan),
    dockUntilGameMs: Math.max(ship.research?.dockUntilGameMs ?? 0, world.gameMs + plan.gameMs),
  };
  pushNotice(world, playerId,
    `Ship upgraded: ${ship.name} (${plan.missingLevels} levels, ${plan.cost} pieces, ${plan.gameDays} day).`);
  recordWorldEvent(world, "upgrade",
    `${ship.classId} fitted ${plan.missingLevels} levels for ${plan.cost}`, {
      privateTo: playerId,
      data: { shipClass: ship.classId, levels: plan.missingLevels, cost: plan.cost },
    });
  return true;
}

/** Fit every eligible docked ship in the player's fleet. */
export function fitAllDockedShips(world: World, playerId: string): number {
  let fitted = 0;
  for (const ship of shipsForOwner(world, playerId)) {
    if (!canFitAtDock(world, playerId, ship)) continue;
    const state = researchStateForPlayer(world, playerId);
    if (!state) continue;
    const plan = fittingPlan({
      classId: ship.classId,
      fitted: ship.research?.fitted ?? new Map(),
      unlocked: state.levels,
      portModifiers: ship.dockedPortId ? portModifiersFor(world, ship.dockedPortId) : undefined,
    });
    if (plan.missingLevels <= 0) continue;
    if (fitShipUpgrades(world, playerId, ship.id)) fitted += 1;
  }
  if (fitted > 0) pushNotice(world, playerId, `Upgraded ${fitted} docked ships.`);
  return fitted;
}

/** 3I test/dev tools: award units, unlock everything, set points, reset. */
export function giveResearchUnits(world: World, playerId: string, units: number): number {
  if (world.kind === "normal" || world.gameOver) return 0;
  const navy = navyForPlayer(world, playerId);
  const state = navy ? researchStateForNavy(world, navy) : null;
  if (!navy || !state || !Number.isFinite(units) || units <= 0) return 0;
  world.research.set(navy, { ...state, points: state.points + units * settings.research.pointsPerUnit });
  return Math.floor(units);
}

export function unlockAllResearch(world: World, playerId: string): number {
  if (world.kind === "normal" || world.gameOver) return 0;
  const navy = navyForPlayer(world, playerId);
  const state = navy ? researchStateForNavy(world, navy) : null;
  if (!navy || !state) return 0;
  const levels = new Map(state.levels);
  for (const upgrade of researchTreeFor(navy)) levels.set(upgrade.id, upgrade.levels.length);
  world.research.set(navy, { ...state, levels });
  return levels.size;
}

export function setCapturePoints(world: World, playerId: string, upgradeId: string, points: number): boolean {
  if (world.kind === "normal" || world.gameOver) return false;
  const navy = navyForPlayer(world, playerId);
  const state = navy ? researchStateForNavy(world, navy) : null;
  if (!navy || !state || !Number.isInteger(points) || points < 0) return false;
  if (!researchUpgrade(upgradeId)) return false;
  const capturePoints = new Map(state.capturePoints);
  capturePoints.set(upgradeId, points);
  world.research.set(navy, { ...state, capturePoints });
  return true;
}

export function resetNavyResearch(world: World, playerId: string): boolean {
  if (world.kind === "normal" || world.gameOver) return false;
  const navy = navyForPlayer(world, playerId);
  if (!navy) return false;
  world.research.set(navy, emptyResearch());
  return true;
}

/** Spawn reveal marks blocks known without paying the exploration award. */
function seedExploredBlocks(world: World, playerId: string, chart: ChartState): void {
  if (chart.all || chart.pendingCells.length === 0) return;
  const navy = navyForPlayer(world, playerId);
  if (!navy) return;
  const state = researchStateForNavy(world, navy);
  const exploredBlocks = new Set(state.exploredBlocks);
  for (const cell of chart.pendingCells) exploredBlocks.add(blockIdForCell(cell));
  world.research.set(navy, { ...state, exploredBlocks });
}

/** Pay the first-time award for every map block these cells touched. */
function awardExploredCells(world: World, playerId: string, chart: ChartState): void {
  if (chart.all || chart.pendingCells.length === 0) return;
  const navy = navyForPlayer(world, playerId);
  if (!navy) return;
  const state = researchStateForNavy(world, navy);
  const result = awardDiscoveredBlocks(state, chart.pendingCells.map(blockIdForCell));
  if (result.added <= 0) return;
  world.research.set(navy, result.state);
}

/** First capture of an upgrade unlocks L1; repeats earn points to the next level. */
function unlockResearchFromCapture(
  world: World,
  playerId: string,
  captured: ReadonlyMap<string, number> | Record<string, number>,
): void {
  const navy = navyForPlayer(world, playerId);
  if (!navy) return;
  const state = researchStateForNavy(world, navy);
  const result = applyCaptureUnlocks(state, captured);
  if (result.unlocked.length === 0 && result.points.length === 0) return;
  world.research.set(navy, result.state);
  for (const entry of result.unlocked) {
    const name = researchUpgrade(entry.id)?.name ?? entry.id;
    pushNotice(world, playerId, entry.level === 1
      ? `Unlocked ${name} L1 by capture`
      : `Unlocked ${name} L${entry.level} by capture`);
    recordWorldEvent(world, "research", `capture unlocked ${name} L${entry.level}`, {
      privateTo: playerId,
      data: { upgrade: entry.id, level: entry.level, byCapture: true },
    });
  }
  for (const entry of result.points) {
    if (entry.level >= 3) continue;
    const name = researchUpgrade(entry.id)?.name ?? entry.id;
    pushNotice(world, playerId, `Capture points ${entry.points} of ${settings.research.capturePointsPerLevel} for ${name}`);
  }
}

/** The neutral layer's 2 Hz brain and its 30-real-minute replacement queue. */
export function updateNpcs(world: World): void {
  if (!world.npcEnabled) return;
  const intervalMs = settings.time.sailingTimeScale * 1000 / settings.npcs.brainHz;
  if (world.gameMs - world.npcLastBrainGameMs < intervalMs) return;
  world.npcLastBrainGameMs = world.gameMs;
  replaceDueNpcs(world);
  const ships = [...world.npcShips];
  const start = ships.length > 0 ? world.npcPlanCursor % ships.length : 0;
  const budget: NpcPlanBudget = { left: settings.npcs.routePlansPerBrain };
  for (let index = 0; index < ships.length; index += 1) {
    const ship = ships[(start + index) % ships.length]!;
    if (ship.damage.hull <= 0 || ship.npcClaimed) {
      world.npcShips = world.npcShips.filter((candidate) => candidate.id !== ship.id);
      if (!ship.npcClaimed) scheduleNpcReplacement(world, ship);
      continue;
    }
    steerNeutralShip(world, ship, budget);
  }
  world.npcPlanCursor = ships.length > 0 ? (start + 1) % ships.length : 0;
}

/** Test/dev view of the neutral layer, without any cargo contents. */
export function npcSummary(world: World): Array<{ id: string; kind: string; groupId: string; hiredBy: string | null }> {
  return world.npcShips.map((ship) => ({
    id: ship.id,
    kind: ship.npcKind ?? "merchant",
    groupId: ship.npcGroupId ?? "",
    hiredBy: ship.npcHiredBy ?? null,
  }));
}

function npcLooterFor(
  world: World,
  playerId: string,
  shipId: string | undefined,
): Ship | null {
  const own = shipsForOwner(world, playerId);
  if (shipId) return own.find((candidate) => candidate.id === shipId) ?? null;
  return own[0] ?? null;
}

/**
 * Loot and leave: take what fits from a neutral hull that has been boarded or
 * abandoned, and leave the empty hull afloat. The cargo is never exposed before
 * this point.
 */
export function lootNpcShip(
  world: World,
  playerId: string,
  targetId: unknown,
  looterId?: unknown,
): boolean {
  if (world.gameOver || typeof targetId !== "string") return false;
  const target = world.npcShips.find((candidate) => candidate.id === targetId) ??
    world.abandonedShips.find((candidate) => candidate.id === targetId);
  if (!target || !target.isNpc) return false;
  if (!target.abandoned && !target.surrendered && target.crew > 0) {
    pushNotice(world, playerId, "Board or accept the surrender before looting.");
    return false;
  }
  const looter = npcLooterFor(world, playerId, typeof looterId === "string" ? looterId : undefined);
  if (!looter) return false;
  if (Math.hypot(looter.x - target.x, looter.y - target.y) > settings.combat.transferRangeM / 1000) {
    pushNotice(world, playerId, "Move alongside to loot.");
    return false;
  }
  const capacities = shipStoreCapacities(shipSpecFor(looter));
  let free = Math.max(0, capacities.cargo - cargoTotal(looter.stores.cargo));
  let taken = 0;
  for (const good of TRADE_GOOD_IDS) {
    const amount = Math.max(0, target.stores.cargo[good] ?? 0);
    if (amount <= 0 || free <= 0) continue;
    const moved = Math.min(amount, free);
    target.stores.cargo[good] = amount - moved;
    looter.stores.cargo[good] = (looter.stores.cargo[good] ?? 0) + moved;
    free -= moved;
    taken += moved;
  }
  if (taken <= 0) {
    pushNotice(world, playerId, target.npcLooted ? "That prize has already been looted." : "No cargo space for the prize goods.");
    return false;
  }
  target.npcLooted = true;
  pushNotice(world, playerId, `Looted ${Math.round(taken)} tonnes and left ${target.name} afloat.`);
  recordWorldEvent(world, "npc", `looted ${Math.round(taken)} t from ${target.npcKind ?? "merchant"}`, {
    privateTo: playerId,
    data: { action: "loot", kind: target.npcKind ?? "merchant", tonnes: taken },
  });
  return true;
}

/** Hire a privateer for six game days. Escorts follow one of the player's ships. */
export function hirePrivateer(
  world: World,
  playerId: string,
  shipId: unknown,
  mode: unknown,
  escortTargetId?: unknown,
): boolean {
  if (world.gameOver || typeof shipId !== "string") return false;
  if (mode !== "escort" && mode !== "raid" && mode !== "patrol") return false;
  const owner = world.owners.get(playerId);
  const privateer = world.npcShips.find((ship) => ship.id === shipId && ship.npcKind === "privateer");
  if (!owner || !privateer || privateer.abandoned || privateer.npcClaimed) return false;
  if (privateer.npcHiredBy && privateer.npcHiredBy !== playerId &&
    world.gameMs < (privateer.npcContractUntilGameMs ?? 0)) {
    pushNotice(world, playerId, "That privateer is under another contract.");
    return false;
  }
  const own = shipsForOwner(world, playerId);
  const near = own.some((ship) =>
    Math.hypot(ship.x - privateer.x, ship.y - privateer.y) <= settings.fog.sightRangeKm,
  );
  if (!near) return false;
  const target = typeof escortTargetId === "string"
    ? own.find((ship) => ship.id === escortTargetId) ?? null
    : null;
  if (mode === "escort" && !target) return false;
  const fee = mode === "escort" ? settings.npcs.escortFee : settings.npcs.privateerFee;
  if (owner.money < fee) {
    pushNotice(world, playerId, "Not enough money for that contract.");
    return false;
  }
  owner.money -= fee;
  privateer.npcHiredBy = playerId;
  privateer.npcMode = mode;
  privateer.npcEscortTargetId = target?.id ?? null;
  privateer.npcContractUntilGameMs = world.gameMs + gameCycleMs(settings.npcs.contractGameDays);
  privateer.npcDestinationPortId = null;
  privateer.route = null;
  privateer.order = null;
  pushNotice(world, playerId, `${privateer.name} hired for six game days (${mode}).`);
  recordWorldEvent(world, "npc", `hired privateer ${mode} for ${fee}`, {
    privateTo: playerId,
    data: { action: "contractPaid", mode, fee },
  });
  return true;
}

/** Change an existing privateer contract, keeping its expiry. */
export function setPrivateerMode(
  world: World,
  playerId: string,
  shipId: unknown,
  mode: unknown,
  escortTargetId?: unknown,
): boolean {
  if (world.gameOver || typeof shipId !== "string") return false;
  if (mode !== "escort" && mode !== "raid" && mode !== "patrol") return false;
  const privateer = world.npcShips.find((ship) => ship.id === shipId && ship.npcKind === "privateer");
  if (!privateer || privateer.npcHiredBy !== playerId) return false;
  if (world.gameMs >= (privateer.npcContractUntilGameMs ?? 0)) return false;
  const target = typeof escortTargetId === "string"
    ? shipsForOwner(world, playerId).find((ship) => ship.id === escortTargetId) ?? null
    : null;
  if (mode === "escort" && !target) return false;
  privateer.npcMode = mode;
  privateer.npcEscortTargetId = target?.id ?? null;
  privateer.npcDestinationPortId = null;
  privateer.route = null;
  privateer.order = null;
  pushNotice(world, playerId, `${privateer.name} is now on ${mode}.`);
  return true;
}

/**
 * Pick a berth for a new player. If the deterministic berth is too close to an
 * existing ship, or on land, walk around the start circle until there is room.
 */
function newPlayerSpot(
  world: World,
  playerId: string,
  startNavy: NavyId = world.navy,
): { x: number; y: number; headingRad: number } {
  const centre = startCentreFor(world, startNavy);
  const initial = startSpot(playerId, centre);

  // A second test-room player starts 2-4 km from the first, facing them, so
  // the two devices can see each other at once. Water and the 8 km clearance
  // are checked by walking around the first ship.
  const firstOther = [...world.players.values()][0];
  if (world.kind !== "normal" && world.startPort && firstOther) {
    const hash = hashPlayerId(playerId);
    const bearing = ((hash % 360) * Math.PI) / 180;
    const min = settings.world.testNeighbourMinKm;
    const max = settings.world.testNeighbourMaxKm;
    const distance = min + ((hash >>> 9) % 1000) / 1000 * (max - min);
    let fallback: { x: number; y: number } | null = null;
    for (let attempt = 0; attempt < 72; attempt += 1) {
      const angle = bearing + attempt * (Math.PI / 36);
      const candidate = {
        x: firstOther.x + Math.sin(angle) * distance,
        y: firstOther.y - Math.cos(angle) * distance,
      };
      if (!isInsideMapFrame(candidate.x, candidate.y) || isLandAt(candidate.x, candidate.y)) continue;
      fallback ??= candidate;
      if (hasOffshoreClearance(candidate.x, candidate.y, settings.route.clearanceKm)) {
        fallback = candidate;
        break;
      }
    }
    if (fallback) {
      return {
        x: fallback.x,
        y: fallback.y,
        headingRad: Math.atan2(firstOther.x - fallback.x, fallback.y - firstOther.y),
      };
    }
  }
  const offsetX = initial.x - centre.x;
  const offsetY = initial.y - centre.y;
  const radius = Math.hypot(offsetX, offsetY);
  let bearing = Math.atan2(offsetX, offsetY);

  let spot = initial;
  for (let attempt = 0; attempt < 72; attempt += 1) {
    const candidate = {
      x: centre.x + Math.sin(bearing) * radius,
      y: centre.y - Math.cos(bearing) * radius,
    };

    const occupied = [...world.players.values()];
    for (const fleet of world.fleets.values()) occupied.push(...fleet);
    for (const fleet of world.botFleets.values()) occupied.push(...fleet);
    const clear =
      isInsideMapFrame(candidate.x, candidate.y) &&
      !isLandAt(candidate.x, candidate.y) &&
      occupied.every(
        (ship) => distanceKm(ship, candidate) >= settings.world.minimumSeparationKm,
      );
    if (clear) {
      spot = {
        ...candidate,
        headingRad: Math.atan2(centre.x - candidate.x, candidate.y - centre.y),
      };
      break;
    }

    bearing += 137.5 * DEG;
  }

  return spot;
}

/**
 * Test and debug rooms get the faster frigate so a chart can be explored
 * quickly. Every other room keeps the flagship and its real sailing numbers.
 */
export function shipClassForRoom(roomCode: string): ShipClassId {
  return roomCode.startsWith("test") || roomCode.startsWith("dev-")
    ? "frigate"
    : "flagship";
}

function initialShipName(world: World, playerId: string): string {
  const pool = SHIP_NAMES[world.navy];
  return pool[hashPlayerId(playerId) % pool.length] ?? shipTypeFor(world.navy, "flagship").name;
}

/** A player's display name. The id is shown if no name was chosen. */
export function playerName(world: World, playerId: string): string {
  return world.playerRecords.get(playerId)?.name ?? playerId;
}

/** Test/dev `&name=` display name. Empty names are ignored. */
export function setPlayerName(
  world: World,
  playerId: string,
  rawName: unknown,
  trusted = false,
): boolean {
  if ((world.kind === "normal" && !trusted) || typeof rawName !== "string") return false;
  const name = rawName.trim().slice(0, 24);
  if (!name || /[\u0000-\u001f\u007f<>]/.test(name)) return false;
  if (!trusted && !/^[A-Za-z0-9 _-]{1,20}$/.test(name)) return false;
  const record = world.playerRecords.get(playerId);
  if (!record) return false;
  record.name = name;
  return true;
}

/** True while this real player still owns their flagship. */
export function playerHasFlagship(world: World, playerId: string): boolean {
  const record = world.playerRecords.get(playerId);
  if (!record || record.eliminated || !record.flagshipId) return false;
  return shipsForOwner(world, playerId).some((ship) => ship.id === record.flagshipId);
}

/** The current standings, human players only. Dummies never appear. */
export function playerStandings(world: World): PlayerStanding[] {
  return [...world.playerRecords.values()].map((record) => ({
    id: record.id,
    navy: record.navy,
    hasFlagship: playerHasFlagship(world, record.id),
  }));
}

/** Add a player's first ship once. A returning id keeps its fleet and chart. */
export function addPlayer(
  world: World,
  playerId: string,
  classId: ShipClassId = world.startShipClass,
  startMoney: number = world.startMoney,
  navy: NavyId = world.navy,
  /** Where the hull is placed. A lobby start uses the player's own navy. */
  startNavy: NavyId = navy,
  /** A started lobby supplies the permanent flagship name. */
  shipName?: string,
): Ship {
  const existing = world.players.get(playerId);
  if (existing) {
    // A returning player keeps the same chart. This also repairs an old
    // room created before charts or fleets existed.
    if (!world.fleets.has(playerId)) world.fleets.set(playerId, [existing]);
    if (!world.owners.has(playerId)) {
      world.owners.set(playerId, { money: startMoney, selectedShipId: existing.id, journeys: new Map(), lostMarks: [], routeLineEnabled: true, tradeRoutes: new Map() });
    }
    if (!world.charts.has(playerId)) {
      const chart = createChart(world.kind);
      world.charts.set(playerId, chart);
      const clock = gameClockAt(world.gameMs);
      const startMoon = world.testMoonPhase ?? moonPhase(world.gameMs).phase;
      revealCircle(chart, existing.x, existing.y, sightRangeKm(
        { daySightKm: shipSightRadiusKm(existing), lightsOn: false },
        settings.fog.nightSightEnabled ? (world.testDaylight ?? clock.daylight) : 1,
        startMoon,
        false,
      ));
      seedExploredBlocks(world, playerId, chart);
    }
    if (!existing.research) {
      const navy = existing.navy;
      existing.research = {
        fitted: newShipUpgrades(researchStateForNavy(world, navy).levels),
        dockUntilGameMs: 0,
      };
    }
    if (!world.playerRecords.has(playerId)) {
      world.playerRecords.set(playerId, {
        id: playerId,
        name: playerId,
        navy: existing.navy,
        flagshipId: existing.id,
        flagshipName: existing.name,
        flagshipStartedRealMs: combatRealSeconds(world) * 1000,
        stats: emptyStats(),
      });
      existing.isFlagship = true;
      world.startedNavies.add(existing.navy);
    }
    return existing;
  }

  const spot = newPlayerSpot(world, playerId, startNavy);
  const ship = createShip(
    playerId,
    classId,
    spot.x,
    spot.y,
    spot.headingRad,
    navy,
    shipName ?? initialShipName(world, playerId),
  );
  // Starting ships are ready for sea at once. Only bought ships arrive empty.
  ship.crew = ship.fullCrew;
  ship.damage.crew = ship.crew;
  ship.stores = fullStores(shipTypeFor(navy, classId));
  ship.research = {
    fitted: newShipUpgrades(researchStateForNavy(world, navy).levels),
    dockUntilGameMs: 0,
  };
  ship.isFlagship = true;
  world.players.set(playerId, ship);
  world.fleets.set(playerId, [ship]);
  world.owners.set(playerId, { money: startMoney, selectedShipId: ship.id, journeys: new Map(), lostMarks: [], routeLineEnabled: true, tradeRoutes: new Map() });
  world.playerRecords.set(playerId, {
    id: playerId,
    name: playerId,
    navy,
    flagshipId: ship.id,
    flagshipName: ship.name,
    flagshipStartedRealMs: combatRealSeconds(world) * 1000,
    stats: emptyStats(),
  });
  world.startedNavies.add(navy);

  const chart = createChart(world.kind);
  world.charts.set(playerId, chart);
  const startClock = gameClockAt(world.gameMs);
  const startMoon = world.testMoonPhase ?? moonPhase(world.gameMs).phase;
  revealCircle(chart, ship.x, ship.y, sightRangeKm(
    { daySightKm: shipSightRadiusKm(ship), lightsOn: false },
    settings.fog.nightSightEnabled ? (world.testDaylight ?? startClock.daylight) : 1,
    startMoon,
    false,
  ));
  seedExploredBlocks(world, playerId, chart);
  return ship;
}

/**
 * Build the world a started lobby asked for. Every captain gets the normal
 * flagship, their navy's start area and the normal starting setup; two
 * captains in one navy therefore begin as teammates. Unused navies are marked
 * eliminated at once and never count as started, so the victory check only
 * waits for the real navies.
 */
export function startLobbyGame(
  roomCode: string,
  players: readonly LobbyStartPlayer[],
  options: { npcs?: boolean } = {},
): World {
  const world = createWorld(roomCode, { npcs: options.npcs ?? true });
  if (players[0]) world.navy = players[0].navy;
  for (const player of players) {
    const ship = addPlayer(
      world,
      player.id,
      "flagship",
      world.startMoney,
      player.navy,
      player.navy,
      player.flagshipName,
    );
    const record = world.playerRecords.get(player.id);
    if (record) {
      record.name = player.name;
      record.flagshipName = player.flagshipName;
    }
  }
  const used = new Set(players.map((player) => player.navy));
  for (const navy of NAVY_IDS) {
    if (!used.has(navy)) world.eliminatedNavies.add(navy);
  }
  return world;
}

/** Test/dev only: sink the caller's flagship so the loss path runs normally. */
export function sinkPlayerFlagship(world: World, playerId: string): boolean {
  if (world.kind === "normal" || world.gameOver) return false;
  const record = world.playerRecords.get(playerId);
  const ship = record?.flagshipId
    ? shipsForOwner(world, playerId).find((candidate) => candidate.id === record.flagshipId)
    : null;
  if (!ship) return false;
  ship.damage.hull = 0;
  ship.speedKnots = 0;
  return true;
}

/** Test/dev only: give the caller a small spare fleet near their flagship. */
export function giveSpareShips(world: World, playerId: string, count = 3): number {
  if (world.kind === "normal" || world.gameOver) return 0;
  const leader = shipsForOwner(world, playerId)[0];
  const record = world.playerRecords.get(playerId);
  if (!leader || !record) return 0;
  const wanted = Math.max(0, Math.min(10, Math.floor(count)));
  let made = 0;
  for (let index = 0; index < wanted; index += 1) {
    const angle = (index / Math.max(1, wanted)) * Math.PI * 2;
    let x = leader.x + Math.sin(angle) * 1.2;
    let y = leader.y - Math.cos(angle) * 1.2;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const candidate = {
        x: leader.x + Math.sin(angle) * (1.2 + attempt * 0.2),
        y: leader.y - Math.cos(angle) * (1.2 + attempt * 0.2),
      };
      if (isInsideMapFrame(candidate.x, candidate.y) && !isLandAt(candidate.x, candidate.y)) {
        x = candidate.x;
        y = candidate.y;
        break;
      }
    }
    const classId: ShipClassId = "frigate";
    const shipId = `ship-${world.nextShipId++}`;
    const ship = createShip(
      shipId,
      classId,
      x,
      y,
      leader.headingRad,
      record.navy,
      `Spare ${world.nextShipId}`,
    );
    ship.crew = ship.fullCrew;
    ship.damage.crew = ship.crew;
    ship.stores = fullStores(shipTypeFor(record.navy, classId));
    ship.isFlagship = false;
    world.fleets.set(playerId, [...shipsForOwner(world, playerId), ship]);
    made += 1;
  }
  return made;
}

/** Test/dev only: a fresh world with the same players and names. */
export function resetTestRoom(world: World): World {
  if (world.kind === "normal") return world;
  const fresh = createWorld(world.roomCode, {
    navy: world.navy,
    startPort: world.startPort,
    shipClass: world.startShipClass,
    startMoney: world.startMoney,
    hungerMultiplier: world.hungerMultiplier,
    npcs: world.npcEnabled,
  });
  for (const record of world.playerRecords.values()) {
    const current = shipsForOwner(world, record.id)[0];
    addPlayer(
      fresh,
      record.id,
      current?.classId ?? world.startShipClass,
      world.startMoney,
      record.navy,
    );
    setPlayerName(fresh, record.id, record.name);
  }
  // The playtest record and notes survive a scenario reset; the new world
  // otherwise starts clean.
  fresh.recorder = world.recorder;
  fresh.sessionNotes = world.sessionNotes;
  fresh.lastPerfSampleRealMs = world.lastPerfSampleRealMs;
  return fresh;
}

/** 3J-b: count live hulls for the scoreboard. */
function liveShipCount(world: World, ownerId: string): number {
  return shipsForOwner(world, ownerId)
    .filter((ship) => !ship.abandoned && ship.damage.hull > 0)
    .length;
}

/** 3J-b: the scoreboard view for one player, or null outside a scenario. */
export function scenarioStatusFor(world: World, playerId: string): ScenarioStatus | null {
  const state = world.testScenario;
  if (!state || world.kind === "normal") return null;
  const myShips = liveShipCount(world, playerId);
  const theirShips = state.enemyOwners.reduce((sum, owner) => sum + liveShipCount(world, owner), 0);
  let outcome = state.outcome;
  if (outcome === "ongoing") {
    if (myShips === 0) outcome = "lost";
    else if (state.objectivePortId &&
      world.portBattles.get(state.objectivePortId)?.ownerId === playerId) outcome = "won";
    else if (state.enemyStart > 0 && theirShips === 0) outcome = "won";
  }
  return {
    id: state.id,
    name: state.name,
    seed: state.seed,
    elapsedRealMs: Math.max(0, Date.now() - state.startedRealMs),
    myShips,
    myLosses: Math.max(0, state.myStart - myShips),
    theirShips,
    theirLosses: Math.max(0, state.enemyStart - theirShips),
    outcome,
    ended: Boolean(state.resultId),
  };
}

/** 3J-b: start recording a run after its setup has been applied. */
export function beginScenarioTracking(
  world: World,
  playerId: string,
  meta: {
    id: string;
    name: string;
    seed: string;
    enemyOwners: string[];
    objectivePortId?: string;
  },
): ScenarioStatus {
  const status = {
    id: meta.id,
    name: meta.name,
    seed: meta.seed,
    startedRealMs: Date.now(),
    myStart: liveShipCount(world, playerId),
    enemyStart: meta.enemyOwners.reduce((sum, owner) => sum + liveShipCount(world, owner), 0),
    enemyOwners: meta.enemyOwners,
    objectivePortId: meta.objectivePortId,
    outcome: "ongoing" as ScenarioOutcome,
  };
  world.testScenario = status;
  recordWorldEvent(world, "scenario", `started ${meta.name} (seed ${meta.seed})`, {
    privateTo: playerId,
    data: { scenario: meta.id, seed: meta.seed },
  });
  return scenarioStatusFor(world, playerId)!;
}

/** 3J-b: record the final result once, then leave the run for rating. */
export function endTestScenario(world: World, playerId: string): ScenarioStatus | null {
  const state = world.testScenario;
  const status = scenarioStatusFor(world, playerId);
  if (!state || !status) return null;
  const outcome: ScenarioOutcome = status.outcome === "ongoing" ? "ended" : status.outcome;
  state.outcome = outcome;
  const resultId = `scenario-${Date.now()}-${world.nextCombatEventId++}`;
  state.resultId = resultId;
  const finalStatus = scenarioStatusFor(world, playerId)!;
  recordWorldEvent(world, "scenarioResult",
    `${state.name}: ${outcome}, ${(finalStatus.elapsedRealMs / 1000).toFixed(1)}s, ` +
    `my losses ${finalStatus.myLosses}, their losses ${finalStatus.theirLosses}`,
    {
      privateTo: playerId,
      data: {
        resultId,
        scenario: state.id,
        seed: state.seed,
        outcome,
        elapsedMs: finalStatus.elapsedRealMs,
        myLosses: finalStatus.myLosses,
        theirLosses: finalStatus.theirLosses,
        rating: "",
        note: "",
      },
    });
  return finalStatus;
}

/** 3J-b: attach Good/OK/Bad and the optional one-line note to the result. */
export function rateTestScenario(
  world: World,
  playerId: string,
  rating: unknown,
  note: unknown,
): boolean {
  const state = world.testScenario;
  if (!state?.resultId) return false;
  if (rating !== "good" && rating !== "ok" && rating !== "bad") return false;
  const text = typeof note === "string" ? note.replace(/\s+/g, " ").trim().slice(0, 160) : "";
  recordWorldEvent(world, "scenarioRating",
    `${state.name}: ${rating}${text ? ` - ${text}` : ""}`, {
      privateTo: playerId,
      data: { resultId: state.resultId, scenario: state.id, rating, note: text },
    });
  return true;
}

/** Remove a human player's fleet, chart and waiting messages. */
/** A new socket gets the player's whole discovered record, then changes. */
export function requestChartResume(world: World, playerId: string): boolean {
  const chart = world.charts.get(playerId);
  if (!chart) return false;
  markChartForResume(chart);
  return true;
}

export function removePlayer(world: World, playerId: string): boolean {
  const removedPrimary = world.players.delete(playerId);
  const removedFleet = world.fleets.delete(playerId);
  const removedShip = removedPrimary || removedFleet;
  world.owners.delete(playerId);
  world.botFleets.delete(playerId);
  world.charts.delete(playerId);
  world.notices.delete(playerId);
  world.routePlans.delete(playerId);
  world.fleetModels.delete(playerId);
  world.controlGroups.delete(playerId);
  world.testFleetsSpawned.delete(playerId);
  world.playerRecords.delete(playerId);
  for (const [fleetId, command] of [...world.fleetCommands]) {
    if (command.ownerId === playerId) world.fleetCommands.delete(fleetId);
  }
  for (const [shipId, command] of [...world.shipCommands]) {
    if (command.ownerId === playerId) world.shipCommands.delete(shipId);
  }
  return removedShip;
}

/** All ships belonging to one human or fake player. */
export function shipsForOwner(world: World, ownerId: string): Ship[] {
  const fleet = world.fleets.get(ownerId);
  if (fleet) return fleet;
  const human = world.players.get(ownerId);
  if (human) return [human];
  return world.botFleets.get(ownerId) ?? [];
}

/** The player's selected ship, or its first ship if the selection went stale. */
export function selectedShip(world: World, playerId: string): Ship | null {
  const fleet = shipsForOwner(world, playerId);
  if (fleet.length === 0) return null;
  const owner = world.owners.get(playerId);
  const selected = fleet.find((ship) => ship.id === owner?.selectedShipId);
  return selected ?? fleet[0] ?? null;
}

/** Select one of the player's ships. Ships still being delivered cannot win. */
export function selectShip(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || ship.deliveryPortId) return false;
  const owner = world.owners.get(playerId);
  if (!owner) return false;
  owner.selectedShipId = ship.id;
  return true;
}

function shipForOrder(world: World, playerId: string, shipId?: unknown): Ship | null {
  if (shipId === undefined || shipId === null) return selectedShip(world, playerId);
  if (typeof shipId !== "string") return null;
  return shipsForOwner(world, playerId).find((ship) => ship.id === shipId) ?? null;
}

function fleetMapFor(world: World, playerId: string): Map<string, Fleet> {
  let map = world.fleetModels.get(playerId);
  if (!map) {
    map = new Map();
    world.fleetModels.set(playerId, map);
  }
  return map;
}

function fleetFor(world: World, playerId: string, fleetId: unknown): Fleet | null {
  if (typeof fleetId !== "string") return null;
  return fleetMapFor(world, playerId).get(fleetId) ?? null;
}

/** Update every fleet's member ids and leader after a ship is lost. */
function syncPlayerFleets(world: World, playerId: string): void {
  const ships = new Map(shipsForOwner(world, playerId).map((ship) => [ship.id, ship]));
  const map = fleetMapFor(world, playerId);
  for (const [fleetId, fleet] of [...map]) {
    let next: Fleet | null = fleet;
    for (const memberId of [...fleet.members]) {
      if (ships.has(memberId)) continue;
      next = next ? removeFleetMember(next, memberId) : null;
    }
    if (!next) {
      map.delete(fleetId);
      world.fleetCommands.delete(fleetId);
      continue;
    }
    map.set(fleetId, next);
    for (const ship of ships.values()) {
      if (!next.members.includes(ship.id)) continue;
      ship.fleetId = fleetId;
      ship.detached = next.detached.includes(ship.id);
    }
  }
}

function detachForDirectOrder(world: World, playerId: string, ship: Ship): void {
  if (!ship.fleetId || ship.detached) return;
  const fleet = fleetFor(world, playerId, ship.fleetId);
  if (!fleet) {
    ship.fleetId = null;
    return;
  }
  const next = detachFleetMember(fleet, ship.id);
  fleetMapFor(world, playerId).set(next.id, next);
  ship.detached = true;
  // A direct order to the leader hands the formation to a new leader. The
  // old fleet order is cancelled so it cannot steer the new leader by mistake.
  if (fleet.leaderId === ship.id) world.fleetCommands.delete(fleet.id);
}

function clearShipOrder(ship: Ship): void {
  ship.order = null;
  ship.route = null;
  ship.speedKnots = 0;
  ship.stationSpeedLimit = undefined;
}

/** Create a player fleet from ships they own. Returns the new fleet, or null. */
export function createPlayerFleet(
  world: World,
  playerId: string,
  shipIds: unknown,
  rawName?: unknown,
): Fleet | null {
  if (!Array.isArray(shipIds)) return null;
  const own = shipsForOwner(world, playerId);
  const wanted: Ship[] = [];
  for (const rawId of shipIds) {
    if (typeof rawId !== "string") return null;
    const ship = own.find((candidate) => candidate.id === rawId);
    if (!ship || ship.deliveryPortId || wanted.includes(ship)) return null;
    wanted.push(ship);
  }
  if (wanted.length === 0) return null;
  if (wanted.length > settings.fleets.maxShipsPerFleet) {
    pushNotice(world, playerId, `A fleet may contain at most ${settings.fleets.maxShipsPerFleet} ships.`);
    return null;
  }
  for (const ship of wanted) {
    if (!fleetHasShip([...fleetMapFor(world, playerId).values()], ship.id)) continue;
    pushNotice(world, playerId, "That ship is already in a fleet.");
    return null;
  }
  const leader = wanted.find((ship) => ship.classId === "flagship") ?? wanted[0]!;
  const name = typeof rawName === "string" && rawName.trim()
    ? rawName.trim().slice(0, settings.ships.maxNameLength)
    : nextFleetName([...fleetMapFor(world, playerId).values()]);
  const fleet = createFleet({
    id: `fleet-${world.nextFleetId++}`,
    members: wanted.map((ship) => ship.id),
    leaderId: leader.id,
    name,
    stance: DEFAULT_FLEET_STANCE,
  });
  fleetMapFor(world, playerId).set(fleet.id, fleet);
  for (const ship of wanted) {
    ship.fleetId = fleet.id;
    ship.detached = false;
  }
  return fleet;
}

/** Rename, restyle or re-lead a fleet. */
export function updatePlayerFleet(
  world: World,
  playerId: string,
  fleetId: unknown,
  patch: {
    name?: unknown;
    formation?: unknown;
    stance?: unknown;
    leaderId?: unknown;
  },
): boolean {
  const fleet = fleetFor(world, playerId, fleetId);
  if (!fleet) return false;
  let next = fleet;
  if (typeof patch.name === "string" && patch.name.trim()) {
    next = { ...next, name: patch.name.trim().slice(0, settings.ships.maxNameLength) };
  }
  if (typeof patch.formation === "string" && FORMATION_IDS.includes(patch.formation as FormationId)) {
    next = { ...next, formation: patch.formation as FormationId, revision: next.revision + 1 };
  }
  if (typeof patch.stance === "string" && FLEET_STANCES.includes(patch.stance as FleetStance)) {
    next = { ...next, stance: patch.stance as FleetStance };
  }
  if (typeof patch.leaderId === "string") {
    next = changeFleetLeader(next, patch.leaderId);
  }
  fleetMapFor(world, playerId).set(next.id, next);
  if (typeof patch.stance === "string") {
    for (const ship of shipsForOwner(world, playerId)) {
      if (next.members.includes(ship.id)) ship.stance = next.stance;
    }
  }
  return true;
}

/** Disband a fleet, leaving every ship independent. */
export function disbandPlayerFleet(world: World, playerId: string, fleetId: unknown): boolean {
  const fleet = fleetFor(world, playerId, fleetId);
  if (!fleet) return false;
  world.fleetCommands.delete(fleet.id);
  for (const ship of shipsForOwner(world, playerId)) {
    if (ship.fleetId !== fleet.id) continue;
    ship.fleetId = null;
    ship.detached = false;
  }
  fleetMapFor(world, playerId).delete(fleet.id);
  return true;
}

/** Detach one member for an independent order. */
export function detachPlayerShip(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || !ship.fleetId) return false;
  const fleet = fleetFor(world, playerId, ship.fleetId);
  if (!fleet) return false;
  if (fleet.leaderId === ship.id) world.fleetCommands.delete(fleet.id);
  const next = detachFleetMember(fleet, ship.id);
  fleetMapFor(world, playerId).set(next.id, next);
  ship.detached = true;
  ship.stationSpeedLimit = undefined;
  return true;
}

/** Rejoin a detached member to its fleet's formation. */
export function rejoinPlayerShip(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || !ship.fleetId) return false;
  const fleet = fleetFor(world, playerId, ship.fleetId);
  if (!fleet || !fleet.detached.includes(ship.id)) return false;
  fleetMapFor(world, playerId).set(fleet.id, rejoinFleetMember(fleet, ship.id));
  ship.detached = false;
  return true;
}

/** Save a numbered selection after checking every id belongs to the player. */
export function savePlayerControlGroup(
  world: World,
  playerId: string,
  slot: unknown,
  ids: unknown,
): boolean {
  if (typeof slot !== "number" || !Array.isArray(ids)) return false;
  if (!Number.isInteger(slot) || slot < 1 || slot > settings.fleets.maxControlGroups) return false;
  const own = new Set(shipsForOwner(world, playerId).map((ship) => ship.id));
  const chosen = [...new Set(ids.filter((id): id is string => typeof id === "string" && own.has(id)))];
  const groups = { ...(world.controlGroups.get(playerId) ?? {}) };
  if (chosen.length > 0) groups[slot] = chosen;
  else delete groups[slot];
  world.controlGroups.set(playerId, groups);
  return true;
}

function nearestOwnPort(world: World, playerId: string, ship: Ship): PlacedPort | null {
  const found = world.charts.get(playerId)?.foundPorts;
  if (!found) return null;
  const knownLand = routeKnownLand(world, playerId);
  let best: PlacedPort | null = null;
  let bestLength = Number.POSITIVE_INFINITY;
  for (const portId of found) {
    const port = world.ports.get(portId);
    if (!port) continue;
    const plan = planRoute({
      start: { x: ship.x, y: ship.y },
      goal: port.anchorage,
      knownLand,
      isInside: isInsideMapFrame,
    });
    if (plan.status === "none" || plan.status === "land") continue;
    let length = 0;
    let previous = { x: ship.x, y: ship.y };
    for (const point of plan.waypoints) {
      length += distanceKm(previous, point);
      previous = point;
    }
    if (length < bestLength) {
      bestLength = length;
      best = port;
    }
  }
  return best;
}

function isValidFleetOrder(order: unknown): order is FleetOrder {
  if (!order || typeof order !== "object") return false;
  const value = order as Record<string, unknown>;
  if (typeof value.type !== "string") return false;
  if (value.type === "goTo") return typeof value.x === "number" && typeof value.y === "number";
  if (value.type === "sailToPort") return typeof value.portId === "string";
  if (value.type === "hold" || value.type === "returnToPort") return true;
  if (value.type === "heading") {
    return typeof value.headingDeg === "number" && typeof value.distanceKm === "number";
  }
  if (value.type === "follow" || value.type === "escort") {
    return typeof value.shipId === "string";
  }
  if (value.type === "patrol") {
    return Boolean(value.a && value.b);
  }
  if (value.type === "rendezvous") {
    return Boolean(value.point) && Array.isArray(value.memberIds);
  }
  if (value.type === "engage") {
    return typeof value.shipId === "string" &&
      (value.objective === "sink" || value.objective === "capture");
  }
  return false;
}

function shipEntry(world: World, shipId: string): { ownerId: string; ship: Ship } | null {
  const indexed = world.shipIndex?.get(shipId);
  if (indexed) return indexed;
  for (const entry of allShips(world)) {
    if (entry.ship.id === shipId) return entry;
  }
  return null;
}

function ownerCanSeeShip(world: World, ownerId: string, target: Ship): boolean {
  if (target.deliveryPortId) return false;
  const fireShipFactor = target.classId === "fireShip"
    ? shipResearchModifiers(target).fireShipSpot
    : 1;
  return shipsForOwner(world, ownerId).some((ship) => {
    if (ship.deliveryPortId) return false;
    return Math.hypot(ship.x - target.x, ship.y - target.y) <=
      shipSightRadiusKm(ship) * fireShipFactor;
  });
}

function validEngageTarget(
  world: World,
  ownerId: string,
  ship: Ship,
  targetId: string,
  objective: unknown,
): Ship | null {
  if (objective !== "sink" && objective !== "capture") return null;
  const target = shipEntry(world, targetId);
  if (!target || (!target.ship.isNpc && target.ship.navy === ship.navy) || target.ship.deliveryPortId) {
    return null;
  }
  if (!ownerCanSeeShip(world, ownerId, target.ship)) return null;
  return target.ship;
}

function startEngagement(
  world: World,
  ownerId: string,
  ship: Ship,
  targetId: string,
  objective: CombatObjective,
  stanceEngagement = false,
): boolean {
  if (ship.deliveryPortId || ship.surrendered || !canShipSail(ship)) return false;
  if (ship.runState) clearRun(ship);
  if (ship.dockedPortId && !undock(world, ownerId, ship.id)) return false;
  const target = validEngageTarget(world, ownerId, ship, targetId, objective);
  if (!target) return false;
  // An active grapple owns both ships until the fight ends. A stale boarding
  // approach, however, must not keep the "do not fire" flag after the player
  // switches to Sink or Capture.
  if (world.boardingFights.has(ship.id)) return false;
  if (ship.boardingShipId) clearBoarding(world, ship);
  if (target.boardingShipId === ship.id) clearBoarding(world, target);
  world.shipCommands.delete(ship.id);
  ship.route = null;
  ship.order = null;
  ship.stationSpeedLimit = undefined;
  ship.hoveTo = false;
  ship.arrived = false;
  ship.battleOrder = objective;
  ship.combatStep = "closing";
  world.engagements.set(ship.id, {
    ownerId,
    shipId: ship.id,
    targetShipId: target.id,
    objective,
    targetMissingSinceGameMs: 0,
    stanceEngagement,
  });
  return true;
}

function clearEngagement(world: World, shipId: string): void {
  const engagement = world.engagements.get(shipId);
  if (!engagement) return;
  world.engagements.delete(shipId);
  const ship = shipEntry(world, shipId)?.ship;
  if (ship) {
    ship.order = null;
    ship.route = null;
    ship.stationSpeedLimit = undefined;
    ship.hoveTo = false;
    ship.combatStep = undefined;
    if (ship.battleOrder === "capture" || ship.battleOrder === "sink") {
      ship.battleOrder = undefined;
    }
  }
  const fleet = ship?.fleetId ? fleetFor(world, engagement.ownerId, ship.fleetId) : null;
  if (fleet && fleet.members.every((id) => !world.engagements.has(id))) {
    world.fleetCommands.delete(fleet.id);
  }
}

function clearFleetEngagements(world: World, fleet: Fleet): void {
  for (const id of fleet.members) {
    const engagement = world.engagements.get(id);
    if (engagement) {
      world.engagements.delete(id);
      const ship = shipEntry(world, id)?.ship;
      if (ship) {
        clearRun(ship);
        if (ship.battleOrder === "capture" || ship.battleOrder === "sink") {
          ship.battleOrder = undefined;
        }
        ship.order = null;
        ship.route = null;
        ship.stationSpeedLimit = undefined;
      }
    }
  }
}

/** A tiny seeded offset for a splash event, never used for damage. */
function combatRealSeconds(world: World): number {
  return world.gameMs / (settings.time.sailingTimeScale * 1_000);
}

function pushCombatEvent(
  world: World,
  event: Omit<CombatEvent, "id">,
): void {
  world.combatEvents.push({ id: world.nextCombatEventId++, ...event });
  while (world.combatEvents.length > settings.combat.maxCombatEvents) {
    world.combatEvents.shift();
  }
  // 3J-a: record the visible battle events once. Shots are recorded with
  // counts and damage by their firing code, so the visual puffs are skipped.
  if (!["fire", "hit", "miss"].includes(event.kind)) {
    const found = event.shipId
      ? allShips(world).find(({ ship }) => ship.id === event.shipId)
      : undefined;
    recordWorldEvent(world, event.kind, `${event.kind}${found ? ` ${found.ship.classId}` : ""}`, {
      audience: playersSeeingPoint(world, event.x, event.y),
      data: found ? {
        shipClass: found.ship.classId,
        navy: found.ship.navy,
        owner: found.ownerId,
      } : undefined,
    });
  }
}

export interface RecordEventOptions {
  privateTo?: string;
  audience?: string[];
  data?: RecordedData;
}

/** 3J-a: append one structured event. Normal rooms record nothing. */
export function recordWorldEvent(
  world: World,
  kind: string,
  text: string,
  options: RecordEventOptions = {},
): RecordedEvent | null {
  if (world.kind === "normal") return null;
  return appendRecorded(world.recorder, {
    realMs: Date.now(),
    gameMs: world.gameMs,
    kind,
    text: text.length > 180 ? `${text.slice(0, 177)}...` : text,
    privateTo: options.privateTo,
    audience: options.audience,
    data: options.data,
  });
}

/** 3J-a: count each manoeuvre phase once, without a per-tick event cost. */
function recordManoeuvreChanges(world: World): void {
  if (world.kind === "normal") return;
  for (const { ownerId, ship } of allShips(world)) {
    const signature = ship.manoeuvre
      ? `${ship.manoeuvre.kind}:${ship.manoeuvre.phase}:${ship.manoeuvre.missed ? "missed" : ""}`
      : "";
    if (signature === (world.lastManoeuvre.get(ship.id) ?? "")) continue;
    if (signature) world.lastManoeuvre.set(ship.id, signature);
    else {
      world.lastManoeuvre.delete(ship.id);
      continue;
    }
    recordWorldEvent(world, "sailing",
      `${ship.classId}: ${ship.manoeuvre!.kind} ${ship.manoeuvre!.phase}`, {
        audience: playersSeeingPoint(world, ship.x, ship.y, [ownerId]),
        data: {
          action: `manoeuvre:${ship.manoeuvre!.kind}`,
          kind: ship.manoeuvre!.kind,
          phase: ship.manoeuvre!.phase,
          missed: ship.manoeuvre!.missed,
        },
      });
  }
}

/** Players with a ship whose own sight reaches this point. */
export function playersSeeingPoint(
  world: World,
  x: number,
  y: number,
  include: string[] = [],
): string[] {
  const found = new Set(include);
  for (const [playerId, fleet] of world.fleets) {
    for (const ship of fleet) {
      if (ship.deliveryPortId) continue;
      const sight = shipSightRadiusKm(ship);
      if (Math.hypot(ship.x - x, ship.y - y) <= sight) {
        found.add(playerId);
        break;
      }
    }
  }
  return [...found];
}

/** 3J-a: save a one-line note with the requested playtest snapshot. */
export function recordSessionNote(
  world: World,
  playerId: string,
  rawText: unknown,
  meta: { zoomKm?: unknown; layout?: unknown } = {},
): SessionNote | null {
  if (world.kind === "normal" || typeof rawText !== "string") return null;
  const text = rawText.replace(/\s+/g, " ").trim().slice(0, 240);
  if (!text) return null;
  const own = shipsForOwner(world, playerId);
  const selectedId = world.owners.get(playerId)?.selectedShipId;
  const selected = own.find((ship) => ship.id === selectedId) ?? own[0] ?? null;
  const parts: string[] = [];
  if (selected) {
    const state = manoeuvreStateLabel(selected) ?? "sailing";
    const readout = `${state} ${selected.order?.type ?? "no order"} ${selected.battleOrder ?? ""}`.trim();
    const reloadLeft = Math.max(0,
      (selected.reloadReadyRealSeconds ?? 0) - combatRealSeconds(world));
    const firing = selected.stores.ammunition <= 0
      ? "no ammunition"
      : reloadLeft > 0
        ? `reloading ${reloadLeft.toFixed(1)}s`
        : "ready to fire";
    const manoeuvre = selected.manoeuvre
      ? `${selected.manoeuvre.kind}/${selected.manoeuvre.phase}${selected.manoeuvre.missed ? " missed" : ""}`
      : "none";
    parts.push(`ship ${selected.classId} ${selected.name}: ${readout}`);
    parts.push(`step ${selected.order?.type ?? "idle"}, firing ${firing}, manoeuvre ${manoeuvre}`);
    parts.push(`speed ${selected.speedKnots.toFixed(1)}kn crew ${selected.crew}/${selected.fullCrew}`);
  } else {
    parts.push("ship none");
  }
  const nearby = allShips(world)
    .filter(({ ship }) => ship.id !== selected?.id && !ship.deliveryPortId)
    .map(({ ship }) => ({
      ship,
      distanceKm: selected ? Math.hypot(ship.x - selected.x, ship.y - selected.y) : 0,
      bearingDeg: selected
        ? ((Math.atan2(ship.x - selected.x, ship.y - selected.y) * 180) / Math.PI + 360) % 360
        : 0,
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 10);
  parts.push(`near: ${nearby.map(({ ship, distanceKm, bearingDeg }) =>
    `${ship.classId}/${ship.navy} ${distanceKm.toFixed(1)}km ${Math.round(bearingDeg)}deg ${ship.order?.type ?? "idle"}`,
  ).join(" | ")}`);
  parts.push(`last: ${world.recorder.slice(-30).map((event) => event.kind).join(",")}`);
  const zoom = typeof meta.zoomKm === "number" && Number.isFinite(meta.zoomKm)
    ? Math.round(meta.zoomKm)
    : 0;
  const layout = typeof meta.layout === "string" ? meta.layout.slice(0, 20) : "unknown";
  parts.push(`zoom ${zoom}km layout ${layout}`);
  const lastPerf = [...world.recorder].reverse().find((event) => event.kind === "perf");
  if (lastPerf) parts.push(`perf ${lastPerf.text}`);
  const note: SessionNote = {
    text,
    realMs: Date.now(),
    gameMs: world.gameMs,
    snapshot: parts.join(" · "),
    ownerId: playerId,
  };
  world.sessionNotes.push(note);
  while (world.sessionNotes.length > 200) world.sessionNotes.shift();
  recordWorldEvent(world, "note", text, { privateTo: playerId });
  return note;
}

/** 3J-a: the on-demand report for one player, already audience-filtered. */
export function sessionReportFor(
  world: World,
  playerId: string,
  meta: {
    buildId?: unknown;
    layout?: unknown;
    width?: unknown;
    height?: unknown;
    seed?: unknown;
    scenario?: unknown;
  } = {},
): string {
  const buildId = typeof meta.buildId === "string" ? meta.buildId : "unknown";
  const layout = typeof meta.layout === "string" ? meta.layout : "unknown";
  const width = typeof meta.width === "number" ? meta.width : 0;
  const height = typeof meta.height === "number" ? meta.height : 0;
  const seed = typeof meta.seed === "number" || typeof meta.seed === "string" ? meta.seed : null;
  const events = recordedForPlayer(world.recorder, playerId);
  const allPlayers = [...world.playerRecords.values()].map((record) => ({
    id: record.id,
    name: record.name,
    navy: record.navy,
  }));
  const me = allPlayers.find((record) => record.id === playerId);
  const players = me ? [me, ...allPlayers.filter((record) => record.id !== playerId)] : allPlayers;
  const notes = world.sessionNotes.filter((note) => !note.ownerId || note.ownerId === playerId);
  return buildSessionReport({
    buildId,
    roomCode: world.roomCode,
    roomKind: world.kind,
    dateIso: new Date().toISOString(),
    players,
    layout,
    width,
    height,
    events,
    notes,
    scenario: typeof meta.scenario === "string"
      ? meta.scenario
      : world.testScenario?.name ?? null,
    seed: seed ?? world.testScenario?.seed ?? null,
  });
}

/** Short private battle-log lines, never another player's ship detail. */
function pushBattleLog(world: World, ownerId: string, text: string): void {
  if (!world.players.has(ownerId)) return;
  const line = text.length > 120 ? `${text.slice(0, 117)}...` : text;
  const current = world.battleLogs.get(ownerId) ?? [];
  current.push(line);
  while (current.length > settings.combat.maxBattleLogLines) current.shift();
  world.battleLogs.set(ownerId, current);
}

/** At most one notice of each kind per ship per game minute. */
function pushNoticeOnce(world: World, ownerId: string, shipId: string, kind: string, text: string): void {
  if (!world.players.has(ownerId)) return;
  const key = `${ownerId}:${shipId}:${kind}`;
  const nowSeconds = world.gameMs / (settings.time.sailingTimeScale * 1_000);
  const last = world.noticeCooldowns.get(key);
  if (last !== undefined && nowSeconds - last < settings.combat.noticeCooldownSeconds) {
    return;
  }
  world.noticeCooldowns.set(key, nowSeconds);
  pushNotice(world, ownerId, text);
}

function isFriendlyShip(
  world: World,
  shooterOwnerId: string,
  shooterNavy: string,
  otherOwnerId: string,
  other: Ship,
): boolean {
  if (other.surrendered || other.abandoned) return false;
  if (other.isNpc) return false;
  if (otherOwnerId === shooterOwnerId) return true;
  return other.navy === shooterNavy || settings.combat.allies.includes(otherOwnerId);
}

function damageLogText(damageByArea: Partial<Record<string, number>>): string {
  const parts: string[] = [];
  for (const area of ["hull", "sails", "masts", "rudder", "guns", "crew"]) {
    const value = damageByArea[area];
    if (value === undefined || value < 0.05) continue;
    parts.push(`${area} -${value.toFixed(value < 1 ? 1 : 0)}%`);
  }
  return parts.join(", ");
}

/** The nearest beam heading that puts the target on a broadside. */
function beamHeadingFor(ship: Ship, target: Ship): number {
  const bearing = bearingRad(ship, target);
  const left = bearing - Math.PI / 2;
  const right = bearing + Math.PI / 2;
  return Math.abs(shortestTurnDegrees(ship.headingRad, left)) <=
    Math.abs(shortestTurnDegrees(ship.headingRad, right)) ? left : right;
}

/** A point about 250 m abeam of the target, on the closer side. */
function alongsidePoint(ship: Ship, target: Ship): { x: number; y: number } {
  const rightX = Math.cos(target.headingRad);
  const rightY = Math.sin(target.headingRad);
  const side = (ship.x - target.x) * rightX + (ship.y - target.y) * rightY >= 0 ? 1 : -1;
  const rangeKm = settings.combat.alongsideAbeamM / 1000;
  return {
    x: target.x + rightX * side * rangeKm,
    y: target.y + rightY * side * rangeKm,
  };
}

function enterHoveTo(ship: Ship): void {
  ship.hoveTo = true;
  ship.order = null;
  ship.route = null;
  ship.stationSpeedLimit = undefined;
}

function leaveHoveTo(ship: Ship): void {
  ship.hoveTo = false;
}

/** Keep an engaged ship in its station, or hove to with a broadside bearing. */
function updateEngagements(world: World): void {
  const sightSq = settings.fog.sightRangeKm ** 2;
  for (const [shipId, engagement] of [...world.engagements]) {
    const own = shipEntry(world, shipId);
    const target = shipEntry(world, engagement.targetShipId);
    if (!own || own.ship.deliveryPortId || own.ship.dockedPortId || own.ship.surrendered || own.ship.runState) {
      clearEngagement(world, shipId);
      continue;
    }
    const ship = own.ship;
    let missing = false;
    if (!target || target.ship.deliveryPortId || target.ship.dockedPortId) {
      missing = true;
    } else if (Math.hypot(target.ship.x - ship.x, target.ship.y - ship.y) ** 2 > sightSq) {
      missing = true;
    }
    if (missing && engagement.stanceEngagement) {
      clearEngagement(world, shipId);
      continue;
    }
    if (missing) {
      // Combat timers use real seconds, not the 144x world clock.
      const nowCombatMs = combatRealSeconds(world) * 1000;
      if (engagement.targetMissingSinceGameMs === 0) {
        engagement.targetMissingSinceGameMs = nowCombatMs;
      } else if (
        nowCombatMs - engagement.targetMissingSinceGameMs >=
        settings.combat.targetLostCombatSeconds * 1000
      ) {
        pushNotice(world, engagement.ownerId, "Target lost from sight.");
        clearEngagement(world, shipId);
        continue;
      }
    } else {
      engagement.targetMissingSinceGameMs = 0;
    }
    if (!target) {
      clearEngagement(world, shipId);
      continue;
    }

    const targetShip = target.ship;
    const distance = Math.hypot(targetShip.x - ship.x, targetShip.y - ship.y);
    const fleet = ship.fleetId ? fleetFor(world, engagement.ownerId, ship.fleetId) : null;
    const style = fleet?.fightingStyle ?? ship.fightingStyle ?? "standAndFire";

    // A fleet with Engage stays in line ahead. The leader makes the pass at
    // engage range and every follower keeps its station behind the leader.
    if (fleet && fleet.members.length > 1 && ship.id !== fleet.leaderId) {
      const leader = shipEntry(world, fleet.leaderId)?.ship;
      if (leader) {
        ship.combatStep = "line ahead";
        const forwardX = Math.sin(leader.headingRad);
        const forwardY = -Math.cos(leader.headingRad);
        const gapKm = settings.fleets.defaultGapM / 1000;
        // Formation order is leader first, then the remaining members in list
        // order. This also works when the flagship was not first in the list.
        const leaderIndex = fleet.members.indexOf(fleet.leaderId);
        const memberIndex = fleet.members.indexOf(ship.id);
        const rank = Math.max(1, memberIndex < leaderIndex ? memberIndex + 1 : memberIndex - leaderIndex);
        leaveHoveTo(ship);
        ship.stationSpeedLimit = leader.speedKnots;
        ship.formationStation = true;
        ship.route = null;
        ship.order = {
          type: "sailTo",
          x: leader.x - forwardX * gapKm * rank,
          y: leader.y - forwardY * gapKm * rank,
        };
        continue;
      }
    }

    if (fleet && fleet.members.length > 1 && style === "standAndFire") {
      // The fleet leader makes a slow parallel pass, not a single-ship hove-to.
      leaveHoveTo(ship);
      ship.combatStep = "parallel pass";
      const point = alongsidePoint(ship, targetShip);
      ship.stationSpeedLimit = targetShip.speedKnots < 0.2
        ? settings.combat.fleetEngageSpeedKnots
        : targetShip.speedKnots;
      ship.route = null;
      ship.order = { type: "sailTo", x: point.x, y: point.y };
      continue;
    }

    if (style === "alongside" && targetShip.speedKnots >= 0.2) {
      leaveHoveTo(ship);
      ship.combatStep = "alongside";
      const point = alongsidePoint(ship, targetShip);
      const wanted = targetShip.speedKnots;
      const low = wanted * (1 - settings.combat.alongsideSpeedToleranceShare);
      const high = wanted * (1 + settings.combat.alongsideSpeedToleranceShare);
      ship.stationSpeedLimit = Math.max(low, Math.min(high, ship.speedKnots || wanted));
      ship.route = null;
      ship.order = { type: "sailTo", x: point.x, y: point.y };
      continue;
    }

    // Single Stand and fire, or Alongside with a stopped target: close to the
    // engage range, then heave to and pivot a broadside onto the target.
    const closeRangeM = ship.hoveTo
      ? settings.combat.engageHysteresisM
      : settings.combat.engageRangeM;
    if (distance > closeRangeM / 1000) {
      leaveHoveTo(ship);
      ship.combatStep = `re-closing (target at ${Math.round(distance * 1000)} m)`;
      const rangeKm = settings.combat.engageRangeM / 1000;
      const bearing = bearingRad(ship, targetShip);
      ship.stationSpeedLimit = undefined;
      ship.route = null;
      ship.order = {
        type: "sailTo",
        x: targetShip.x - Math.sin(bearing) * rangeKm,
        y: targetShip.y + Math.cos(bearing) * rangeKm,
      };
    } else {
      enterHoveTo(ship);
      ship.combatStep = "hove to, pivoting";
    }
  }
}

function commandForShip(world: World, ship: Ship): FleetCommand | ShipCommand | null {
  if (ship.fleetId) return world.fleetCommands.get(ship.fleetId) ?? null;
  return world.shipCommands.get(ship.id) ?? null;
}

function issueShipDestination(
  world: World,
  playerId: string,
  ship: Ship,
  x: number,
  y: number,
  fleet: boolean,
): boolean {
  return applyOrder(world, playerId, x, y, ship.id, fleet);
}

function startFleetOrder(world: World, command: FleetCommand): boolean {
  const fleet = fleetFor(world, command.ownerId, command.fleetId);
  if (!fleet) return false;
  const leader = shipsForOwner(world, command.ownerId).find((ship) => ship.id === fleet.leaderId);
  if (!leader) return false;
  command.progress = initialOrderProgress(command.order);
  command.targetX = null;
  command.targetY = null;
  command.targetShipId = null;
  command.targetMissingSinceGameMs = 0;
  command.arrivedIds.clear();
  command.memberIds = [...fleet.members];
  const order = command.order;

  if (order.type === "engage") {
    const target = shipEntry(world, order.shipId);
    if (!target || target.ship.navy === leader.navy || !ownerCanSeeShip(world, command.ownerId, target.ship)) {
      return false;
    }
    command.targetShipId = target.ship.id;
    command.targetX = target.ship.x;
    command.targetY = target.ship.y;
    for (const id of fleet.members) {
      const ship = shipsForOwner(world, command.ownerId).find((candidate) => candidate.id === id);
      if (!ship) continue;
      if (ship.dockedPortId) undock(world, command.ownerId, ship.id);
      startEngagement(world, command.ownerId, ship, order.shipId, order.objective);
    }
    return true;
  }

  if (order.type === "hold") {
    for (const ship of shipsForOwner(world, command.ownerId)) {
      if (fleet.members.includes(ship.id)) holdPosition(ship);
    }
    return true;
  }

  if (order.type === "rendezvous") {
    const point = order.point;
    command.targetX = point.x;
    command.targetY = point.y;
    for (const id of order.memberIds) {
      const ship = shipsForOwner(world, command.ownerId).find((candidate) => candidate.id === id);
      if (!ship || !fleet.members.includes(id)) continue;
      if (!issueShipDestination(world, command.ownerId, ship, point.x, point.y, true)) return false;
    }
    return true;
  }

  if (order.type === "goTo" && fleet.formation === "freeChase") {
    for (let index = 0; index < fleet.members.length; index += 1) {
      const id = fleet.members[index]!;
      const ship = shipsForOwner(world, command.ownerId).find((candidate) => candidate.id === id);
      if (!ship || ship.detached) continue;
      const point = groupSpreadPoint({ x: order.x, y: order.y }, index, fleet.members.length);
      if (!issueShipDestination(world, command.ownerId, ship, point.x, point.y, true)) return false;
    }
    command.targetX = order.x;
    command.targetY = order.y;
    return true;
  }

  if (order.type === "goTo" || order.type === "patrol" || order.type === "returnToPort") {
    let destination: { x: number; y: number } | null = null;
    let portId: string | null = null;
    if (order.type === "goTo") destination = { x: order.x, y: order.y };
    if (order.type === "patrol") destination = patrolTarget(order, 0);
    if (order.type === "returnToPort") {
      const port = nearestOwnPort(world, command.ownerId, leader);
      if (!port) return false;
      destination = port.anchorage;
      portId = port.id;
    }
    if (!destination) return false;
    command.targetX = destination.x;
    command.targetY = destination.y;
    if (portId) {
      if (!applyPortOrder(world, command.ownerId, portId, leader.id, true)) return false;
    } else if (!issueShipDestination(world, command.ownerId, leader, destination.x, destination.y, true)) {
      return false;
    }
    return true;
  }

  if (order.type === "sailToPort") {
    command.targetX = null;
    command.targetY = null;
    return applyPortOrder(world, command.ownerId, order.portId, leader.id, true);
  }

  if (order.type === "heading") {
    command.startedX = leader.x;
    command.startedY = leader.y;
    // Sail past the literal finish so the arrival radius cannot swallow a short
    // heading order. Progress and completion still stop at exactly the order's
    // distance; the line drawn to the client uses that literal finish.
    const runTo = headingTarget(
      { x: leader.x, y: leader.y },
      order.headingDeg,
      order.distanceKm + settings.sailing.arrivalRadiusKm,
    );
    command.targetX = runTo.x;
    command.targetY = runTo.y;
    leader.route = null;
    return sailTo(leader, command.targetX, command.targetY);
  }

  if (order.type === "follow" || order.type === "escort") {
    const target = shipsForOwner(world, command.ownerId).find((ship) => ship.id === order.shipId);
    if (!target && !world.botFleets.has(command.ownerId)) return false;
    command.targetShipId = order.shipId;
    const station = target
      ? followStation(target, target.headingRad, order.type)
      : { x: leader.x, y: leader.y };
    leader.route = null;
    return sailTo(leader, station.x, station.y);
  }

  return false;
}

function startNextFleetOrder(world: World, command: FleetCommand): void {
  const next = command.queue.shift();
  if (!next) {
    world.fleetCommands.delete(command.fleetId);
    return;
  }
  command.order = next;
  if (!startFleetOrder(world, command)) {
    world.fleetCommands.delete(command.fleetId);
    pushNotice(world, command.ownerId, "Order failed.");
  }
}

function finishFleetOrder(world: World, command: FleetCommand, message: string | null = null): void {
  if (message) pushNotice(world, command.ownerId, message);
  const fleet = fleetFor(world, command.ownerId, command.fleetId);
  if (fleet) {
    clearFleetEngagements(world, fleet);
    for (const ship of shipsForOwner(world, command.ownerId)) {
      if (!fleet.members.includes(ship.id)) continue;
      ship.stationSpeedLimit = undefined;
      ship.formationStation = false;
    }
  }
  startNextFleetOrder(world, command);
}

/** Turn the repair toggle on or off for one of the player's ships. */
export function setPlayerRepair(
  world: World,
  playerId: string,
  shipId: unknown,
  enabled: unknown,
): boolean {
  if (typeof shipId !== "string" || typeof enabled !== "boolean") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || ship.deliveryPortId) return false;
  ship.repairEnabled = enabled;
  return true;
}

/** A water point at a distance from an anchor, with the route clearance. */
function enemySpawnPoint(
  anchor: { x: number; y: number },
  distanceKm: number,
  bearingRad: number,
): { x: number; y: number; bearingRad: number } {
  let fallback: { x: number; y: number; bearingRad: number } | null = null;
  for (let attempt = 0; attempt < 96; attempt += 1) {
    // East is the first choice, then walk round the circle. This keeps the
    // common case exactly "about 3 km east" without putting a ship on a coast.
    const angle = attempt === 0 ? Math.PI / 2 : bearingRad + attempt * (Math.PI / 48);
    const candidate = {
      x: anchor.x + Math.sin(angle) * distanceKm,
      y: anchor.y - Math.cos(angle) * distanceKm,
    };
    if (!isInsideMapFrame(candidate.x, candidate.y) || isLandAt(candidate.x, candidate.y)) continue;
    const point = { ...candidate, bearingRad: angle };
    fallback ??= point;
    if (hasOffshoreClearance(candidate.x, candidate.y, settings.route.clearanceKm)) return point;
  }
  return fallback ?? { x: anchor.x + distanceKm, y: anchor.y, bearingRad: Math.PI / 2 };
}

function compassWord(bearingRad: number): string {
  const names = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  const index = Math.round(((bearingRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI / 4)) % 8;
  return names[index]!;
}

function enemyNumberWord(count: number): string {
  return count === 1 ? "one enemy" : `${count} enemy`;
}

/** Stop a run without issuing any replacement order. */
function clearRun(ship: Ship): void {
  if (!ship.runState) return;
  ship.runState = undefined;
  if (ship.battleOrder === "run") ship.battleOrder = undefined;
  ship.order = null;
  ship.route = null;
  ship.stationSpeedLimit = undefined;
}

function setRunSteering(world: World, ship: Ship): void {
  const run = ship.runState;
  if (!run) return;
  const enemyShips: Ship[] = [];
  for (const id of run.enemies) {
    const entry = shipEntry(world, id);
    if (entry && entry.ship.damage.hull > 0) enemyShips.push(entry.ship);
  }
  // Include every visible enemy in the steering, not just the original
  // attackers, so a second enemy closing in also turns the ship away.
  for (const { ship: other } of allShips(world)) {
    if (other.id === ship.id || other.navy === ship.navy || other.deliveryPortId) continue;
    if (Math.hypot(other.x - ship.x, other.y - ship.y) > settings.fog.sightRangeKm) continue;
    if (!enemyShips.some((candidate) => candidate.id === other.id)) enemyShips.push(other);
  }
  const preferred = runHeadingAway(ship, enemyShips) ?? ship.headingRad;
  // If the direct escape runs into land, turn along the coast until open water
  // is ahead. The normal coast handling still stops the hull at the shore.
  let heading = preferred;
  for (const offset of [0, 15, -15, 30, -30, 45, -45, 60, -60, 90, -90, 120, -120, 150, -150, 180]) {
    const candidate = preferred + offset * DEG;
    if (openWaterDistance(ship, candidate) >= Math.min(settings.combat.runOpenWaterKm, settings.coast.offshoreProbeKm)) {
      heading = candidate;
      break;
    }
  }
  run.headingRad = heading;
  run.lastSteerRealSeconds = combatRealSeconds(world);
  ship.combatStep = "running";
  const target = {
    x: ship.x + Math.sin(heading) * 12,
    y: ship.y - Math.cos(heading) * 12,
  };
  if (isInsideMapFrame(target.x, target.y) && !isLandAt(target.x, target.y)) {
    ship.order = { type: "sailTo", x: target.x, y: target.y };
    ship.route = null;
    ship.stationSpeedLimit = undefined;
  } else {
    ship.order = null;
    ship.route = null;
    ship.speedKnots = 0;
  }
}

/** Start a run from every enemy that is currently fighting or close. */
export function startShipRun(world: World, ownerId: string, ship: Ship): boolean {
  if (ship.surrendered || ship.deliveryPortId || ship.dockedPortId) return false;
  if (crewTooLow(ship.damage, damageCapacities(shipSpecFor(ship)))) return false;
  if (ship.runState) return true;
  const enemies = new Set<string>();
  const engagement = world.engagements.get(ship.id);
  if (engagement && shipEntry(world, engagement.targetShipId)) {
    enemies.add(engagement.targetShipId);
  }
  if (ship.lastAttackerShipId && shipEntry(world, ship.lastAttackerShipId)) {
    enemies.add(ship.lastAttackerShipId);
  }
  for (const { ship: other } of allShips(world)) {
    if (other.id === ship.id || other.navy === ship.navy || other.deliveryPortId) continue;
    if (Math.hypot(other.x - ship.x, other.y - ship.y) <= settings.fog.sightRangeKm) {
      enemies.add(other.id);
    }
  }
  if (enemies.size === 0) {
    if (world.players.has(ownerId)) pushNotice(world, ownerId, "No enemy in sight.");
    return false;
  }
  clearEngagement(world, ship.id);
  const run: RunState = {
    startedAtGameMs: world.gameMs,
    headingRad: ship.headingRad,
    lastSteerRealSeconds: -Infinity,
    enemies: [...enemies],
    outOfSightSinceRealMs: null,
  };
  ship.runState = run;
  ship.battleOrder = "run";
  ship.stationSpeedLimit = undefined;
  ship.route = null;
  setRunSteering(world, ship);
  pushBattleLog(world, ownerId, `Your ${ship.name} is running.`);
  if (ship.isNpc) {
    recordWorldEvent(world, "npc", `${ship.npcKind ?? "npc"} fled`, {
      audience: playersSeeingPoint(world, ship.x, ship.y, [ownerId]),
      data: { action: "flee", kind: ship.npcKind ?? "merchant" },
    });
  } else {
    recordWorldEvent(world, "run", `${ship.classId} attempted to run`, {
      privateTo: ownerId,
      data: { shipClass: ship.classId, enemies: enemies.size },
    });
  }
  return true;
}

/** Start the white flag on one ship. The fleet membership stays. */
export function startShipSurrender(world: World, ownerId: string, ship: Ship): boolean {
  if (world.gameOver || ship.deliveryPortId) return false;
  if (!world.players.has(ownerId) && !world.botFleets.has(ownerId)) return false;
  if (ship.surrendered) return true;
  clearEngagement(world, ship.id);
  clearRun(ship);
  holdPosition(ship);
  ship.surrendered = true;
  ship.battleOrder = "surrender";
  ship.stationSpeedLimit = undefined;
  if (world.players.has(ownerId)) {
    pushBattleLog(world, ownerId, `Your ${ship.name} surrendered.`);
    pushNotice(world, ownerId, `${ship.name} has surrendered.`);
  }
  if (ship.isNpc) {
    recordWorldEvent(world, "npc", `${ship.npcKind ?? "npc"} surrendered`, {
      audience: playersSeeingPoint(world, ship.x, ship.y, [ownerId]),
      data: { action: "surrender", kind: ship.npcKind ?? "merchant" },
    });
  } else {
    recordWorldEvent(world, "surrender", `${ship.classId} struck colours`, {
      audience: playersSeeingPoint(world, ship.x, ship.y, [ownerId]),
      data: { shipClass: ship.classId, owner: ownerId, navy: ship.navy },
    });
  }
  for (const [playerId] of world.players) {
    if (playerId === ownerId) continue;
    if (!ownerCanSeeShip(world, playerId, ship)) continue;
    pushNoticeOnce(world, playerId, ship.id, "surrender", `${ship.name} has surrendered.`);
  }
  return true;
}

/** Lower the flag before anyone accepts. The ship stays where it is. */
export function cancelShipSurrender(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || !ship.surrendered) return false;
  ship.surrendered = false;
  ship.battleOrder = undefined;
  holdPosition(ship);
  pushNotice(world, playerId, `${ship.name} lowered the white flag.`);
  return true;
}

function nearestOwnDistanceKm(world: World, playerId: string, target: Ship): number | null {
  let nearest: number | null = null;
  for (const ship of shipsForOwner(world, playerId)) {
    if (ship.deliveryPortId || ship.id === target.id) continue;
    const distance = Math.hypot(ship.x - target.x, ship.y - target.y);
    nearest = nearest === null ? distance : Math.min(nearest, distance);
  }
  return nearest;
}

/** Move a surrendered ship to the accepting player. */
export function acceptShipSurrender(world: World, playerId: string, shipId: unknown): boolean {
  if (world.gameOver || typeof shipId !== "string") return false;
  const entry = shipEntry(world, shipId);
  if (!entry || !entry.ship.surrendered) return false;
  const target = entry.ship;
  const oldOwner = entry.ownerId;
  if (oldOwner === playerId || target.navy === (shipsForOwner(world, playerId)[0]?.navy ?? "")) {
    return false;
  }
  if (!ownerCanSeeShip(world, playerId, target)) return false;
  const accepting = shipsForOwner(world, playerId);
  if (accepting.length === 0) return false;
  const problem = surrenderAcceptProblem({
    fleetCount: accepting.length,
    nearestShipKm: nearestOwnDistanceKm(world, playerId, target),
  });
  if (problem) {
    pushNotice(world, playerId, problem);
    return false;
  }
  const acceptingNavy = accepting[0]!.navy;

  // Remove from the old owner's fleet and fleet model.
  if (world.fleets.has(oldOwner)) {
    const kept = (world.fleets.get(oldOwner) ?? []).filter((ship) => ship.id !== target.id);
    if (kept.length > 0) world.fleets.set(oldOwner, kept);
    else world.fleets.delete(oldOwner);
    const alias = world.players.get(oldOwner);
    if (alias?.id === target.id) {
      if (kept[0]) world.players.set(oldOwner, kept[0]);
      else world.players.delete(oldOwner);
    }
    syncPlayerFleets(world, oldOwner);
  }
  if (world.botFleets.has(oldOwner)) {
    const kept = (world.botFleets.get(oldOwner) ?? []).filter((ship) => ship.id !== target.id);
    if (kept.length > 0) world.botFleets.set(oldOwner, kept);
    else world.botFleets.delete(oldOwner);
  }

  // End every attacker's order against the prize.
  for (const [shipId, engagement] of [...world.engagements]) {
    if (shipId === target.id || engagement.targetShipId === target.id) clearEngagement(world, shipId);
  }
  world.shipCommands.delete(target.id);
  const oldGroups = world.controlGroups.get(oldOwner);
  if (oldGroups) {
    for (const ids of Object.values(oldGroups)) {
      const index = ids.indexOf(target.id);
      if (index >= 0) ids.splice(index, 1);
    }
  }

  target.navy = acceptingNavy;
  target.fleetId = null;
  target.detached = false;
  target.surrendered = false;
  target.battleOrder = undefined;
  target.runState = undefined;
  target.lastAttackerShipId = undefined;
  target.lastAttackedRealMs = undefined;
  holdPosition(target);
  world.fleets.set(playerId, [...accepting, target]);
  // 3D: the prize's surviving crew are captured and choose Join/Kill/prisoners.
  target.capturedCrew = target.crew;
  target.crew = 0;
  target.damage.crew = 0;
  target.hadMinimumCrew = false;
  target.capturedChoiceDeadlineRealMs =
    combatRealSeconds(world) * 1000 + settings.combat.capturedChoiceSeconds * 1000;
  if (world.gameOver && target.capturedCrew) {
    target.crew = target.capturedCrew;
    target.capturedCrew = 0;
    target.capturedChoiceDeadlineRealMs = null;
    target.hadMinimumCrew = true;
    syncDamageCrew(target);
  }
  const wasFlagship = target.isFlagship === true;
  const acceptingRecord = world.playerRecords.get(playerId);
  if (acceptingRecord) acceptingRecord.stats.shipsCaptured += 1;
  if (wasFlagship && world.playerRecords.has(oldOwner)) {
    handleFlagshipLoss(world, oldOwner, target, "surrendered", playerId);
  }
  target.isFlagship = false;
  if (target.research?.fitted && target.research.fitted.size > 0) {
    unlockResearchFromCapture(world, playerId, target.research.fitted);
  }
  pushNotice(world, oldOwner, `Your ship ${target.name} was taken.`);
  pushNotice(world, playerId, `You accepted the surrender of the ${target.navy} ${target.classId}.`);
  pushBattleLog(world, playerId, `You accepted the surrender of the ${target.navy} ${target.classId}.`);
  recordWorldEvent(world, "surrenderAccepted",
    `${target.classId} accepted from ${oldOwner}`, {
      audience: playersSeeingPoint(world, target.x, target.y, [playerId, oldOwner]),
      data: { shipClass: target.classId, from: oldOwner, to: playerId },
    });
  return true;
}

/** Change Capture or Sink, keeping the current target, reload and position. */
function setBattleObjective(
  world: World,
  playerId: string,
  ship: Ship,
  objective: "capture" | "sink",
): boolean {
  if (ship.deliveryPortId || ship.surrendered) return false;
  if (ship.runState) clearRun(ship);
  const engagement = world.engagements.get(ship.id);
  if (engagement && shipEntry(world, engagement.targetShipId)) {
    engagement.objective = objective;
    ship.battleOrder = objective;
    return true;
  }
  let target: Ship | null = null;
  if (ship.lastAttackerShipId) {
    const attacker = shipEntry(world, ship.lastAttackerShipId)?.ship;
    if (attacker && attacker.navy !== ship.navy && ownerCanSeeShip(world, playerId, attacker)) {
      target = attacker;
    }
  }
  if (!target) {
    let nearest = Infinity;
    for (const { ship: other } of allShips(world)) {
      if (other.id === ship.id || other.navy === ship.navy || other.deliveryPortId) continue;
      if (!ownerCanSeeShip(world, playerId, other)) continue;
      const distance = Math.hypot(other.x - ship.x, other.y - ship.y);
      if (distance <= settings.combat.stanceEngageRangeKm && distance < nearest) {
        nearest = distance;
        target = other;
      }
    }
  }
  if (!target) {
    pushNotice(world, playerId, "No enemy in sight.");
    return false;
  }
  if (!startEngagement(world, playerId, ship, target.id, objective)) return false;
  ship.battleOrder = objective;
  return true;
}

/** The server entry point for one of the four battle orders. */
export function setShipBattleOrder(
  world: World,
  playerId: string,
  shipId: unknown,
  order: unknown,
): boolean {
  if (typeof shipId !== "string") return false;
  if (order !== "capture" && order !== "sink" && order !== "run" && order !== "surrender") {
    return false;
  }
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship) return false;
  if (order === "surrender") return startShipSurrender(world, playerId, ship);
  if (order === "run") return startShipRun(world, playerId, ship);
  if (ship.surrendered) return false;
  const objective = objectiveForOrder(order);
  if (!objective) return false;
  return setBattleObjective(world, playerId, ship, objective);
}

/** Set one ship's stance without changing its fleet. */
export function setShipStance(
  world: World,
  playerId: string,
  shipId: unknown,
  stance: unknown,
): boolean {
  if (typeof shipId !== "string" || typeof stance !== "string") return false;
  if (!STANCES.includes(stance as Stance)) return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || ship.deliveryPortId) return false;
  ship.stance = stance as Stance;
  return true;
}

/** Fleet Capture/Sink/Run; Surrender is deliberately only per ship. */
export function setFleetBattleOrder(
  world: World,
  playerId: string,
  fleetId: unknown,
  order: unknown,
): boolean {
  if (order === "surrender" || (order !== "capture" && order !== "sink" && order !== "run")) {
    return false;
  }
  const fleet = fleetFor(world, playerId, fleetId);
  if (!fleet) return false;
  const queued = order === "run" ? [...(world.fleetCommands.get(fleet.id)?.queue ?? [])] : [];
  if (queued.length > 0) {
    for (const ship of shipsForOwner(world, playerId)) {
      if (fleet.members.includes(ship.id)) world.queuedRunOrders.set(ship.id, [...queued]);
    }
  }
  world.fleetCommands.delete(fleet.id);
  let any = false;
  for (const ship of shipsForOwner(world, playerId)) {
    if (!fleet.members.includes(ship.id)) continue;
    if (order === "run") any = startShipRun(world, playerId, ship) || any;
    else {
      const objective = objectiveForOrder(order);
      if (objective) any = setBattleObjective(world, playerId, ship, objective) || any;
    }
  }
  return any;
}

/** Apply stance and dummy reactions after the previous tick's shots. */
function applyStances(world: World): void {
  for (const { ownerId, ship } of allShips(world)) {
    if (ship.surrendered || ship.runState || ship.deliveryPortId || ship.dockedPortId) continue;
    if (ship.damage.hull <= 0) continue;
    // A Board order owns the ship until it grapples or is cancelled. A stance
    // must not replace the approach with a fresh Engage order every tick.
    if (ship.boardingShipId || ship.boardingAttacker || world.boardingFights.has(ship.id)) continue;
    const dummy = ship.dummyBehaviour;
    if (dummy === "passive") continue;
    const hullShare = ship.damage.hull / Math.max(1, shipSpecFor(ship).hull);
    if (dummy === "runs" && hullShare < settings.testing.dummyRunHullShare) {
      startShipRun(world, ownerId, ship);
      continue;
    }
    if (dummy === "surrenders" && hullShare < settings.testing.dummySurrenderHullShare) {
      startShipSurrender(world, ownerId, ship);
      continue;
    }
    const attacker = ship.lastAttackerShipId
      ? shipEntry(world, ship.lastAttackerShipId)?.ship
      : null;
    if (dummy === "fights" || dummy === "runs" || dummy === "surrenders" ||
      ship.stance === "fightIfAttacked") {
      if (attacker && !world.engagements.has(ship.id) &&
        attacker.navy !== ship.navy && ownerCanSeeShip(world, ownerId, attacker)) {
        startEngagement(world, ownerId, ship, attacker.id, "sink", true);
      }
      continue;
    }
    if (ship.stance === "avoid") {
      if (attacker) {
        startShipRun(world, ownerId, ship);
        ship.combatStep = "avoiding combat";
      }
      continue;
    }
    if (ship.stance === "stealth") continue;
    if (ship.stance === "engage" && !world.engagements.has(ship.id)) {
      let nearest: Ship | null = null;
      let distance: number = settings.combat.stanceEngageRangeKm;
      for (const { ship: other } of allShips(world)) {
        if (other.id === ship.id || other.navy === ship.navy || other.deliveryPortId) continue;
        if (!ownerCanSeeShip(world, ownerId, other)) continue;
        const current = Math.hypot(other.x - ship.x, other.y - ship.y);
        if (current <= distance) {
          distance = current;
          nearest = other;
        }
      }
      if (nearest) startEngagement(world, ownerId, ship, nearest.id, "sink", true);
    }
  }
}

/** Re-steer and complete runs. */
function updateRuns(world: World): void {
  const nowRealMs = combatRealSeconds(world) * 1000;
  for (const { ownerId, ship } of allShips(world)) {
    const run = ship.runState;
    if (!run || ship.surrendered) continue;
    if (crewTooLow(ship.damage, damageCapacities(shipSpecFor(ship)))) {
      clearRun(ship);
      holdPosition(ship);
      if (world.players.has(ownerId)) pushNotice(world, ownerId, "Crew too low to run.");
      continue;
    }
    if (run.lastSteerRealSeconds < 0 ||
      combatRealSeconds(world) - run.lastSteerRealSeconds >= settings.combat.runRecomputeSeconds) {
      setRunSteering(world, ship);
    }
    let anyVisible = false;
    for (const enemyId of run.enemies) {
      const enemy = shipEntry(world, enemyId)?.ship;
      if (!enemy || enemy.damage.hull <= 0) continue;
      if (Math.hypot(enemy.x - ship.x, enemy.y - ship.y) <= settings.fog.sightRangeKm) {
        anyVisible = true;
        break;
      }
    }
    if (anyVisible) {
      run.outOfSightSinceRealMs = null;
    } else {
      run.outOfSightSinceRealMs ??= nowRealMs;
      if (runEscaped(run.outOfSightSinceRealMs, nowRealMs)) {
        const queued = world.queuedRunOrders.get(ship.id)?.shift() ?? null;
        if ((world.queuedRunOrders.get(ship.id)?.length ?? 0) === 0) {
          world.queuedRunOrders.delete(ship.id);
        }
        clearRun(ship);
        holdPosition(ship);
        if (world.players.has(ownerId)) pushNotice(world, ownerId, "Escaped.");
        pushBattleLog(world, ownerId, `Your ${ship.name} escaped.`);
        recordWorldEvent(world, "escape", `${ship.classId} escaped`, {
          privateTo: ownerId,
          data: { shipClass: ship.classId },
        });
        if (queued) applyShipSpecialOrder(world, ownerId, ship.id, queued);
      }
    }
  }
}

/** Choose Stand and fire or Alongside for one ship. */
export function setShipFightingStyle(
  world: World,
  playerId: string,
  shipId: unknown,
  style: unknown,
): boolean {
  if (typeof shipId !== "string" || (style !== "standAndFire" && style !== "alongside")) {
    return false;
  }
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship) return false;
  ship.fightingStyle = style;
  return true;
}

/** The same choice for every member of a saved fleet. */
export function setFleetFightingStyle(
  world: World,
  playerId: string,
  fleetId: unknown,
  style: unknown,
): boolean {
  if (typeof fleetId !== "string" || (style !== "standAndFire" && style !== "alongside")) {
    return false;
  }
  const fleet = fleetFor(world, playerId, fleetId);
  if (!fleet) return false;
  fleet.fightingStyle = style;
  for (const ship of shipsForOwner(world, playerId)) {
    if (fleet.members.includes(ship.id)) ship.fightingStyle = style;
  }
  return true;
}

/** Visible enemies with a live engagement, for the 10 Hz battle-zone send. */
/** True when a visible engaged pair is within the focus radius of a point. */
export function battleZoneNear(
  world: World,
  playerId: string,
  point: { x: number; y: number } | null,
  radiusKm: number,
): boolean {
  if (!point) return false;
  const radiusSq = Math.max(0, radiusKm) ** 2;
  for (const [shipId, engagement] of world.engagements) {
    const own = shipEntry(world, shipId)?.ship;
    const target = shipEntry(world, engagement.targetShipId)?.ship;
    if (!own || !target) continue;
    if (Math.hypot(own.x - target.x, own.y - target.y) > settings.combat.battleZoneKm) continue;
    if (!ownerCanSeeShip(world, playerId, own) && !ownerCanSeeShip(world, playerId, target)) continue;
    if (
      (own.x - point.x) ** 2 + (own.y - point.y) ** 2 <= radiusSq ||
      (target.x - point.x) ** 2 + (target.y - point.y) ** 2 <= radiusSq
    ) return true;
  }
  return false;
}

export function battleZoneVisibleFor(world: World, playerId: string): boolean {
  const flagged = new Set<string>();
  for (const [shipId, engagement] of world.engagements) {
    const own = shipEntry(world, shipId)?.ship;
    const target = shipEntry(world, engagement.targetShipId)?.ship;
    if (!own || !target) continue;
    if (Math.hypot(own.x - target.x, own.y - target.y) <= settings.combat.battleZoneKm) {
      flagged.add(own.id);
      flagged.add(target.id);
    }
  }
  if (flagged.size === 0) return false;
  return [...flagged].some((id) => {
    const ship = shipEntry(world, id)?.ship;
    return ship ? ownerCanSeeShip(world, playerId, ship) : false;
  });
}

/** Test/dev helper: spawn a small enemy squadron about three kilometres away. */
export function spawnTestEnemyFleet(
  world: World,
  playerId: string,
  spec: string,
  options: { navy?: NavyId; dummy?: DummyBehaviour; force?: boolean } = {},
): number {
  if (world.kind === "normal") return 0;
  if (!options.force && world.testEnemiesSpawned.has(playerId)) return 0;
  world.testEnemiesSpawned.add(playerId);
  const own = shipsForOwner(world, playerId);
  const leader = own[0];
  if (!leader) return 0;
  const parts = spec.split(",").map((part) => part.trim()).filter(Boolean);
  const wanted: Array<{ classId: ShipClassId; count: number }> = [];
  for (const part of parts) {
    const [rawClass, rawCount] = part.split(":");
    if (!rawClass || !rawCount || !/^\d+$/.test(rawCount)) return -1;
    const classId = parseShipClass(rawClass);
    const count = Number(rawCount);
    if (!classId || count < 1) return -1;
    wanted.push({ classId, count });
  }
  const total = wanted.reduce((sum, entry) => sum + entry.count, 0);
  if (total === 0) return 0;
  if (total > settings.testing.maxEnemySpawn) return -1;

  const enemyNavy = options.navy ?? NAVY_IDS.find((navy) => navy !== leader.navy) ?? "French";
  const dummy = options.dummy ?? "fights";
  const ownerId = "TEST-ENEMY";
  const fleet = world.botFleets.get(ownerId) ?? [];
  let made = 0;
  let firstBearing = Math.PI / 2;
  for (const entry of wanted) {
    for (let index = 0; index < entry.count; index += 1) {
      const point = enemySpawnPoint(
        leader,
        settings.testing.enemySpawnDistanceKm,
        Math.PI / 2 + index * 0.08,
      );
      if (made === 0) firstBearing = point.bearingRad;
      const ship = createShip(
        `enemy-${world.nextShipId++}`,
        entry.classId,
        point.x,
        point.y,
        leader.headingRad,
        enemyNavy,
        `Enemy ${entry.classId}`,
      );
      ship.crew = ship.fullCrew;
      ship.damage.crew = ship.crew;
      ship.stores = fullStores(shipTypeFor(enemyNavy, entry.classId));
      ship.dummyBehaviour = dummy;
      ship.order = null;
      ship.speedKnots = 0;
      fleet.push(ship);
      made += 1;
    }
  }
  world.botFleets.set(ownerId, fleet);
  if (made > 0) {
    const classes = [...new Set(wanted.map((entry) => entry.classId))];
    const noun = classes.length === 1 ? `${classes[0]}s` : "ships";
    pushPlayerNotice(
      world,
      playerId,
      `Spawned ${enemyNumberWord(made)} ${noun}, about ${settings.testing.enemySpawnDistanceKm} km ${compassWord(firstBearing)}.`,
    );
  }
  return made;
}

/** Test/dev only: extra fully crewed fire ships near my start. */
export function spawnTestFireShips(world: World, playerId: string, count: number): number {
  if (world.kind === "normal" || !Number.isInteger(count) || count < 1) return 0;
  const leader = shipsForOwner(world, playerId)[0];
  if (!leader) return 0;
  const capped = Math.min(count, settings.testing.maxEnemySpawn);
  for (let index = 0; index < capped; index += 1) {
    const angle = Math.PI / 2 + index * 0.06;
    const point = enemySpawnPoint(leader, 1, angle);
    const ship = createShip(
      `fireship-${world.nextShipId++}`,
      "fireShip",
      point.x,
      point.y,
      leader.headingRad,
      leader.navy,
      `Fire ship ${index + 1}`,
    );
    ship.crew = ship.fullCrew;
    ship.damage.crew = ship.crew;
    ship.stores = fullStores(shipTypeFor(leader.navy, "fireShip"));
    ship.lightsOff = false;
    world.fleets.get(playerId)?.push(ship);
  }
  pushNotice(world, playerId, `Spawned ${capped} fire ship${capped === 1 ? "" : "s"}.`);
  return capped;
}

/** Test/dev only: five frigates hove to in a tight line, with a stance. */
export function spawnTestAnchoredFleet(
  world: World,
  playerId: string,
  stance: Stance,
): number {
  if (world.kind === "normal") return 0;
  const leader = shipsForOwner(world, playerId)[0];
  if (!leader) return 0;
  const enemyNavy = NAVY_IDS.find((navy) => navy !== leader.navy) ?? "French";
  const fleet = world.botFleets.get("TEST-ENEMY") ?? [];
  // Close enough that Tap-to-sail can reach the 600 m attack range without a
  // long voyage, but far enough not to start inside the battle zone.
  const centre = enemySpawnPoint(leader, 1.2, Math.PI / 2);
  for (let index = 0; index < 5; index += 1) {
    const offset = (index - 2) * 0.08;
    const ship = createShip(
      `enemy-${world.nextShipId++}`,
      "frigate",
      centre.x + offset,
      centre.y,
      0,
      enemyNavy,
      `Anchored frigate ${index + 1}`,
    );
    ship.crew = ship.fullCrew;
    ship.damage.crew = ship.crew;
    ship.stores = fullStores(shipTypeFor(enemyNavy, "frigate"));
    ship.hoveTo = true;
    ship.speedKnots = 0;
    ship.stance = stance;
    ship.order = null;
    fleet.push(ship);
  }
  world.botFleets.set("TEST-ENEMY", fleet);
  pushNotice(world, playerId, "Spawned 5 anchored frigates, 1.2 km east.");
  return 5;
}

/** Test/dev only: move the room clock to the next occurrence of an hour. */
export function setTestTimeOfDay(world: World, hour: number): boolean {
  if (world.kind === "normal" || !Number.isInteger(hour) || hour < 0 || hour > 23) return false;
  const clock = gameClockAt(world.gameMs);
  const delta = (hour - clock.hour + 24) % 24;
  world.gameMs += delta * GAME_HOUR_MS;
  return true;
}

/** Dev/test only: pin the moon phase without changing the game clock. */
export function setTestMoonPhase(world: World, phase: unknown): boolean {
  if (world.kind === "normal" || typeof phase !== "number" || !Number.isFinite(phase)) return false;
  world.testMoonPhase = ((phase % 1) + 1) % 1;
  return true;
}

/** Test tools: add another group even if the URL helper already ran. */
export function spawnTestEnemies(
  world: World,
  playerId: string,
  classId: ShipClassId,
  navy: NavyId,
  count: number,
  dummy: DummyBehaviour,
): number {
  if (!Number.isInteger(count) || count < 1 || count > settings.testing.maxEnemySpawn) return 0;
  return spawnTestEnemyFleet(world, playerId, `${classId}:${count}`, {
    navy,
    dummy,
    force: true,
  });
}

/** Test tools: remove every dummy enemy in the room. */
export function removeTestDummies(world: World): number {
  const fleet = world.botFleets.get("TEST-ENEMY");
  const removed = fleet?.length ?? 0;
  world.botFleets.delete("TEST-ENEMY");
  world.testEnemiesSpawned.clear();
  return removed;
}

/** Test tools: refill every area and all ammunition on this player's ships. */
export function refillPlayerShips(world: World, playerId: string): number {
  const ships = shipsForOwner(world, playerId);
  for (const ship of ships) {
    const spec = shipSpecFor(ship);
    ship.crew = ship.fullCrew;
    ship.stores = fullStores(spec);
    ship.damage = createShipDamage(spec, ship.fullCrew);
    ship.starving = false;
    ship.repairEnabled = true;
    ship.portRepair = undefined;
    ship.reloadReadyRealSeconds = 0;
    ship.reloadStartedRealSeconds = 0;
    ship.lastCombatRealMs = null;
  }
  if (ships.length > 0) pushPlayerNotice(world, playerId, "Ships refilled and repaired.");
  return ships.length;
}

/** Export the one short-message path for the server and test helpers. */
export function pushPlayerNotice(world: World, playerId: string, text: string): void {
  pushNotice(world, playerId, text);
}

/** Reorder or remove a pending fleet queue entry (3K-c Sailor's Log). */
export function updateFleetQueue(
  world: World,
  playerId: string,
  fleetId: unknown,
  action: unknown,
  index: unknown,
  to: unknown,
): boolean {
  if (world.gameOver) return false;
  const fleet = fleetFor(world, playerId, fleetId);
  const command = fleet ? world.fleetCommands.get(fleet.id) : null;
  if (!command || typeof index !== "number" || !Number.isInteger(index)) return false;
  if (index < 0 || index >= command.queue.length) return false;
  if (action === "remove") {
    command.queue.splice(index, 1);
    return true;
  }
  if (action !== "move" || typeof to !== "number" || !Number.isInteger(to)) return false;
  if (to < 0 || to >= command.queue.length) return false;
  const [entry] = command.queue.splice(index, 1);
  if (!entry) return false;
  command.queue.splice(to, 0, entry);
  return true;
}

/** Move one non-leader ship to another formation slot in its fleet. */
export function movePlayerFleetMember(
  world: World,
  playerId: string,
  fleetId: unknown,
  shipId: unknown,
  delta: unknown,
): boolean {
  if (world.gameOver || typeof shipId !== "string" || typeof delta !== "number") return false;
  const fleet = fleetFor(world, playerId, fleetId);
  if (!fleet || fleet.leaderId === shipId) return false;
  const from = fleet.members.indexOf(shipId);
  if (from < 0) return false;
  const to = from + Math.sign(delta);
  if (to < 1 || to >= fleet.members.length) return false;
  const next = [...fleet.members];
  const [moved] = next.splice(from, 1);
  if (!moved) return false;
  next.splice(to, 0, moved);
  fleetMapFor(world, playerId).set(fleet.id, { ...fleet, members: next });
  return true;
}

/** Give an order to a whole fleet, optionally appending it to the queue. */
export function applyFleetOrder(
  world: World,
  playerId: string,
  fleetId: unknown,
  rawOrder: unknown,
  queueing = false,
): boolean {
  if (world.gameOver) return false;
  const fleet = fleetFor(world, playerId, fleetId);
  if (!fleet || !isValidFleetOrder(rawOrder)) return false;
  const order = rawOrder;
  const existing = world.fleetCommands.get(fleet.id);
  if (queueing && existing) {
    existing.queue.push(order);
    return true;
  }
  if (order.type !== "engage") clearFleetEngagements(world, fleet);
  // A new fleet order re-forms the fleet and brings detached members back.
  let next = fleet;
  for (const id of [...fleet.detached]) next = rejoinFleetMember(next, id);
  fleetMapFor(world, playerId).set(next.id, next);
  for (const ship of shipsForOwner(world, playerId)) {
    if (next.members.includes(ship.id)) ship.detached = false;
  }
  const leader = shipsForOwner(world, playerId).find((ship) => ship.id === next.leaderId);
  if (!leader) return false;
  if (leader.dockedPortId) undock(world, playerId, leader.id);
  startJourney(world, playerId, leader);
  const command: FleetCommand = {
    ownerId: playerId,
    fleetId: next.id,
    order,
    progress: initialOrderProgress(order),
    queue: [],
    startedX: leader.x,
    startedY: leader.y,
    lastX: leader.x,
    lastY: leader.y,
    targetX: null,
    targetY: null,
    memberIds: [...next.members],
    arrivedIds: new Set(),
    targetShipId: null,
    targetMissingSinceGameMs: 0,
  };
  world.fleetCommands.set(next.id, command);
  if (!startFleetOrder(world, command)) {
    world.fleetCommands.delete(next.id);
    pushNotice(world, playerId, "That order could not be carried out.");
    return false;
  }
  return true;
}

/** Direct non-route orders for one ship. */
/**
 * TEMP-DEBUG test/dev helper: spawn a fully crewed, fully stocked group from
 * &fleet=frigate:4,trade:3,line:1. It never runs in a normal room.
 */
export function spawnTestFleet(world: World, playerId: string, spec: string, force = false): number {
  if (world.kind === "normal") return 0;
  if (!force && world.testFleetsSpawned.has(playerId)) return 0;
  world.testFleetsSpawned.add(playerId);
  const owner = shipsForOwner(world, playerId);
  if (owner.length === 0) return 0;
  const leader = owner[0]!;
  const parts = spec.split(",").map((part) => part.trim()).filter(Boolean);
  const wanted: Array<{ classId: ShipClassId; count: number }> = [];
  for (const part of parts) {
    const [rawClass, rawCount] = part.split(":");
    if (!rawClass || !rawCount || !/^\d+$/.test(rawCount)) return -1;
    const classId = parseShipClass(rawClass);
    const count = Number(rawCount);
    if (!classId || count < 1) return -1;
    wanted.push({ classId, count });
  }
  const total = wanted.reduce((sum, entry) => sum + entry.count, 0);
  if (total === 0) return 0;
  const available = Math.max(0, settings.ships.maxShipsPerPlayer - owner.length);
  let made = 0;
  for (const entry of wanted) {
    for (let index = 0; index < entry.count && made < available; index += 1) {
      let x = leader.x;
      let y = leader.y;
      for (let attempt = 0; attempt < 80; attempt += 1) {
        const angle = (attempt / 80) * Math.PI * 2;
        const radius = 2 + (attempt % 5) * 0.8;
        const candidate = {
          x: leader.x + Math.sin(angle) * radius,
          y: leader.y - Math.cos(angle) * radius,
        };
        if (isInsideMapFrame(candidate.x, candidate.y) && !isLandAt(candidate.x, candidate.y)) {
          x = candidate.x;
          y = candidate.y;
          break;
        }
      }
      const name = `${SHIP_NAMES[world.navy][(world.nextShipId + made) % SHIP_NAMES[world.navy].length]}`;
      const ship = createShip(
        `ship-${world.nextShipId++}`,
        entry.classId,
        x,
        y,
        leader.headingRad,
        world.navy,
        name,
      );
      ship.crew = ship.fullCrew;
      ship.damage.crew = ship.crew;
      ship.stores = fullStores(shipTypeFor(world.navy, entry.classId));
      owner.push(ship);
      made += 1;
    }
  }
  return made;
}

/** &routes=1: a trade ship and a ready route near the player's start. */
export function spawnRouteHelper(world: World, playerId: string): boolean {
  if (world.kind === "normal") return false;
  let ship = shipsForOwner(world, playerId).find((candidate) => candidate.classId === "trade");
  if (!ship) {
    spawnTestFleet(world, playerId, "trade:1", true);
    ship = shipsForOwner(world, playerId).find((candidate) => candidate.classId === "trade");
  }
  if (!ship) return false;
  const chart = world.charts.get(playerId);
  if (!chart) return false;
  const ports = [...world.ports.values()]
    .filter((port) => portUsableForTradeRoute(world, port, playerId))
    .sort((a, b) => distanceKm(ship!, a.anchorage) - distanceKm(ship!, b.anchorage));
  if (ports.length < 2) return false;
  const [a, b] = ports;
  chart.foundPorts.add(a!.id);
  chart.foundPorts.add(b!.id);
  if (!ship.dockedPortId) dockAt(world, playerId, ship, a!);
  return setTradeRoute(world, playerId, {
    ship: ship.id,
    portA: a!.id,
    portB: b!.id,
    good: "timber",
    tonnes: shipStoreCapacities(shipSpecFor(ship)).cargo,
    minutes: settings.trade.routeDefaultLimitMinutes,
  }) !== null;
}

/** TEMP-DEBUG: settle route trips without waiting for the sailing loop. */
export function runTradeRoutesFast(world: World, playerId: string): number {
  if (world.kind === "normal") return 0;
  const owner = world.owners.get(playerId);
  if (!owner) return 0;
  let trips = 0;
  for (const route of [...owner.tradeRoutes.values()]) {
    const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === route.shipId);
    const a = world.ports.get(route.portA);
    const b = world.ports.get(route.portB);
    if (!ship || !a || !b) continue;
    for (let index = 0; index < settings.trade.routeFastTrips; index += 1) {
      dockAt(world, playerId, ship, a);
      updateTradeRoutes(world);
      dockAt(world, playerId, ship, b);
      updateTradeRoutes(world);
      trips += 1;
    }
  }
  if (trips > 0) pushNotice(world, playerId, `Ran ${trips} route trips fast.`);
  return trips;
}

export function applyShipSpecialOrder(
  world: World,
  playerId: string,
  shipId: unknown,
  rawOrder: unknown,
): boolean {
  if (world.gameOver || typeof shipId !== "string" || !isValidFleetOrder(rawOrder)) return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || ship.deliveryPortId) return false;
  if (ship.runState) clearRun(ship);
  if (ship.fleetId) detachForDirectOrder(world, playerId, ship);
  const order = rawOrder;
  if (order.type !== "engage") clearEngagement(world, ship.id);
  if (order.type === "engage") {
    return startEngagement(world, playerId, ship, order.shipId, order.objective);
  }
  if (order.type === "hold") {
    holdPosition(ship);
    world.shipCommands.delete(ship.id);
    return true;
  }
  if (order.type === "goTo") return applyOrder(world, playerId, order.x, order.y, ship.id);
  if (order.type === "sailToPort") return applyPortOrder(world, playerId, order.portId, ship.id);
  if (order.type === "returnToPort") {
    const port = nearestOwnPort(world, playerId, ship);
    return port ? applyPortOrder(world, playerId, port.id, ship.id) : false;
  }
  if (order.type === "heading") {
    const point = headingTarget(
      { x: ship.x, y: ship.y },
      order.headingDeg,
      order.distanceKm + settings.sailing.arrivalRadiusKm,
    );
    ship.route = null;
    if (!sailTo(ship, point.x, point.y)) return false;
    world.shipCommands.set(ship.id, {
      ownerId: playerId,
      shipId: ship.id,
      order,
      progress: initialOrderProgress(order),
      startedX: ship.x,
      startedY: ship.y,
      targetX: point.x,
      targetY: point.y,
      targetShipId: null,
      targetMissingSinceGameMs: 0,
    });
    return true;
  }
  if (order.type === "follow" || order.type === "escort") {
    const target = shipsForOwner(world, playerId).find((candidate) => candidate.id === order.shipId);
    if (!target) return false;
    world.shipCommands.set(ship.id, {
      ownerId: playerId,
      shipId: ship.id,
      order,
      progress: initialOrderProgress(order),
      startedX: ship.x,
      startedY: ship.y,
      targetX: null,
      targetY: null,
      targetShipId: order.shipId,
      targetMissingSinceGameMs: 0,
    });
    return true;
  }
  // Patrol, rendezvous and queues are group orders and belong to a fleet.
  return false;
}

/** Move fleet leaders and keep followers on their stations. */
function prepareFleetCommands(world: World): void {
  for (const [fleetId, command] of [...world.fleetCommands]) {
    const fleet = fleetFor(world, command.ownerId, fleetId);
    if (!fleet) {
      world.fleetCommands.delete(fleetId);
      continue;
    }
    const own = shipsForOwner(world, command.ownerId);
    const leader = own.find((ship) => ship.id === fleet.leaderId);
    if (!leader || leader.dockedPortId) continue;
    const order = command.order;
    if (order.type === "engage") continue;
    if (order.type === "follow" || order.type === "escort") {
      const target = own.find((ship) => ship.id === command.targetShipId);
      if (target) {
        const station = followStation(target, target.headingRad, order.type);
        leader.order = { type: "sailTo", x: station.x, y: station.y };
      }
    }
    if (order.type === "heading" && command.progress.status === "active") {
      if (command.targetX !== null && command.targetY !== null) {
        leader.order = { type: "sailTo", x: command.targetX, y: command.targetY };
      }
    }
    // A free chase and a rendezvous give every ship its own route.
    if (order.type === "goTo" && fleet.formation === "freeChase") continue;
    if (order.type === "rendezvous") continue;
    if (order.type === "hold") {
      for (const id of fleet.members) {
        const ship = own.find((candidate) => candidate.id === id);
        if (ship) holdPosition(ship);
      }
      continue;
    }
    const activeMembers = orderedActiveFleet(world, command.ownerId, fleet);
    const leaderIndex = activeMembers.findIndex((ship) => ship.id === leader.id);
    if (leaderIndex < 0) continue;
    const formation = formationForLeg(
      fleet.formation,
      leader.headingRad,
      settings.weather.windFromDeg,
      shipSpecFor(leader).closestAngleDeg,
    );
    const path = world.fleetPaths.get(fleet.id) ?? [{ x: leader.x, y: leader.y }];
    const slots = formationSlots({
      formation,
      members: activeMembers,
      headingRad: leader.headingRad,
      leaderPath: path,
    });
    // Use the fastest current member as the fleet pace. A stopped follower must
    // not cap the whole formation at zero; the slowest-member rule is applied
    // when the fleet is ordered, not to a ship still accelerating.
    const fleetSpeed = Math.max(...activeMembers.map((ship) => shipSpecFor(ship).cruiseKnots));
    // Assemble first. A leader that runs away downwind while its followers are
    // still beating up to station can never be caught, which is how a fleet
    // arrived strung out over kilometres. Slow the leader to the pace of the
    // followers that are still out of station until they have closed up.
    let outOfStationSpeed = Infinity;
    for (let index = 0; index < activeMembers.length; index += 1) {
      const ship = activeMembers[index]!;
      if (ship.id === leader.id) continue;
      const slot = slots[index];
      if (slot && isOutOfStation(ship, leader, slot)) {
        outOfStationSpeed = Math.min(outOfStationSpeed, shipSpecFor(ship).cruiseKnots);
      }
    }
    leader.stationSpeedLimit = Number.isFinite(outOfStationSpeed)
      ? Math.max(0, outOfStationSpeed * settings.fleets.formationPaceShare)
      : undefined;
    for (let index = 0; index < activeMembers.length; index += 1) {
      const ship = activeMembers[index]!;
      if (ship.id === leader.id) continue;
      const slot = slots[index];
      if (!slot) continue;
      const aim = {
        x: leader.x + slot.aimX,
        y: leader.y + slot.aimY,
      };
      // A follower ahead of its slot must not overrun it while the leader slows
      // or stops; one behind may use a little extra speed to catch up.
      const forwardX = Math.sin(leader.headingRad);
      const forwardY = -Math.cos(leader.headingRad);
      const offsetX = ship.x - (leader.x + slot.x);
      const offsetY = ship.y - (leader.y + slot.y);
      const aheadKm = offsetX * forwardX + offsetY * forwardY;
      const lateralKm = Math.abs(offsetX * Math.cos(leader.headingRad) + offsetY * Math.sin(leader.headingRad));
      // Only hold a ship back when it is truly ahead of the slot. A ship that
      // is off to one side (line abreast, wedge) must keep steerage way even
      // when the leader has stopped, or it can never reach the slot.
      ship.stationSpeedLimit = aheadKm > 0 && lateralKm < 0.12
        ? Math.max(0.4, leader.speedKnots * 1.02)
        : fleetSpeed * (1 + settings.fleets.stationSpeedShare);
      ship.formationStation = true;
      if (distanceKm(ship, aim) > settings.sailing.minOrderDistanceKm) {
        sailTo(ship, aim.x, aim.y);
      } else {
        holdPosition(ship);
      }
    }
  }
}

/** Check completions and update follow/patrol orders after movement. */
function updateFleetCommands(world: World): void {
  for (const [fleetId, command] of [...world.fleetCommands]) {
    const fleet = fleetFor(world, command.ownerId, fleetId);
    if (!fleet) {
      world.fleetCommands.delete(fleetId);
      continue;
    }
    const own = shipsForOwner(world, command.ownerId);
    const leader = own.find((ship) => ship.id === fleet.leaderId);
    if (!leader) {
      world.fleetCommands.delete(fleetId);
      continue;
    }
    const order = command.order;
    if (order.type === "engage") continue;
    if (order.type === "follow" || order.type === "escort") {
      const target = own.find((ship) => ship.id === command.targetShipId);
      if (!target || target.dockedPortId) {
        finishFleetOrder(world, command, "Target docked.");
        continue;
      }
      const visible = Math.hypot(target.x - leader.x, target.y - leader.y) <= settings.fog.sightRangeKm;
      if (visible) command.targetMissingSinceGameMs = 0;
      else if (command.targetMissingSinceGameMs === 0) command.targetMissingSinceGameMs = world.gameMs;
      if (
        command.targetMissingSinceGameMs > 0 &&
        world.gameMs - command.targetMissingSinceGameMs >= settings.fleets.targetLostGameMinutes * 60 * 1000
      ) {
        finishFleetOrder(world, command, "Target lost from sight.");
        continue;
      }
      continue;
    }
    if (order.type === "heading") {
      const moved = distanceKm(leader, { x: command.lastX, y: command.lastY });
      command.progress = advanceOrderProgress(command.progress, { kind: "moved", distanceKm: moved });
      command.lastX = leader.x;
      command.lastY = leader.y;
      if (command.progress.status === "complete") {
        holdPosition(leader);
        finishFleetOrder(world, command);
      } else if (!leader.order) {
        // The coast resolver stopped a literal heading order.
        command.progress = advanceOrderProgress(command.progress, { kind: "landAhead" });
        finishFleetOrder(world, command, "Land ahead.");
      }
      continue;
    }
    if (order.type === "patrol") {
      if (leader.arrived && !leader.order && !leader.route) {
        command.progress = advanceOrderProgress(command.progress, { kind: "arrived" });
        const destination = patrolTarget(order, command.progress.patrolLeg);
        command.targetX = destination.x;
        command.targetY = destination.y;
        if (!issueShipDestination(world, command.ownerId, leader, destination.x, destination.y, true)) {
          finishFleetOrder(world, command, "Patrol route blocked.");
        }
      }
      continue;
    }
    if (order.type === "rendezvous") {
      for (const id of order.memberIds) {
        const ship = own.find((candidate) => candidate.id === id);
        if (!ship || ship.arrived) command.arrivedIds.add(id);
      }
      if (order.memberIds.every((id) => command.arrivedIds.has(id))) {
        finishFleetOrder(world, command);
      }
      continue;
    }
    if (order.type === "hold") continue;
    if (leader.arrived && !leader.order && !leader.route) {
      // Do not delete the order while followers are still closing up. This is
      // what used to leave a fleet strung out kilometres behind its leader.
      const active = orderedActiveFleet(world, command.ownerId, fleet);
      const formation = formationForLeg(
        fleet.formation,
        leader.headingRad,
        settings.weather.windFromDeg,
        shipSpecFor(leader).closestAngleDeg,
      );
      const slots = formationSlots({
        formation,
        members: active,
        headingRad: leader.headingRad,
        leaderPath: world.fleetPaths.get(fleet.id) ?? [{ x: leader.x, y: leader.y }],
      });
      const allInStation = active.every((ship, index) =>
        index === 0 || !slots[index] || !isOutOfStation(ship, leader, slots[index]!),
      );
      if (!allInStation) continue;
      finishFleetOrder(world, command);
    }
  }
}

function prepareShipCommands(world: World): void {
  for (const [shipId, command] of [...world.shipCommands]) {
    const ship = shipsForOwner(world, command.ownerId).find((candidate) => candidate.id === shipId);
    if (!ship) {
      world.shipCommands.delete(shipId);
      continue;
    }
    const order = command.order;
    if (order.type === "heading") continue;
    if (order.type === "follow" || order.type === "escort") {
      const target = shipsForOwner(world, command.ownerId).find(
        (candidate) => candidate.id === command.targetShipId,
      );
      if (target && !target.dockedPortId) {
        const station = followStation(target, target.headingRad, order.type);
        ship.order = { type: "sailTo", x: station.x, y: station.y };
      }
    }
  }
}

function updateShipCommands(world: World): void {
  for (const [shipId, command] of [...world.shipCommands]) {
    const ship = shipsForOwner(world, command.ownerId).find((candidate) => candidate.id === shipId);
    if (!ship) {
      world.shipCommands.delete(shipId);
      continue;
    }
    const order = command.order;
    if (order.type === "heading") {
      const travelled = distanceKm(ship, { x: command.startedX, y: command.startedY });
      command.progress = advanceOrderProgress(command.progress, {
        kind: "moved",
        distanceKm: travelled,
      });
      if (travelled >= order.distanceKm) {
        holdPosition(ship);
        world.shipCommands.delete(shipId);
      } else if (!ship.order) {
        holdPosition(ship);
        pushNotice(world, command.ownerId, "Land ahead.");
        world.shipCommands.delete(shipId);
      }
      continue;
    }
    if (order.type === "follow" || order.type === "escort") {
      const target = shipsForOwner(world, command.ownerId).find(
        (candidate) => candidate.id === command.targetShipId,
      );
      if (!target || target.dockedPortId) {
        pushNotice(world, command.ownerId, "Target docked.");
        world.shipCommands.delete(shipId);
        continue;
      }
      const visible = Math.hypot(target.x - ship.x, target.y - ship.y) <= settings.fog.sightRangeKm;
      if (visible) command.targetMissingSinceGameMs = 0;
      else if (command.targetMissingSinceGameMs === 0) command.targetMissingSinceGameMs = world.gameMs;
      if (
        command.targetMissingSinceGameMs > 0 &&
        world.gameMs - command.targetMissingSinceGameMs >= settings.fleets.targetLostGameMinutes * 60 * 1000
      ) {
        pushNotice(world, command.ownerId, "Target lost from sight.");
        world.shipCommands.delete(shipId);
      }
    }
  }
}

function recordFleetPaths(world: World): void {
  for (const { ownerId, fleet } of allPlayerFleets(world)) {
    const leader = shipsForOwner(world, ownerId).find((ship) => ship.id === fleet.leaderId);
    if (!leader) continue;
    let path = world.fleetPaths.get(fleet.id);
    if (!path) {
      path = [{ x: leader.x, y: leader.y }];
      world.fleetPaths.set(fleet.id, path);
    }
    const last = path[path.length - 1];
    if (!last || Math.hypot(leader.x - last.x, leader.y - last.y) >= settings.fleets.breadcrumbSpacingM / 1000) {
      path.push({ x: leader.x, y: leader.y });
      while (path.length > settings.fleets.maxBreadcrumbs) path.shift();
    }
  }
}

function allPlayerFleets(world: World): Array<{ ownerId: string; fleet: Fleet }> {
  const found: Array<{ ownerId: string; fleet: Fleet }> = [];
  for (const [ownerId, map] of world.fleetModels) {
    for (const fleet of map.values()) found.push({ ownerId, fleet });
  }
  return found;
}

/** Active fleet ships in formation order: leader first, then the rest. */
function orderedActiveFleet(world: World, playerId: string, fleet: Fleet): Ship[] {
  const own = shipsForOwner(world, playerId);
  const active = fleet.members
    .map((id) => own.find((ship) => ship.id === id))
    .filter((ship): ship is Ship =>
      Boolean(ship && !ship.detached && !ship.deliveryPortId && !ship.dockedPortId),
    );
  const leader = active.find((ship) => ship.id === fleet.leaderId);
  return leader ? [leader, ...active.filter((ship) => ship.id !== leader.id)] : active;
}

function fleetStationReason(
  world: World,
  ship: Ship | undefined,
  leader: Ship,
  fleet: Fleet,
  command: FleetCommand | undefined,
): string {
  if (!ship) return "detached";
  if (fleet.detached.includes(ship.id) || ship.detached) return "detached";
  if (ship.dockedPortId) return "docked";
  if (!canShipSail(ship)) return "needs crew";
  if (ship.route?.partial) return "blocked by land";
  if (command && ship.formationStation) {
    if (Math.abs(shortestTurnDegrees(ship.headingRad, leader.headingRad)) > 25) return "tacking";
    if (ship.speedKnots + 0.4 < Math.max(0.5, leader.speedKnots)) return "waiting for slower ship";
  }
  return "out of position";
}

function fleetSnapshotsFor(world: World, playerId: string): FleetSnapshot[] {
  syncPlayerFleets(world, playerId);
  const ships = new Map(shipsForOwner(world, playerId).map((ship) => [ship.id, ship]));
  const result: FleetSnapshot[] = [];
  for (const fleet of fleetMapFor(world, playerId).values()) {
    const command = world.fleetCommands.get(fleet.id);
    const leader = ships.get(fleet.leaderId);
    const active = orderedActiveFleet(world, playerId, fleet);
    let slots: ReturnType<typeof formationSlots> = [];
    if (leader && active.length > 0) {
      const formation = formationForLeg(
        fleet.formation,
        leader.headingRad,
        settings.weather.windFromDeg,
        shipSpecFor(leader).closestAngleDeg,
      );
      slots = formationSlots({
        formation,
        members: active,
        headingRad: leader.headingRad,
        leaderPath: world.fleetPaths.get(fleet.id) ?? [{ x: leader.x, y: leader.y }],
      });
    }
    const members: FleetMemberSnapshot[] = fleet.members.map((id) => {
      const ship = ships.get(id);
      let state: FleetMemberState = "inStation";
      if (id === fleet.leaderId) state = "leader";
      else if (fleet.detached.includes(id) || ship?.detached) state = "detached";
      else if (!ship) state = "detached";
      else if (ship.dockedPortId) state = "docked";
      else if (!canShipSail(ship)) state = "needsCrew";
      else if (leader && ship && !ship.detached) {
        const index = active.findIndex((candidate) => candidate.id === id);
        const slot = slots[index];
        if (slot && isOutOfStation(ship, leader, slot)) state = "outOfStation";
      }
      return { id, state };
    });
    const out = members
      .filter((member) => member.state !== "leader" && member.state !== "inStation")
      .map((member) => ({
        id: member.id,
        reason: fleetStationReason(world, ships.get(member.id), leader!, fleet, command),
      }));
    result.push({
      id: fleet.id,
      name: fleet.name,
      leaderId: fleet.leaderId,
      formation: fleet.formation,
      stance: fleet.stance,
      members,
      station: {
        inStation: members.length - out.length,
        total: fleet.members.length,
        out,
      },
    });
  }
  return result;
}

function orderLinesFor(world: World, playerId: string, ship: Ship): OrderLineSnapshot[] {
  const command = commandForShip(world, ship);
  if (!command) return [];
  const order = command.order;
  const lines: OrderLineSnapshot[] = [];
  const engagement = world.engagements.get(ship.id);
  if (engagement) {
    const target = shipEntry(world, engagement.targetShipId)?.ship;
    if (target) {
      lines.push({
        kind: "engage",
        points: [[ship.x, ship.y], [target.x, target.y]],
        label: engagement.objective === "sink" ? "Engage to sink" : "Engage to capture",
      });
    }
  }
  if (order.type === "heading") {
    const finish = headingTarget(
      { x: command.startedX, y: command.startedY },
      order.headingDeg,
      order.distanceKm,
    );
    lines.push({ kind: "heading", points: [[command.startedX, command.startedY], [finish.x, finish.y]], label: "Heading order" });
  } else if (order.type === "patrol") {
    lines.push({ kind: "patrol", points: [[order.a.x, order.a.y], [order.b.x, order.b.y]], label: "Patrol" });
  } else if (order.type === "follow" || order.type === "escort") {
    const target = shipsForOwner(world, playerId).find((candidate) => candidate.id === command.targetShipId);
    if (target) lines.push({ kind: order.type, points: [[ship.x, ship.y], [target.x, target.y]], label: order.type === "follow" ? "Follow" : "Escort" });
  } else if (order.type === "rendezvous") {
    lines.push({ kind: "rendezvous", points: [[ship.x, ship.y], [order.point.x, order.point.y]], label: "Rendezvous" });
  }
  if ("queue" in command && command.queue.length > 0) {
    command.queue.forEach((queued, index) => {
      if (queued.type === "goTo") {
        lines.push({ kind: "queue", points: [[ship.x, ship.y], [queued.x, queued.y]], label: `Queued ${index + 1}`, queueNumber: index + 1 });
      } else if (queued.type === "rendezvous") {
        lines.push({ kind: "queue", points: [[ship.x, ship.y], [queued.point.x, queued.point.y]], label: `Queued ${index + 1}`, queueNumber: index + 1 });
      }
    });
  }
  return lines;
}


/** Land this player has discovered. Undiscovered ground is open sea. */
function routeKnownLand(
  world: World,
  playerId: string,
): (x: number, y: number) => boolean {
  if (playerId === NPC_OWNER) return (x, y) => isLandAt(x, y);
  const chart = world.charts.get(playerId);
  return (x: number, y: number): boolean =>
    Boolean(chart && (chart.all || isCellDiscovered(chart, x, y)) && isLandAt(x, y));
}

/** A player may automatically re-plan only a few times per real second. */
function takeReplanBudget(world: World, playerId: string): boolean {
  const windowTicks = Math.max(1, settings.server.tickHz);
  let budget = world.routePlans.get(playerId);
  if (!budget || world.tick - budget.tick >= windowTicks) {
    budget = { tick: world.tick, count: 0 };
    world.routePlans.set(playerId, budget);
  }
  if (budget.count >= settings.route.maxPlansPerSecond) return false;
  budget.count += 1;
  return true;
}

/** Aim the helm at a pure-pursuit point on the predicted route curve. */
function startRouteLeg(ship: Ship, windFromDeg: number): "sailing" | "arrived" | "blocked" {
  const route = ship.route;
  if (!route) return "blocked";
  const arrivalKm = route.arrivalKm ?? settings.sailing.arrivalRadiusKm;
  if (distanceKm(ship, route.goal) <= arrivalKm) {
    const partial = route.partial;
    ship.route = null;
    ship.order = null;
    // Reaching the last point of a partial plan is not arriving at the
    // destination; say so and leave the ship available for a new order.
    ship.arrived = !partial;
    if (!partial) ship.speedKnots = 0;
    return "arrived";
  }
  const path = route.curve && route.curve.length > 1 ? route.curve : route.waypoints;
  // 4C-fix-2: every tick the helm re-measures the sideways distance from the
  // line and aims at a point on that same line, a short way ahead. A ship
  // pushed off the line therefore steers back onto it instead of carrying the
  // error to the next leg. The drawn route is this same polyline.
  const steering = routeSteeringPoint(
    path,
    ship,
    settings.route.steerLookAheadKm,
    settings.route.routeLineToleranceMetres / 1_000,
    settings.route.steerOffTrackLookAheadKm,
  );
  const aim = steering?.aim ?? null;
  ship.crossTrackM = steering ? steering.crossTrackM : 0;
  if (!aim) {
    const partial = route.partial;
    ship.route = null;
    ship.order = null;
    ship.helmTarget = undefined;
    ship.arrived = !partial;
    return "arrived";
  }
  if (distanceKm(ship, aim) < settings.sailing.minOrderDistanceKm) {
    // The look-ahead landed almost on the ship at the end of the path.
    const partial = route.partial;
    ship.route = null;
    ship.order = null;
    ship.helmTarget = undefined;
    ship.arrived = !partial;
    return "arrived";
  }
  // Keep the corridor line from the route order. A normal sailTo would
  // recentre it at every look-ahead point and turn one beat into a series of
  // tiny tacks. If the previous look-ahead arrival cleared the line, rebuild
  // it from the current position to the route goal.
  ship.tackLine ??= {
    startX: ship.x,
    startY: ship.y,
    targetX: route.goal.x,
    targetY: route.goal.y,
  };
  // Pure pursuit only makes sense when the aim can be sailed to directly.
  // Close-hauled and upwind the aim can lie inside the no-sail angle, which
  // left the helm hunting between tacks; there the corridor tacking steers to
  // the route goal instead (the same line the route is drawn along).
  const spec = shipSpecFor(ship);
  const aimBearingRad = Math.atan2(aim.x - ship.x, -(aim.y - ship.y));
  const goalBearingRad = Math.atan2(route.goal.x - ship.x, -(route.goal.y - ship.y));
  // An upwind route is sailed by the corridor tacking, which must see the
  // final goal: a pure-pursuit aim across the wind would tack the ship through
  // the no-sail angle and leave it in irons.
  const goalReachable = speedForHeading(spec, goalBearingRad, windFromDeg) > 0.05;
  const aimReachable = goalReachable &&
    speedForHeading(spec, aimBearingRad, windFromDeg) > 0.05;
  ship.helmTarget = aimReachable
    ? { type: "sailTo", x: aim.x, y: aim.y }
    : { type: "sailTo", x: route.goal.x, y: route.goal.y };
  // Keep the literal goal in the order so arrival, queued orders and fleet
  // checks see the real destination; pure pursuit lives in helmTarget.
  ship.order = { type: "sailTo", x: route.goal.x, y: route.goal.y };
  ship.arrived = false;
  return "sailing";
}

/** Plan and install a route. Returns false only when there is no waypoint. */
function installRoute(
  world: World,
  playerId: string,
  ship: Ship,
  goal: { x: number; y: number },
  kind: "point" | "port",
  portId: string | null,
  npcRoute = false,
): boolean {
  if (playerId === NPC_OWNER) world.npcPlans += 1;
  ship.route = null;
  ship.orderBestDistanceKm = undefined;
  ship.orderLastProgressGameMs = world.gameMs;
  ship.orderStuckWarned = false;
  const knownLand = routeKnownLand(world, playerId);
  const plan = planRoute({
    start: { x: ship.x, y: ship.y },
    goal,
    knownLand,
    isInside: isInsideMapFrame,
    ...(npcRoute
      ? {
        maxNodes: settings.npcs.maxRouteNodes,
        marginKm: settings.npcs.routeMarginKm,
        gridKm: settings.npcs.routeGridKm,
      }
      : {}),
  });

  if (npcRoute) {
    if (plan.status === "ok") world.npcPlanResults.ok += 1;
    else if (plan.status === "land") world.npcPlanResults.land += 1;
    else if (plan.status === "none") world.npcPlanResults.outside += 1;
    else world.npcPlanResults.empty += 1;
  }
  if (plan.status === "land") {
    pushNotice(world, playerId, ROUTE_LAND);
    ship.order = null;
    return false;
  }
  if (plan.waypoints.length === 0) {
    if (plan.message) pushNotice(world, playerId, plan.message);
    ship.order = null;
    return false;
  }

  const orderDistanceKm = distanceKm(ship, goal);
  if (npcRoute) {
    // Neutral hulls follow the coarse legal legs directly. Smoothing a whole
    // coastal course for every merchant cost more than the rest of the tick.
    ship.route = {
      waypoints: plan.waypoints.map((point) => ({ ...point })),
      curve: [{ x: ship.x, y: ship.y }, ...plan.waypoints.map((point) => ({ ...point }))],
      index: 0,
      goal: { x: goal.x, y: goal.y },
      kind,
      arrivalKm: kind === "point" && orderDistanceKm <= settings.sailing.closeApproachOrderKm
        ? settings.sailing.closeApproachKm
        : settings.sailing.arrivalRadiusKm,
      portId,
      partial: plan.status === "partial",
      message: plan.message,
      plannedTick: world.tick,
    };
    ship.order = { type: "sailTo", x: goal.x, y: goal.y };
    ship.helmTarget = { type: "sailTo", x: goal.x, y: goal.y };
    ship.arrived = false;
    return true;
  }

  const spec = shipSpecFor(ship);
  const turnRateRad = maxTurnRateDegPerGameSecond(spec.classId) * (Math.PI / 180);
  const cruiseKmPerSecond = (spec.cruiseKnots * 1.852) / 3600;
  const minRadiusKm =
    (cruiseKmPerSecond / turnRateRad) * settings.route.curveRadiusFactor;
  const rawPath = [{ x: ship.x, y: ship.y }, ...plan.waypoints];
  const smoothed = smoothRoute(
    { x: ship.x, y: ship.y },
    plan.waypoints,
    (x, y) => !hasRouteClearance({ x, y }, knownLand, settings.route.clearanceKm),
    minRadiusKm,
  );
  // The kinematic curve is the one path used by the route dots, the ghost
  // prediction and the live helm. Keep every rounded corner inside the same
  // five-kilometre corridor; a fillet that cuts too far is discarded whole.
  const curve = routeWithinCorridor(smoothed, rawPath, settings.route.kinematicCorridorKm)
    ? sampleRouteCurve(smoothed, settings.route.curveSampleKm, settings.route.maxCurvePoints)
    : sampleRouteCurve(rawPath, settings.route.curveSampleKm, settings.route.maxCurvePoints);
  const route: ShipRoute = {
    // Keep the planner's sparse legal legs for navigation. The sampled curve
    // is the smoothed presentation of the same track and is what the client
    // draws, so a long route is not reduced to a handful of straight chords.
    waypoints: plan.waypoints.map((point) => ({ x: point.x, y: point.y })),
    curve: curve.map((point) => ({ x: point.x, y: point.y })),
    index: 0,
    goal: { x: goal.x, y: goal.y },
    kind,
    arrivalKm: kind === "point" && orderDistanceKm <= settings.sailing.closeApproachOrderKm
      ? settings.sailing.closeApproachKm
      : settings.sailing.arrivalRadiusKm,
    portId,
    partial: plan.status === "partial",
    message: plan.message,
    plannedTick: world.tick,
  };
  ship.route = route;
  if (plan.message) pushNotice(world, playerId, plan.message);
  // The corridor for a planned route follows its final goal, not the first
  // look-ahead point. The pure-pursuit helm can then use one stable line.
  ship.tackLine = {
    startX: ship.x,
    startY: ship.y,
    targetX: goal.x,
    targetY: goal.y,
  };
  return startRouteLeg(ship, world.windFromDeg) !== "blocked";
}

/** Re-plan from the ship's current position, keeping the same final goal. */
function replanRoute(world: World, playerId: string, ship: Ship, force = false): boolean {
  const route = ship.route;
  if (!route) return false;
  if (!force && world.tick - route.plannedTick < settings.route.minReplanTicks) return false;
  if (!takeReplanBudget(world, playerId)) return false;

  const goal = { x: route.goal.x, y: route.goal.y };
  const { kind, portId } = route;
  ship.order = null;
  ship.route = null;
  return installRoute(world, playerId, ship, goal, kind, portId);
}

/** Known land on the next stretch of route, including the current leg. */
function routeAheadBlocked(world: World, playerId: string, ship: Ship): boolean {
  const route = ship.route;
  if (!route) return false;
  const knownLand = routeKnownLand(world, playerId);
  let from = { x: ship.x, y: ship.y };
  let remaining = settings.route.lookAheadKm;

  for (let index = route.index; index < route.waypoints.length && remaining > 0; index += 1) {
    const to = route.waypoints[index]!;
    const length = distanceKm(from, to);
    if (length < 1e-9) continue;
    const share = Math.min(1, remaining / length);
    const end = {
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
    };
    if (!routeSegmentClear(from, end, knownLand)) return true;
    if (!routeSegmentHasClearance(
      from,
      end,
      knownLand,
      settings.route.clearanceKm,
      10,
    )) return true;
    if (share < 1) break;
    from = to;
    remaining -= length;
  }
  return false;
}

/** The public status derived from the ship's position and delivery. */
export function shipStatus(ship: Ship): ShipStatus {
  if (ship.deliveryPortId) return "delivery";
  if (ship.dockedPortId) return "docked";
  if (ship.waitingPortId) return "waiting";
  return "sailing";
}

/** Add the temporary dev-room bot fleets once. */
export function addBotFleets(
  world: World,
  count: number,
  firstHumanId: string,
): number {
  return addBots(world, count, firstHumanId);
}

/** Apply a sail-to order from a player. Bad orders are simply refused. */
export function applyOrder(
  world: World,
  playerId: string,
  x: unknown,
  y: unknown,
  shipId?: unknown,
  fromFleet = false,
): boolean {
  if (world.gameOver || typeof x !== "number" || typeof y !== "number") return false;

  const ship = shipForOrder(world, playerId, shipId);
  if (!ship || ship.deliveryPortId) return false;
  if (!fromFleet) cancelTradeRouteForShip(world, playerId, ship.id);
  wakeAutoAnchor(world, playerId, ship);
  if (ship.anchored) {
    pushNotice(world, playerId, "Weigh anchor before sailing.");
    return false;
  }
  startJourney(world, playerId, ship);
  if (!fromFleet) {
    if (ship.runState) clearRun(ship);
    detachForDirectOrder(world, playerId, ship);
    clearEngagement(world, ship.id);
  }
  if (!canShipSail(ship)) {
    if (world.players.has(playerId)) pushNotice(world, playerId, "Needs crew.");
    return false;
  }
  const distance = distanceKm(ship, { x, y });
  if (
    distance < settings.sailing.minOrderDistanceKm ||
    distance > settings.sailing.maxOrderDistanceKm
  ) {
    return false;
  }

  // An order outside the chart keeps the old direct behaviour so the coast
  // resolver can stop the ship at the edge; the planner only works inside.
  if (!isInsideMapFrame(x, y)) {
    // A sail order is enough to leave the quay; no separate Undock tap needed.
    if (ship.dockedPortId && !undock(world, playerId, ship.id)) return false;
    ship.route = null;
    ship.waitingPortId = null;
    ship.waitingSinceGameMs = 0;
    ship.portOrderId = null;
    return sailTo(ship, x, y);
  }
  if (routeKnownLand(world, playerId)(x, y)) {
    pushNotice(world, playerId, ROUTE_LAND);
    return false;
  }
  if (ship.dockedPortId && !undock(world, playerId, ship.id)) return false;

  ship.waitingPortId = null;
  ship.waitingSinceGameMs = 0;
  ship.portOrderId = null;
  ship.arrived = false;
  ship.hoveTo = false;
  return installRoute(world, playerId, ship, { x, y }, "point", null);
}

/** A new order wakes an automatic anchor at once; a manual anchor still waits. */
function wakeAutoAnchor(world: World, playerId: string, ship: Ship): void {
  if (!ship.anchored || !ship.autoAnchor || ship.waitingPortId) return;
  ship.anchored = false;
  ship.autoAnchor = false;
  ship.weighAnchorRemainingRealSeconds = undefined;
  ship.hoveTo = false;
  if (world.players.has(playerId)) pushNotice(world, playerId, `${ship.name}: anchor away.`);
}

/** 3H: drop anchor at or below three knots. The hull then holds position. */
export function dropAnchor(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || ship.anchored || ship.dockedPortId || ship.deliveryPortId) return false;
  if (ship.towerShipId || ship.fireShip?.ignited || ship.damage.hull <= 0) return false;
  if (ship.speedKnots > settings.manoeuvres.anchorMaxSpeedKnots) {
    pushNotice(world, playerId, "Too fast to anchor: reduce sail below 3 knots.");
    return false;
  }
  ship.anchored = true;
  ship.autoAnchor = false;
  ship.weighAnchorRemainingRealSeconds = undefined;
  ship.hoveTo = false;
  ship.speedKnots = 0;
  ship.order = null;
  ship.route = null;
  ship.helmTarget = undefined;
  ship.manoeuvre = undefined;
  ship.manoeuvreCooldownSeconds = 0;
  ship.arrived = false;
  pushNotice(world, playerId, `${ship.name}: anchor dropped.`);
  return true;
}

/** 3H: weigh anchor. The ship cannot answer the helm for 20 real seconds. */
export function weighAnchor(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || !ship.anchored || ship.weighAnchorRemainingRealSeconds !== undefined) return false;
  ship.weighAnchorRemainingRealSeconds = settings.manoeuvres.weighAnchorRealSeconds;
  ship.autoAnchor = false;
  ship.speedKnots = 0;
  ship.order = null;
  ship.route = null;
  pushNotice(world, playerId, `${ship.name}: weighing anchor (20 s).`);
  return true;
}

/** Remember one short message for a player. Older messages are dropped. */
function pushNotice(world: World, playerId: string, text: string): void {
  const queue = world.notices.get(playerId) ?? [];
  // A ship held against the coast can be blocked on many ticks; do not flood
  // the queue with the same warning.
  if (queue[queue.length - 1] === text) return;
  queue.push(text);
  // Keep a few recent lines so a battle-start notice is not evicted by the
  // damage and danger reports of the first seconds of the fight.
  while (queue.length > 5) queue.shift();
  world.notices.set(playerId, queue);
}

/** Take the next waiting message for a player, if there is one. */
export function takeNotice(world: World, playerId: string): string | null {
  const queue = world.notices.get(playerId);
  if (!queue || queue.length === 0) return null;

  const notice = queue.shift() ?? null;
  if (queue.length === 0) world.notices.delete(playerId);
  return notice;
}

function allShips(world: World): Array<{ ownerId: string; ship: Ship }> {
  const ships: Array<{ ownerId: string; ship: Ship }> = [];
  for (const [ownerId, fleet] of world.fleets) {
    for (const ship of fleet) ships.push({ ownerId, ship });
  }
  for (const [ownerId, fleet] of world.botFleets) {
    for (const ship of fleet) ships.push({ ownerId, ship });
  }
  for (const ship of world.npcShips) {
    if (!ship.abandoned && !ship.npcClaimed) ships.push({ ownerId: NPC_OWNER, ship });
  }
  for (const ship of world.abandonedShips) ships.push({ ownerId: "", ship });
  return ships;
}

function syncDamageCrew(ship: Ship): void {
  const capacities = damageCapacities(shipSpecFor(ship));
  ship.damage.crew = Math.max(0, Math.min(capacities.crew, ship.crew));
}

function removeSunkShips(world: World, sunkIds: Set<string>): void {
  if (sunkIds.size === 0) return;
  const owners = new Map<string, Ship[]>();
  for (const [ownerId, fleet] of world.fleets) owners.set(ownerId, fleet);
  for (const [ownerId, fleet] of world.botFleets) owners.set(ownerId, fleet);

  const flagshipLosses: Array<{ ownerId: string; ship: Ship; reason: EliminationReason }> = [];
  for (const [ownerId, fleet] of owners) {
    const kept: Ship[] = [];
    for (const ship of fleet) {
      if (!sunkIds.has(ship.id)) {
        kept.push(ship);
        continue;
      }
      const record = world.playerRecords.get(ownerId);
      const wasFlagship = ship.isFlagship === true && record !== undefined;
      if (record && !wasFlagship) {
        record.stats.shipsLost += 1;
        for (const by of creditForSink(world, ship, ownerId, record.navy)) {
          const credit = world.playerRecords.get(by);
          if (credit) credit.stats.shipsSunk += 1;
        }
      }
      if (record && wasFlagship) {
        flagshipLosses.push({
          ownerId,
          ship,
          reason: world.explodedShips.has(ship.id) ? "blewUp" : "sunk",
        });
      }
      if (ship.classId === "fireShip" && ship.fireShip?.ignited !== true) {
        pushNoticeOnce(world, ownerId, ship.id, "sunkBeforeIgnition",
          "Fire ship sunk before ignition");
      }
      if (ship.towedShipId || ship.towerShipId) {
        const tower = ship.towedShipId ? ship : shipEntry(world, ship.towerShipId ?? "")?.ship;
        const tow = ship.towerShipId ? ship : shipEntry(world, ship.towedShipId ?? "")?.ship;
        clearTow(tower, tow);
      }
      if (world.players.has(ownerId)) pushNotice(world, ownerId, `Ship sunk: ${ship.name}.`);
      const lastFight = [...world.recorder].reverse().find((event) =>
        event.kind === "shot" &&
        (event.data?.attacker === ship.id || event.data?.targetShipId === ship.id));
      recordWorldEvent(world, "sink",
        `${ship.classId} ${ship.navy} sank, ${Math.max(0, Math.round(ship.fullCrew - (ship.capturedCrew ?? 0)))} crew lost`,
        {
          audience: playersSeeingPoint(world, ship.x, ship.y, [ownerId]),
          data: {
            owner: ownerId,
            shipClass: ship.classId,
            navy: ship.navy,
            crewLost: Math.max(0, Math.round(ship.fullCrew - (ship.capturedCrew ?? 0))),
            fightId: String(lastFight?.data?.fightId ?? ""),
          },
        });
      if (!world.sinkingShips.some((entry) => entry.ship.id === ship.id)) {
        const nowMs = combatRealSeconds(world) * 1000;
        world.sinkingShips.push({ ship, ownerId, startedRealMs: nowMs, state: startSinking(nowMs) });
        pushCombatEvent(world, { kind: "sinking", x: ship.x, y: ship.y, shipId: ship.id });
      }
      for (const [shipId, engagement] of [...world.engagements]) {
        if (shipId === ship.id || engagement.targetShipId === ship.id) {
          clearEngagement(world, shipId);
        }
      }
      world.shipCommands.delete(ship.id);
      world.explodedShips.delete(ship.id);
    }
    if (world.fleets.has(ownerId)) {
      world.fleets.set(ownerId, kept);
      const alias = world.players.get(ownerId);
      if (alias && sunkIds.has(alias.id)) {
        if (kept[0]) world.players.set(ownerId, kept[0]);
        else world.players.delete(ownerId);
      }
      if (kept.length === 0 && world.players.has(ownerId)) {
        pushNotice(world, ownerId, "All your ships have been lost.");
      }
      syncPlayerFleets(world, ownerId);
    } else {
      if (kept.length > 0) world.botFleets.set(ownerId, kept);
      else world.botFleets.delete(ownerId);
    }
  }
  for (const loss of flagshipLosses) {
    handleFlagshipLoss(world, loss.ownerId, loss.ship, loss.reason);
  }
}

/** Resolve firing for every engagement in range. */
function resolveCombat(world: World): void {
  const now = combatRealSeconds(world);
  const nowMs = now * 1000;
  const sunk = new Set<string>();
  const plans: Array<{
    ownerId: string;
    shipId: string;
    targetShipId: string;
    objective: "capture" | "sink";
  }> = [...world.engagements.values()].map((engagement) => ({
    ownerId: engagement.ownerId,
    shipId: engagement.shipId,
    targetShipId: engagement.targetShipId,
    objective: engagement.objective,
  }));
  // A running ship may still fire any gun group that bears, including its
  // stern guns at a pursuer. It does not get a station-keeping order.
  if (settings.combat.fireWhileRunning) {
    for (const { ownerId, ship } of allShips(world)) {
      if (!ship.runState || ship.surrendered) continue;
      let nearest: Ship | null = null;
      let distance = 1;
      for (const { ship: other } of allShips(world)) {
        if (other.id === ship.id || other.navy === ship.navy || other.deliveryPortId || other.surrendered) continue;
        const current = Math.hypot(other.x - ship.x, other.y - ship.y);
        if (current < distance) {
          distance = current;
          nearest = other;
        }
      }
      if (nearest) {
        plans.push({ ownerId, shipId: ship.id, targetShipId: nearest.id, objective: "sink" });
      }
    }
  }
  for (const plan of plans) {
    const own = shipEntry(world, plan.shipId)?.ship;
    const targetEntry = shipEntry(world, plan.targetShipId);
    const target = targetEntry?.ship;
    if (!own || !target || own.surrendered || own.damage.hull <= 0 || target.damage.hull <= 0) {
      if (!target) clearEngagement(world, plan.shipId);
      continue;
    }
    // Only a live grapple stops these two firing at each other. A boarding
    // approach is still an ordinary sailing and firing ship.
    if (world.boardingFights.has(own.id) || world.boardingFights.has(target.id)) continue;
    const distance = Math.hypot(target.x - own.x, target.y - own.y);
    if (distance > 1) continue;
    if (now < own.reloadReadyRealSeconds) continue;
    if (own.stores.ammunition <= 0) continue;

    const ownResearch = shipResearchModifiers(own);
    const result = resolveFiring({
      spec: shipSpecFor(own),
      damage: target.damage,
      targetClass: target.classId,
      distanceKm: distance,
      targetBearingRad: bearingRad(own, target),
      headingRad: own.headingRad,
      ammunitionTonnes: own.stores.ammunition,
      objective: plan.objective,
      random: world.combatRandom,
      hitChanceMultiplier: ownResearch.hitChance,
      chainDamageMultiplier: ownResearch.chainGrape,
      grapeDamageMultiplier: ownResearch.chainGrape,
      grapeRangeKm: ownResearch.grapeRangeM / 1_000,
    });
    if (!result.fired) continue;
    const attackerRecord = world.playerRecords.get(plan.ownerId);
    if (attackerRecord) {
      attackerRecord.stats.shotsFired += result.gunsFired;
      attackerRecord.stats.shotsHit += result.hits;
      attackerRecord.stats.damageDealtPounds += result.pounds;
      attackerRecord.stats.crewKilled += result.damageByArea.crew ?? 0;
    }

    const firstOwnExchange = own.lastCombatRealMs === null;
    const firstTargetExchange = target.lastCombatRealMs === null;
    own.lastCombatRealMs = nowMs;
    target.lastCombatRealMs = nowMs;
    target.lastAttackerShipId = own.id;
    target.lastAttackedRealMs = nowMs;
    if (target.runState && !target.runState.enemies.includes(own.id)) {
      target.runState.enemies.push(own.id);
    }
    // Being aimed at is enough: a first broadside that misses still starts
    // the battle and still warns the target. Only the damage log needs a hit.
    if (firstOwnExchange) {
      pushNoticeOnce(world, plan.ownerId, own.id, "battle", "Battle begun.");
      recordWorldEvent(world, "battleStart",
        `${own.classId} ${own.navy} engaged ${target.classId} ${target.navy}`,
        {
          audience: playersSeeingPoint(world, target.x, target.y, [
            plan.ownerId,
            ...(targetEntry ? [targetEntry.ownerId] : []),
          ]),
          data: {
            fightId: `${own.id}>${target.id}`,
            myClass: own.classId,
            theirClass: target.classId,
          },
        });
    }
    if (targetEntry) {
      if (firstTargetExchange) {
        pushNoticeOnce(world, targetEntry.ownerId, target.id, "battle", "Battle begun.");
      }
      pushNoticeOnce(world, targetEntry.ownerId, target.id, "underFire", "Ship under fire.");
    }
    own.stores.ammunition = Math.max(0, own.stores.ammunition - result.ammunitionUsed);
    target.damage = result.damage;
    target.crew = target.damage.crew;
    own.reloadStartedRealSeconds = now;
    own.reloadReadyRealSeconds = now + reloadRealSeconds(
      shipSpecFor(own),
      crewPercent(own.damage, damageCapacities(shipSpecFor(own))),
    );

    recordWorldEvent(world, "shot",
      `${own.classId} fired ${result.gunsFired}, hit ${result.hits}, missed ${result.misses}`,
      {
        audience: playersSeeingPoint(world, target.x, target.y, [
          plan.ownerId,
          ...(targetEntry ? [targetEntry.ownerId] : []),
        ]),
        data: {
          fightId: `${own.id}>${target.id}`,
          attacker: plan.ownerId,
          attackerClass: own.classId,
          attackerNavy: own.navy,
          target: targetEntry?.ownerId ?? "npc",
          targetShipId: target.id,
          targetClass: target.classId,
          shots: result.gunsFired,
          hits: result.hits,
          misses: result.misses,
          reloadSeconds: Math.max(0, own.reloadReadyRealSeconds - now),
          hull: result.damageByArea.hull ?? 0,
          sails: result.damageByArea.sails ?? 0,
          masts: result.damageByArea.masts ?? 0,
          rudder: result.damageByArea.rudder ?? 0,
          guns: result.damageByArea.guns ?? 0,
          crew: result.damageByArea.crew ?? 0,
          pounds: result.pounds,
        },
      });
    const firstGroup = result.groups[0];
    pushCombatEvent(world, {
      kind: "fire",
      x: own.x,
      y: own.y,
      shipId: own.id,
      side: firstGroup?.mount === "broadside"
        ? firstGroup.side ?? undefined
        : firstGroup?.mount,
    });
    if (result.hits > 0) {
      noteDamageCredit(world, target, plan.ownerId, own.navy, nowMs);
      pushCombatEvent(world, { kind: "hit", x: target.x, y: target.y });
      // 3D: each landed hit may start a fire, or feed an existing one.
      for (let hit = 0; hit < result.hits; hit += 1) {
        const before = target.fire?.burning === true;
        target.fire = igniteFire(target.fire ?? { burning: false, strength: 0 }, world.combatRandom, settings.combat.fireIgniteChance);
        if (target.fire.burning && !before) {
          target.fireStartedByOwnerId = plan.ownerId;
          target.fireStartedByNavy = own.navy;
          pushCombatEvent(world, { kind: "fireStarted", x: target.x, y: target.y, shipId: target.id });
          if (targetEntry && world.players.has(targetEntry.ownerId)) pushNotice(world, targetEntry.ownerId, "Fire aboard");
        }
      }
      const summary = damageLogText(result.damageByArea);
      if (summary) {
        pushBattleLog(world, plan.ownerId, `Your ${own.name} hit ${target.name}: ${summary}.`);
        if (targetEntry) {
          pushBattleLog(world, targetEntry.ownerId, `${own.name} hit your ${target.name}: ${summary}.`);
        }
      }
      if (targetEntry && crewTooLow(target.damage, damageCapacities(shipSpecFor(target)))) {
        pushNoticeOnce(world, targetEntry.ownerId, target.id, "crewLow", "Crew too low.");
      }
    }
    if (result.misses > 0) {
      const angle = world.combatRandom() * Math.PI * 2;
      const offset = 0.03 + world.combatRandom() * 0.08;
      pushCombatEvent(world, {
        kind: "miss",
        x: target.x + Math.sin(angle) * offset,
        y: target.y - Math.cos(angle) * offset,
      });
      // 3D: a missed shot can strike the nearest friend behind the target.
      const nearby = world.spatial
        ? world.spatial.query(target.x, target.y, settings.combat.friendlyFireRangeM / 1000 + 0.02)
        : allShips(world).map(({ ownerId, ship }) => ({ ownerId, ship, x: ship.x, y: ship.y }));
      const friendlyCandidates = nearby
        .filter(({ ship }) => ship.id !== own.id)
        .filter(({ ownerId, ship }) => {
          const friend = isFriendlyShip(world, plan.ownerId, own.navy, ownerId, ship);
          return friend && Math.hypot(ship.x - target.x, ship.y - target.y) * 1000 <=
            settings.combat.friendlyFireRangeM;
        })
        .map(({ ownerId, ship }) => ({
          id: ship.id, ownerId, navy: ship.navy, x: ship.x, y: ship.y,
          friendly: true,
        }));
      if (friendlyCandidates.length > 0) {
        const hit = friendlyFireTarget({
          shooter: own,
          target,
          candidates: friendlyCandidates,
          random: world.combatRandom,
          addresseeOwnerId: plan.ownerId,
          addresseeNavy: own.navy,
        });
        if (hit) {
          const friendlyEntry = shipEntry(world, hit.id);
          const friendly = friendlyEntry?.ship;
          if (friendly) {
            const friendlyResearch = shipResearchModifiers(own);
            const friendlyResult = resolveFiring({
              spec: shipSpecFor(own),
              damage: friendly.damage,
              targetClass: friendly.classId,
              distanceKm: Math.hypot(friendly.x - own.x, friendly.y - own.y),
              targetBearingRad: bearingRad(own, friendly),
              headingRad: own.headingRad,
              ammunitionTonnes: own.stores.ammunition,
              objective: "sink",
              random: world.combatRandom,
              hitChanceMultiplier: friendlyResearch.hitChance,
              chainDamageMultiplier: friendlyResearch.chainGrape,
              grapeDamageMultiplier: friendlyResearch.chainGrape,
              grapeRangeKm: friendlyResearch.grapeRangeM / 1_000,
            });
            if (friendlyResult.fired) {
              own.stores.ammunition = Math.max(0, own.stores.ammunition - friendlyResult.ammunitionUsed);
              friendly.damage = friendlyResult.damage;
              friendly.crew = friendlyResult.damage.crew;
              const friendlyWasBurning = friendly.fire?.burning === true;
              friendly.fire = igniteFire(friendly.fire ?? { burning: false, strength: 0 }, world.combatRandom, settings.combat.fireIgniteChance);
              if (friendly.fire.burning && !friendlyWasBurning) {
                friendly.fireStartedByOwnerId = plan.ownerId;
                friendly.fireStartedByNavy = own.navy;
              }
              noteDamageCredit(world, friendly, plan.ownerId, own.navy, nowMs);
              pushCombatEvent(world, { kind: "friendlyFire", x: friendly.x, y: friendly.y, shipId: friendly.id });
              pushNotice(world, plan.ownerId, `Friendly fire! Your ${own.name} hit your ${friendly.name}`);
              if (friendlyEntry && world.players.has(friendlyEntry.ownerId)) {
                pushNotice(world, friendlyEntry.ownerId, `Friendly fire! ${own.name} hit your ${friendly.name}`);
              }
              pushBattleLog(world, plan.ownerId, `Friendly fire! Your ${own.name} hit your ${friendly.name}.`);
              if (friendlyResult.sunk) sunk.add(friendly.id);
            }
          }
        }
      }
    }
    if (own.stores.ammunition <= 0) {
      pushNoticeOnce(world, plan.ownerId, own.id, "noAmmo", "Out of ammunition.");
    }
    if (result.sunk) {
      sunk.add(target.id);
      const fightId = `${own.id}>${target.id}`;
      const started = [...world.recorder].reverse().find((event) =>
        event.kind === "battleStart" && event.data?.fightId === fightId);
      const durationMs = started ? Math.max(0, Date.now() - started.realMs) : 0;
      recordWorldEvent(world, "battleEnd",
        `${target.classId} sunk after ${result.hits} hits in ${(durationMs / 1000).toFixed(1)}s`,
        {
          audience: playersSeeingPoint(world, target.x, target.y, [
            plan.ownerId,
            ...(targetEntry ? [targetEntry.ownerId] : []),
          ]),
          data: { fightId, result: "sunk", durationMs, myClass: own.classId, theirClass: target.classId },
        });
      pushCombatEvent(world, { kind: "sunk", x: target.x, y: target.y, shipId: target.id });
      pushBattleLog(world, plan.ownerId, `Your ${own.name} sank the ${target.name}.`);
      if (targetEntry) pushBattleLog(world, targetEntry.ownerId, `The ${own.name} sank your ${target.name}.`);
    }
  }
  removeSunkShips(world, sunk);
}

/** Repairs and the slow hull loss of a drifting, material-less ship. */
function updateRepairs(world: World, dtGameSeconds: number): void {
  const nowMs = combatRealSeconds(world) * 1000;
  const gameHours = dtGameSeconds / 3600;
  if (gameHours <= 0) return;
  const sunk = new Set<string>();
  for (const { ship } of allShips(world)) {
    if (ship.deliveryPortId || ship.dockedPortId) continue;
    if (ship.damage.hull <= 0) {
      sunk.add(ship.id);
      continue;
    }
    syncDamageCrew(ship);
    const spec = shipSpecFor(ship);
    const capacities = shipStoreCapacities(spec);
    if (!isInCombat(ship.lastCombatRealMs, nowMs) && ship.repairEnabled && !ship.fire?.burning) {
      const result = repairShip(
        ship.damage,
        spec,
        ship.stores.repairMaterials,
        capacities.repairMaterials,
        gameHours,
      );
      ship.damage = result.damage;
      ship.stores.repairMaterials = result.materialsLeft;
      ship.crew = ship.damage.crew;
    }
    const performance = shipPerformance(spec, ship.damage);
    if (performance.effectiveSailPercent <= 0 && ship.stores.repairMaterials <= 0) {
      ship.damage = applyDriftingHullDamage(ship.damage, spec, gameHours);
      ship.crew = ship.damage.crew;
    }
    if (ship.damage.hull <= 0) sunk.add(ship.id);
  }
  removeSunkShips(world, sunk);
}

/** Port repair work, at four or six times the at-sea rate. */
function updatePortRepairs(world: World, dtGameSeconds: number): void {
  const gameHours = dtGameSeconds / 3600;
  if (gameHours <= 0) return;
  for (const { ship } of allShips(world)) {
    const job = ship.portRepair;
    if (!job) continue;
    const ownerId = portOwnerForShip(world, ship);
    const port = ship.dockedPortId ? world.ports.get(ship.dockedPortId) : null;
    if (!port || !world.players.has(ownerId) || !portUsableForBuying(world, port, ownerId)) {
      ship.portRepair = undefined;
      continue;
    }
    const spec = shipSpecFor(ship);
    const capacities = shipStoreCapacities(spec);
    const materials = job.mode === "stores" ? ship.stores.repairMaterials : job.materialsQuoted;
    const before = ship.damage;
    const result = repairShip(
      before,
      spec,
      materials,
      capacities.repairMaterials,
      gameHours * job.rateMultiplier,
    );
    ship.damage = result.damage;
    if (job.mode === "stores") ship.stores.repairMaterials = result.materialsLeft;
    ship.crew = ship.damage.crew;
    const pct = damagePercents(ship.damage, damageCapacities(spec));
    const complete = (["hull", "sails", "masts", "rudder", "guns"] as const)
      .every((area) => pct[area] >= 99.999);
    if (complete) {
      ship.portRepair = undefined;
      pushNotice(world, ownerId, `Repairs complete: ${ship.name}.`);
    } else if (job.mode === "stores" && ship.stores.repairMaterials <= 0) {
      ship.portRepair = undefined;
      pushNotice(world, ownerId, "Repair materials exhausted.");
    }
  }
}

function portOwnerForShip(world: World, ship: Ship): string {
  for (const [ownerId, fleet] of world.fleets) {
    if (fleet.includes(ship)) return ownerId;
  }
  return "";
}

/** Docking places at a port size. */
export function portCapacity(port: Pick<PlacedPort, "size">): number {
  return settings.ports.sizes[port.size].dockingCapacity;
}

/** Docked ships of every owner, including temporary bot ships. */
function dockedCount(world: World, portId: string): number {
  let count = 0;
  for (const { ship } of allShips(world)) {
    if (ship.dockedPortId === portId) count += 1;
  }
  return count;
}

function dockAt(
  world: World,
  ownerId: string,
  ship: Ship,
  port: PlacedPort,
): void {
  ship.x = port.anchorage.x;
  ship.y = port.anchorage.y;
  ship.order = null;
  ship.route = null;
  ship.speedKnots = 0;
  ship.anchored = false;
  ship.weighAnchorRemainingRealSeconds = undefined;
  ship.dockedPortId = port.id;
  ship.waitingPortId = null;
  ship.portOrderId = null;
  ship.arrived = true;
  if (world.players.has(ownerId)) pushNotice(world, ownerId, `Docked at ${port.name}.`);
}

function arriveAtPort(
  world: World,
  ownerId: string,
  ship: Ship,
  port: PlacedPort,
): void {
  if (dockedCount(world, port.id) < portCapacity(port)) {
    dockAt(world, ownerId, ship, port);
    return;
  }

  ship.order = null;
  ship.route = null;
  ship.speedKnots = 0;
  ship.portOrderId = null;
  ship.dockedPortId = null;
  ship.waitingPortId = port.id;
  ship.waitingSinceGameMs = world.gameMs;
  // Waiting for a docking place is the same held state as dropping anchor.
  ship.anchored = true;
  ship.speedKnots = 0;
  ship.arrived = true;
  if (world.players.has(ownerId)) pushNotice(world, ownerId, PORT_FULL_NOTICE);
}

/** Order a found port. Unfound or non-placed ports are refused. */
/** The port object used by the pure battle rules, with its anchorage. */
function battlePort(port: PlacedPort): PortBattlePort {
  return {
    id: port.id,
    name: port.name,
    size: port.size,
    npc: port.npc,
    x: port.anchorage.x,
    y: port.anchorage.y,
  };
}

/** Alliances and navy teams are later hooks; today a side is one player. */
function sameSide(_world: World, a: string, b: string): boolean {
  return a === b;
}

export function portBattleState(world: World, portId: string): PortBattle | null {
  return world.portBattles.get(portId) ?? null;
}

/**
 * Order one ship or a fleet to attack a port. The ship closes to the Draft
 * 600 m engage range and then stands and fires; the actual firing is in the
 * world step.
 */
export function attackPort(
  world: World,
  playerId: string,
  portId: unknown,
  shipId?: unknown,
  fromFleet = false,
): boolean {
  if (world.gameOver || typeof portId !== "string") return false;
  const port = world.ports.get(portId);
  const state = world.portBattles.get(portId);
  if (!port || !state) return false;
  const problem = portAttackProblem(battlePort(port), state, playerId, (a, b) => sameSide(world, a, b));
  if (problem) {
    pushNotice(world, playerId, problem);
    return false;
  }
  if (!world.charts.get(playerId)?.foundPorts.has(portId)) {
    pushNotice(world, playerId, "You have not found this port.");
    return false;
  }
  const ships = shipId === undefined
    ? shipsForOwner(world, playerId)
    : [shipForOrder(world, playerId, shipId)].filter((ship): ship is Ship => ship !== null);
  if (ships.length === 0) return false;
  let ordered = 0;
  for (const ship of ships) {
    if (ship.deliveryPortId || ship.surrendered || ship.damage.hull <= 0) continue;
    if (!fromFleet) {
      if (ship.runState) clearRun(ship);
      detachForDirectOrder(world, playerId, ship);
      clearEngagement(world, ship.id);
    }
    if (ship.dockedPortId && !undock(world, playerId, ship.id)) continue;
    const dx = ship.x - port.anchorage.x;
    const dy = ship.y - port.anchorage.y;
    const distance = Math.hypot(dx, dy);
    const stand = B_ENGAGE();
    const target = distance > stand
      ? {
          x: port.anchorage.x + (dx / distance) * stand,
          y: port.anchorage.y + (dy / distance) * stand,
        }
      : { x: ship.x, y: ship.y };
    world.portAttackTargets.set(ship.id, port.id);
    ship.fightingStyle = "standAndFire";
    ship.portOrderId = null;
    if (distance > stand) {
      installRoute(world, playerId, ship, target, "point", null);
    } else {
      ship.order = null;
      ship.arrived = true;
    }
    ordered += 1;
  }
  if (ordered > 0) pushNotice(world, playerId, `Attacking ${port.name}. The objective is to sink her defences.`);
  return ordered > 0;
}

function B_ENGAGE(): number {
  return settings.ports.battle.engageRangeKm;
}

/** Start the next fortification tier. The owner pays from the port's stock. */
export function buildPortFortification(world: World, playerId: string, portId: unknown): boolean {
  if (world.gameOver || typeof portId !== "string") return false;
  const port = world.ports.get(portId);
  const state = world.portBattles.get(portId);
  if (!port || !state) return false;
  if (port.npc) {
    pushNotice(world, playerId, "Neutral ground");
    return false;
  }
  if (state.ownerId !== playerId) {
    pushNotice(world, playerId, "You do not own this port.");
    return false;
  }
  const navy = navyForPlayer(world, playerId);
  const levels = navy ? researchStateForNavy(world, navy).levels : new Map<string, number>();
  const researchedTier = fortificationResearchTier(levels);
  const allowed = canBuildFortification(researchedTier, state.tier);
  const problem = startPortBuild(
    battlePort(port),
    state,
    playerId,
    world.gameMs,
    allowed,
    portModifiersFor(world, port.id).fortCost,
  );
  if (problem) {
    pushNotice(world, playerId, problem);
    return false;
  }
  pushNotice(world, playerId, `Building tier ${state.build?.toTier ?? state.tier + 1} at ${port.name}.`);
  return true;
}

/** Test/dev: set the nearest or named port's owner. */
export function setTestPortOwner(world: World, playerId: string, portId: unknown, owner: unknown): boolean {
  if (world.kind === "normal") return false;
  const port = typeof portId === "string" ? world.ports.get(portId) : null;
  const state = port ? world.portBattles.get(port.id) : null;
  if (!port || !state || port.npc) return false;
  if (owner === "me") state.ownerId = playerId;
  else if (owner === "nobody" || owner === null) state.ownerId = null;
  else if (typeof owner === "string") state.ownerId = owner;
  else return false;
  if (state.ownerId) {
    world.portOwners.set(port.id, state.ownerId);
    world.portIncomeNextGameMs.set(port.id, world.gameMs + portIncomeCycleGameMs());
  } else {
    world.portOwners.delete(port.id);
  }
  return true;
}

export function setTestPortHealth(world: World, portId: unknown, health: unknown): boolean {
  if (world.kind === "normal" || typeof portId !== "string" || typeof health !== "number") return false;
  const port = world.ports.get(portId);
  const state = world.portBattles.get(portId);
  if (!port || !state) return false;
  state.health = Math.max(0, Math.min(port.size === "L" ? 12_000 * 1.9 : 12_000, health));
  return true;
}

export function setTestPortTier(world: World, portId: unknown, tier: unknown): boolean {
  if (world.kind === "normal" || typeof portId !== "string" || typeof tier !== "number") return false;
  const port = world.ports.get(portId);
  const state = world.portBattles.get(portId);
  if (!port || !state) return false;
  state.tier = Math.max(0, Math.min(3, Math.floor(tier))) as 0 | 1 | 2 | 3;
  state.health = Math.min(state.health, port.size === "S" ? 2_000 : 12_000);
  return true;
}

export function finishTestPortBuild(world: World, portId: unknown): boolean {
  if (world.kind === "normal" || typeof portId !== "string") return false;
  const port = world.ports.get(portId);
  const state = world.portBattles.get(portId);
  if (!port || !state) return false;
  if (!state.build) {
    state.build = { toTier: (state.tier + 1) as 1 | 2 | 3, startedGameMs: world.gameMs, endsGameMs: world.gameMs };
  }
  return tickPortBuild(state, battlePort(port), world.gameMs);
}

export function fillTestPortStock(world: World, portId: unknown): boolean {
  if (world.kind === "normal" || typeof portId !== "string") return false;
  const state = world.portBattles.get(portId);
  if (!state) return false;
  state.stock = { timber: 10_000, repairMaterials: 10_000 };
  return true;
}

export function applyPortOrder(
  world: World,
  playerId: string,
  portId: unknown,
  shipId?: unknown,
  fromFleet = false,
  fromTradeRoute = false,
): boolean {
  if (world.gameOver || typeof portId !== "string") return false;
  const ship = shipForOrder(world, playerId, shipId);
  if (ship && !fromFleet && !fromTradeRoute) {
    cancelTradeRouteForShip(world, playerId, ship.id);
  }
  if (ship && !fromFleet) {
    if (ship.runState) clearRun(ship);
    detachForDirectOrder(world, playerId, ship);
    clearEngagement(world, ship.id);
  }
  const port = world.ports.get(portId);
  if (!ship || !port || ship.deliveryPortId) return false;
  if (!canShipSail(ship)) {
    pushNotice(world, playerId, "Needs crew.");
    return false;
  }
  if (!world.charts.get(playerId)?.foundPorts.has(portId)) return false;
  const battleState = world.portBattles.get(port.id);
  if (battleState && !port.npc &&
    !canDockAtPort(battleState, playerId, (a, b) => sameSide(world, a, b))) {
    pushNotice(world, playerId, "That port belongs to another captain.");
    return false;
  }
  if (ship.dockedPortId === port.id) return true;
  if (distanceKm(ship, port.anchorage) > settings.sailing.maxOrderDistanceKm) {
    return false;
  }
  if (ship.dockedPortId && !undock(world, playerId, ship.id)) return false;
  wakeAutoAnchor(world, playerId, ship);

  ship.waitingPortId = null;
  ship.waitingSinceGameMs = 0;
  ship.portOrderId = port.id;

  if (distanceKm(ship, port.anchorage) <= settings.sailing.arrivalRadiusKm) {
    ship.order = null;
    arriveAtPort(world, playerId, ship, port);
    return true;
  }

  ship.arrived = false;
  if (!installRoute(world, playerId, ship, port.anchorage, "port", port.id)) {
    ship.portOrderId = null;
    return false;
  }
  return true;
}

/** Free a docking place. The ship stays at the anchorage and may sail again. */
export function undock(world: World, playerId: string, shipId?: unknown): boolean {
  const ship = shipForOrder(world, playerId, shipId);
  const portId = ship?.dockedPortId;
  if (!ship || !portId) return false;
  const port = world.ports.get(portId);
  if ((ship.research?.dockUntilGameMs ?? 0) > world.gameMs) {
    pushNotice(world, playerId, "Fitting in progress: the ship must stay docked.");
    return false;
  }

  ship.dockedPortId = null;
  ship.speedKnots = 0;
  ship.anchored = false;
  ship.weighAnchorRemainingRealSeconds = undefined;
  ship.order = null;
  ship.route = null;
  ship.portOrderId = null;
  ship.waitingPortId = null;
  ship.arrived = true;
  startJourney(world, playerId, ship);
  pushNotice(world, playerId, port ? `Undocked from ${port.name}.` : "Undocked.");
  return true;
}

/** End one own journey; the trail is cleared and no X is left. */
export function endPlayerJourney(world: World, playerId: string, shipId: string): boolean {
  return stopJourney(world, playerId, shipId);
}

/** Clear every own trail without adding lost-ship marks. */
export function clearPlayerTrails(world: World, playerId: string): number {
  return stopAllJourneys(world, playerId);
}

/** The player's money. Unknown and fake owners have none. */
export function ownerMoney(world: World, playerId: string): number {
  return world.owners.get(playerId)?.money ?? 0;
}

/** The shared pool at a port. The first look starts it full. */
export function portCrewPool(world: World, port: PlacedPort): PortCrewPool {
  let pool = world.crewPools.get(port.id);
  if (!pool) {
    pool = { crew: settings.ports.sizes[port.size].crewPool, capacity: settings.ports.sizes[port.size].crewPool };
    world.crewPools.set(port.id, pool);
  }
  return pool;
}

/**
 * Whether this player may use the port's shipyard today.
 *
 * There are no port owners yet, so a normal room sells nothing. Test and dev
 * rooms treat every placed capturable port as usable. When ownership arrives,
 * `portOwners` is the single flag the rest of the game already reads.
 */
export function portUsableForBuying(
  world: World,
  port: PlacedPort,
  playerId: string,
): boolean {
  if (port.npc) return false;
  const owner = world.portOwners.get(port.id);
  if (owner) return owner === playerId || sameSide(world, owner, playerId);
  return world.kind !== "normal";
}

/**
 * Buy a ship. Money is taken immediately and the hull is delivered later at
 * the port, empty of crew. Returns the new ship, or null after a paper notice.
 */
export function buyShip(
  world: World,
  playerId: string,
  portId: unknown,
  classId: unknown,
  rawName: unknown,
): Ship | null {
  if (world.gameOver) return null;
  if (typeof portId !== "string" || typeof classId !== "string" || typeof rawName !== "string") {
    return null;
  }
  const port = world.ports.get(portId);
  const owner = world.owners.get(playerId);
  const fleet = world.fleets.get(playerId);
  if (!port || !owner || !fleet) return null;

  if (!world.charts.get(playerId)?.foundPorts.has(port.id)) {
    pushNotice(world, playerId, "You have not found this port.");
    return null;
  }
  if (port.npc) {
    pushNotice(world, playerId, "This port does not sell ships.");
    return null;
  }
  const navyResearch = researchStateForPlayer(world, playerId);
  const navyModifiers = navyResearch ? computeResearchModifiers(navyResearch.levels) : null;
  if (classId === "fireShip" && !(navyModifiers?.fireShipUnlocked ?? false)) {
    pushNotice(world, playerId, "Needs research: Fire ships");
    return null;
  }
  if (!portUsableForBuying(world, port, playerId)) {
    pushNotice(world, playerId, "You must own a port to buy ships here.");
    return null;
  }

  const basePrice = shipPrice(classId as DataShipClassId);
  if (basePrice === null) {
    pushNotice(world, playerId, "This port does not sell that ship.");
    return null;
  }
  const price = Math.ceil(
    basePrice *
    (navyModifiers?.port.shipPrice ?? 1) *
    (classId === "fireShip" ? (navyModifiers?.fireShipPrice ?? 1) : 1),
  );
  const portStockSize = port.size === "S" ? "small" : port.size === "M" ? "mid" : "large";
  if (price === null || !portSellsShip(portStockSize, classId as DataShipClassId)) {
    pushNotice(world, playerId, "This port does not sell that ship.");
    return null;
  }
  if (owner.money < price) {
    pushNotice(world, playerId, "Not enough money.");
    return null;
  }
  if (!canAddShip(fleet.length)) {
    pushNotice(world, playerId,
      `Over the ship limit (${fleet.length + 1} of ${settings.ships.maxShipsPerPlayer}): cannot buy ships.`);
    return null;
  }
  const name = cleanShipName(rawName);
  if (!name) {
    pushNotice(world, playerId, "That ship name cannot be used.");
    return null;
  }

  owner.money -= price;
  const ship = createShip(
    `ship-${world.nextShipId}`,
    classId as DataShipClassId,
    port.anchorage.x,
    port.anchorage.y,
    0,
    world.navy,
    name,
    0,
  );
  world.nextShipId += 1;
  ship.deliveryPortId = port.id;
  ship.deliveryReadyGameMs = world.gameMs + deliveryGameMs(world.kind, ship.classId);
  ship.research = {
    fitted: newShipUpgrades(researchStateForPlayer(world, playerId)?.levels ?? new Map()),
    dockUntilGameMs: 0,
  };
  fleet.push(ship);
  pushNotice(world, playerId, `Ship ordered: ${name}.`);
  return ship;
}

/**
 * Hire sailors from one port's shared pool into a docked ship.
 * The ship, pool and complement all have to cover the whole request.
 */
export function hireCrew(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
  requested: unknown,
): boolean {
  if (typeof portId !== "string" || typeof requested !== "number") return false;
  const count = Math.floor(requested);
  if (!Number.isInteger(count) || count <= 0) return false;

  const ship = shipForOrder(world, playerId, shipId);
  const port = world.ports.get(portId);
  const owner = world.owners.get(playerId);
  if (!ship || !port || !owner || ship.deliveryPortId) return false;
  if (ship.dockedPortId !== port.id) return false;
  if (!world.charts.get(playerId)?.foundPorts.has(port.id)) return false;

  const wanted = ship.crew + count;
  if (wanted > ship.fullCrew) {
    pushNotice(world, playerId, "That is more crew than the ship can carry.");
    return false;
  }

  const pool = portCrewPool(world, port);
  if (pool.crew < count) {
    pushNotice(world, playerId, "Not enough sailors at this port.");
    return false;
  }

  const cost = crewHireCost(count);
  if (owner.money < cost) {
    pushNotice(world, playerId, "Not enough money.");
    return false;
  }

  owner.money -= cost;
  pool.crew -= count;
  ship.crew = wanted;
  ship.damage.crew = ship.crew;
  pushNotice(world, playerId, `Hired ${count} sailors for ${cost} pieces of eight.`);
  return true;
}

/** The shared storage at one capturable port. It starts half full. */
export function portStorageFor(world: World, port: PlacedPort): GoodsAmounts {
  let storage = world.portStorage.get(port.id);
  if (!storage) {
    storage = initialPortStorage(port);
    world.portStorage.set(port.id, storage);
  }
  return storage;
}

/** The five resource amounts an NPC merchant has for sale. */
export function npcStockFor(world: World, port: PlacedPort): GoodsAmounts {
  let stock = world.npcStocks.get(port.id);
  if (!stock) {
    stock = initialNpcStock(port);
    world.npcStocks.set(port.id, stock);
  }
  return stock;
}

function localPrice(world: World, port: PlacedPort, good: GoodId): number {
  return postedPrice(good, port, world.priceState);
}

function tonnesText(tonnes: number): string {
  const rounded = Math.round(tonnes * 100) / 100;
  return `${rounded} t`;
}

function refreshStarving(ship: Ship): void {
  ship.starving = shipIsStarving(ship.stores, ship.crew);
}

/** Resolve the ship and port for an order, requiring a berth at that port. */
function shipDockedAt(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
): { ship: Ship; port: PlacedPort; owner: OwnerState } | null {
  if (typeof portId !== "string") return null;
  const ship = shipForOrder(world, playerId, shipId);
  const port = world.ports.get(portId);
  const owner = world.owners.get(playerId);
  if (!ship || !port || !owner || ship.deliveryPortId) return null;
  if (ship.dockedPortId !== port.id) return null;
  if (!world.charts.get(playerId)?.foundPorts.has(port.id)) return null;
  return { ship, port, owner };
}

/**
 * Buy a resource from an NPC merchant. Stock, money and the right ship store
 * all limit the trade; a partial purchase is allowed and reported.
 */
export function buyGoods(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
  rawGood: unknown,
  requested: unknown,
): boolean {
  const found = shipDockedAt(world, playerId, shipId, portId);
  if (!found) return false;
  const { ship, port, owner } = found;
  if (!isResourceId(rawGood)) return false;
  const good = rawGood;
  if (!port.npc) {
    pushNotice(world, playerId, "This port does not sell supplies.");
    return false;
  }
  if (typeof requested !== "number" || !Number.isFinite(requested)) return false;

  const stock = npcStockFor(world, port);
  const unitPrice = localPrice(world, port, good);
  const quote = quoteBuy({
    good,
    requested,
    stock: stock[good],
    money: owner.money,
    stores: ship.stores,
    capacities: shipStoreCapacities(shipSpecFor(ship)),
    unitPrice,
  });
  if (quote.amount <= 0) {
    if (quote.reason) pushNotice(world, playerId, quote.reason);
    return false;
  }

  stock[good] = Math.max(0, stock[good] - quote.amount);
  owner.money -= quote.total;
  const buyer = world.playerRecords.get(playerId);
  if (buyer) buyer.stats.moneySpent += quote.total;
  addGoodToStores(ship.stores, good, quote.amount);
  refreshStarving(ship);
  pushNotice(
    world,
    playerId,
    `Bought ${tonnesText(quote.amount)} of ${goodName(good)} for ${quote.total} pieces of eight.`,
  );
  return true;
}

/** Sell cargo at an NPC, or into a usable port's shared storage. */
export function sellGoods(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
  rawGood: unknown,
  requested: unknown,
): boolean {
  const found = shipDockedAt(world, playerId, shipId, portId);
  if (!found) return false;
  const { ship, port, owner } = found;
  if (!isCargoGoodId(rawGood) || typeof requested !== "number" || !Number.isFinite(requested)) {
    return false;
  }
  const good = rawGood;
  const usable = portUsableForBuying(world, port, playerId);
  if (!port.npc && !usable) {
    pushNotice(world, playerId, "You cannot trade at this port.");
    return false;
  }

  const storage = usable ? portStorageFor(world, port) : null;
  const portFree = storage
    ? Math.max(0, portStorageLimitFor(world, port) - totalGoods(storage))
    : null;
  const unitPrice = localPrice(world, port, good);
  const quote = quoteSell({
    good,
    requested,
    hold: goodAmount(ship.stores, good),
    unitPrice,
    portFreeSpace: portFree,
  });
  if (quote.amount <= 0) {
    if (quote.reason) pushNotice(world, playerId, quote.reason);
    return false;
  }

  removeGoodFromStores(ship.stores, good, quote.amount);
  if (storage) storage[good] += quote.amount;
  owner.money += quote.total;
  const seller = world.playerRecords.get(playerId);
  if (seller) seller.stats.moneyEarned += quote.total;
  pushNotice(
    world,
    playerId,
    `Sold ${tonnesText(quote.amount)} of ${goodName(good)} for ${quote.total} pieces of eight.`,
  );
  return true;
}

/** A route may use an NPC port, an owned port, or a test/dev port. */
export function portUsableForTradeRoute(world: World, port: PlacedPort, playerId: string): boolean {
  return port.npc || portUsableForBuying(world, port, playerId);
}

export function tradeRouteForShip(world: World, playerId: string, shipId: string): TradeRoute | null {
  const owner = world.owners.get(playerId);
  if (!owner) return null;
  for (const route of owner.tradeRoutes.values()) {
    if (route.shipId === shipId) return route;
  }
  return null;
}

function tradeRouteStatus(route: TradeRoute): TradeRouteSnapshot["status"] {
  if (route.pausedReason) return "paused";
  if (route.phase === "toB") return "outbound";
  if (route.cargoTonnes > 0) return "returning";
  return "loading";
}

export function tradeRouteSnapshotsFor(world: World, playerId: string): TradeRouteSnapshot[] {
  const owner = world.owners.get(playerId);
  if (!owner) return [];
  const rows: TradeRouteSnapshot[] = [];
  for (const route of owner.tradeRoutes.values()) {
    const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === route.shipId);
    if (!ship) continue;
    const a = world.ports.get(route.portA);
    const b = world.ports.get(route.portB);
    const limitGameMs = route.limitMinutes * 60_000 * settings.time.sailingTimeScale;
    const late = !route.pausedReason && world.gameMs - route.startedGameMs > limitGameMs;
    rows.push({
      id: route.id,
      shipId: route.shipId,
      shipName: ship.name,
      portA: route.portA,
      portB: route.portB,
      portAName: a?.name ?? route.portA,
      portBName: b?.name ?? route.portB,
      good: route.good,
      tonnes: route.tonnes,
      limitMinutes: route.limitMinutes,
      lastProfit: Number(route.lastProfit.toFixed(2)),
      status: late ? "late" : tradeRouteStatus(route),
      late,
      reason: route.pausedReason,
    });
  }
  return rows;
}

function portIncomeCycleGameMs(): number {
  return gameCycleMs(settings.ports.incomeCycleGameDays);
}

function routesEndingAt(world: World, portId: string, playerId: string): number {
  const owner = world.owners.get(playerId);
  if (!owner) return 0;
  let count = 0;
  for (const route of owner.tradeRoutes.values()) {
    if (route.portB === portId) count += 1;
  }
  return count;
}

/** One owned port's payment before the next cycle. NPC and unowned ports pay 0. */
export function portIncomeFor(world: World, port: PlacedPort, ownerId: string): number {
  if (port.npc) return 0;
  const battle = world.portBattles.get(port.id);
  if (!battle || battle.ownerId !== ownerId) return 0;
  const base = settings.ports.sizes[port.size].incomePer30Minutes;
  const routes = Math.min(settings.ports.incomeRouteCap, routesEndingAt(world, port.id, ownerId));
  const modifiers = portModifiersFor(world, port.id);
  const british = navyForPlayer(world, ownerId) === "British";
  const routeShare = british ? modifiers.routeShare : settings.ports.incomeRouteShare;
  const regional = british &&
    (port.region === "Greater Antilles" || port.region === "Lesser Antilles")
    ? modifiers.regionalIncome
    : 1;
  return Math.round(base * (1 + routes * routeShare) * modifiers.income * regional);
}

/** Pay every owned port that has reached its next three-game-day boundary. */
export function updatePortIncome(world: World, force = false): number {
  if (world.gameOver) return 0;
  const cycle = portIncomeCycleGameMs();
  const dueByOwner = new Map<string, { total: number; ports: number }>();
  for (const port of PLACED_PORTS) {
    if (port.npc) continue;
    const battle = world.portBattles.get(port.id);
    const ownerId = battle?.ownerId ?? null;
    if (!ownerId || !world.owners.has(ownerId)) continue;
    let next = world.portIncomeNextGameMs.get(port.id);
    if (next === undefined) {
      next = world.gameMs + cycle;
      world.portIncomeNextGameMs.set(port.id, next);
    }
    if (!force && world.gameMs < next) continue;
    const income = portIncomeFor(world, port, ownerId);
    if (income > 0) {
      const owner = world.owners.get(ownerId)!;
      owner.money += income;
      const total = dueByOwner.get(ownerId) ?? { total: 0, ports: 0 };
      total.total += income;
      total.ports += 1;
      dueByOwner.set(ownerId, total);
    }
    const advanced = force ? world.gameMs + cycle : next + cycle;
    world.portIncomeNextGameMs.set(port.id, advanced > world.gameMs ? advanced : world.gameMs + cycle);
  }
  for (const [ownerId, due] of dueByOwner) {
    pushNotice(world, ownerId, `Port income: ${due.total} pieces from ${due.ports} port${due.ports === 1 ? "" : "s"}.`);
  }
  let paid = 0;
  for (const due of dueByOwner.values()) paid += due.total;
  return paid;
}

export function portIncomeSnapshotFor(world: World, playerId: string): PortIncomeSnapshot | null {
  const rows: PortIncomeRow[] = [];
  let total = 0;
  let next = Number.POSITIVE_INFINITY;
  const cycle = portIncomeCycleGameMs();
  for (const port of PLACED_PORTS) {
    if (port.npc) continue;
    const battle = world.portBattles.get(port.id);
    if (battle?.ownerId !== playerId) continue;
    const income = portIncomeFor(world, port, playerId);
    const routes = routesEndingAt(world, port.id, playerId);
    rows.push({ id: port.id, name: port.name, size: port.size, income, routes });
    total += income;
    const scheduled = world.portIncomeNextGameMs.get(port.id) ?? world.gameMs + cycle;
    next = Math.min(next, scheduled);
  }
  if (rows.length === 0) return null;
  if (!Number.isFinite(next)) next = world.gameMs + cycle;
  const remainingMs = Math.max(0, next - world.gameMs);
  return {
    total,
    nextGameMs: Math.round(next),
    nextGameDays: Number((remainingMs / gameCycleMs(1)).toFixed(2)),
    nextRealMinutes: Number((remainingMs / 1000 /
      (settings.time.sailingTimeScale * 60)).toFixed(2)),
    ports: rows,
  };
}

/** Create or replace the one route run by a trade-class ship. */
export function setTradeRoute(
  world: World,
  playerId: string,
  raw: {
    id?: unknown;
    ship?: unknown;
    portA?: unknown;
    portB?: unknown;
    good?: unknown;
    tonnes?: unknown;
    minutes?: unknown;
  },
): TradeRoute | null {
  const owner = world.owners.get(playerId);
  if (!owner) return null;
  if (typeof raw.ship !== "string" || typeof raw.portA !== "string" ||
    typeof raw.portB !== "string" || !isCargoGoodId(raw.good)) {
    pushNotice(world, playerId, "Pick a trade ship, two ports and a cargo.");
    return null;
  }
  if (typeof raw.tonnes !== "number" || !Number.isFinite(raw.tonnes) || raw.tonnes <= 0) {
    pushNotice(world, playerId, "Choose how many tonnes to carry.");
    return null;
  }
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === raw.ship);
  if (!ship || ship.deliveryPortId) {
    pushNotice(world, playerId, "That ship cannot run a trade route.");
    return null;
  }
  if (ship.classId !== "trade") {
    pushNotice(world, playerId, "Only a trade ship can run a trade route.");
    return null;
  }
  if (raw.portA === raw.portB) {
    pushNotice(world, playerId, "Pick two different ports.");
    return null;
  }
  const chart = world.charts.get(playerId);
  const portA = world.ports.get(raw.portA);
  const portB = world.ports.get(raw.portB);
  if (!portA || !portB || !chart?.foundPorts.has(portA.id) || !chart.foundPorts.has(portB.id)) {
    pushNotice(world, playerId, "Both ports must be on your chart.");
    return null;
  }
  if (!portUsableForTradeRoute(world, portA, playerId) ||
    !portUsableForTradeRoute(world, portB, playerId)) {
    pushNotice(world, playerId, "Both ports must be usable by you.");
    return null;
  }
  const limits = settings.trade;
  const minutes = typeof raw.minutes === "number" && Number.isFinite(raw.minutes)
    ? Math.max(1, Math.min(limits.routeMaxLimitMinutes, raw.minutes))
    : limits.routeDefaultLimitMinutes;
  const capacity = shipStoreCapacities(shipSpecFor(ship)).cargo;
  let tonnes = Math.min(raw.tonnes, capacity);
  if (raw.good === "silver") tonnes = Math.min(tonnes, capacity * limits.routeSilverShare);
  if (tonnes <= 0) {
    pushNotice(world, playerId, "There is no room for that cargo.");
    return null;
  }
  detachForDirectOrder(world, playerId, ship);
  ship.stance = "avoid";
  const existing = tradeRouteForShip(world, playerId, ship.id);
  const editId = typeof raw.id === "string" ? raw.id : null;
  if (existing && existing.id !== editId) {
    pushNotice(world, playerId, "That ship already has a trade route.");
    return null;
  }
  const route: TradeRoute = existing ?? {
    id: `route-${playerId}-${owner.nextTradeRouteId ?? 1}`,
    shipId: ship.id,
    portA: portA.id,
    portB: portB.id,
    good: raw.good,
    tonnes,
    limitMinutes: minutes,
    phase: "toA",
    startedGameMs: world.gameMs,
    lateNotified: false,
    lastProfit: 0,
    cargoTonnes: 0,
    cargoCost: 0,
    pausedReason: null,
  };
  if (!existing) owner.nextTradeRouteId = (owner.nextTradeRouteId ?? 1) + 1;
  route.portA = portA.id;
  route.portB = portB.id;
  route.good = raw.good;
  route.tonnes = tonnes;
  route.limitMinutes = minutes;
  route.pausedReason = null;
  route.lateNotified = false;
  owner.tradeRoutes.set(route.id, route);
  if (ship.dockedPortId === portB.id) route.phase = "toB";
  if (ship.dockedPortId !== portA.id && ship.dockedPortId !== portB.id) route.phase = "toA";
  pushNotice(world, playerId, existing
    ? `${ship.name}: trade route updated.`
    : `${ship.name}: trade route started.`);
  return route;
}

export function cancelTradeRoute(world: World, playerId: string, routeId: unknown): boolean {
  const owner = world.owners.get(playerId);
  if (!owner || typeof routeId !== "string") return false;
  const route = owner.tradeRoutes.get(routeId);
  if (!route) return false;
  owner.tradeRoutes.delete(routeId);
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === route.shipId);
  if (ship) {
    ship.order = null;
    ship.route = null;
    ship.portOrderId = null;
    pushNotice(world, playerId, `${ship.name}: trade route cancelled. Cargo kept.`);
  }
  return true;
}

/** Direct orders cancel a route only after the client's confirmation. */
export function cancelTradeRouteForShip(world: World, playerId: string, shipId: string): boolean {
  const route = tradeRouteForShip(world, playerId, shipId);
  return route ? cancelTradeRoute(world, playerId, route.id) : false;
}

function routeLoad(
  world: World,
  playerId: string,
  ship: Ship,
  route: TradeRoute,
  port: PlacedPort,
): void {
  if (route.cargoTonnes > 0) return;
  const capacity = shipStoreCapacities(shipSpecFor(ship)).cargo;
  const wanted = route.good === "silver"
    ? Math.min(route.tonnes, capacity * settings.trade.routeSilverShare)
    : route.tonnes;
  const beforeMoney = world.owners.get(playerId)?.money ?? 0;
  const before = goodAmount(ship.stores, route.good);
  if (port.npc) {
    buyGoods(world, playerId, ship.id, port.id, route.good, wanted);
  } else {
    transferGoods(world, playerId, ship.id, port.id, route.good, wanted, "load");
  }
  const loaded = Math.max(0, goodAmount(ship.stores, route.good) - before);
  if (loaded <= 0) {
    route.pausedReason = `Waiting for ${goodName(route.good)} at ${port.name}.`;
    return;
  }
  route.pausedReason = null;
  route.cargoTonnes = loaded;
  const afterMoney = world.owners.get(playerId)?.money ?? 0;
  route.cargoCost = Math.max(0, beforeMoney - afterMoney);
  route.startedGameMs = world.gameMs;
  route.lateNotified = false;
}

function routeSell(world: World, playerId: string, ship: Ship, route: TradeRoute, port: PlacedPort): void {
  if (route.cargoTonnes <= 0) return;
  const beforeMoney = world.owners.get(playerId)?.money ?? 0;
  const before = goodAmount(ship.stores, route.good);
  sellGoods(world, playerId, ship.id, port.id, route.good, before);
  const sold = Math.max(0, before - goodAmount(ship.stores, route.good));
  if (sold <= 0) {
    route.pausedReason = `Cannot sell ${goodName(route.good)} at ${port.name} for now.`;
    return;
  }
  const afterMoney = world.owners.get(playerId)?.money ?? 0;
  const revenue = Math.max(0, afterMoney - beforeMoney);
  const cost = route.cargoTonnes > 0 ? route.cargoCost * (sold / route.cargoTonnes) : 0;
  route.lastProfit = revenue - cost;
  route.cargoTonnes = Math.max(0, route.cargoTonnes - sold);
  route.cargoCost = Math.max(0, route.cargoCost - cost);
  route.pausedReason = null;
  pushNotice(world, playerId, `${ship.name}: trip profit ${Math.round(route.lastProfit)} pieces of eight.`);
}

/** Run every owned route once per world step. */
export function updateTradeRoutes(world: World): void {
  if (world.gameOver) return;
  for (const [playerId, owner] of world.owners) {
    if (owner.tradeRoutes.size === 0) continue;
    const ships = shipsForOwner(world, playerId);
    for (const route of [...owner.tradeRoutes.values()]) {
      const ship = ships.find((candidate) => candidate.id === route.shipId);
      if (!ship) {
        owner.tradeRoutes.delete(route.id);
        continue;
      }
      const portA = world.ports.get(route.portA);
      const portB = world.ports.get(route.portB);
      const chart = world.charts.get(playerId);
      if (!portA || !portB || !chart?.foundPorts.has(portA.id) || !chart.foundPorts.has(portB.id) ||
        !portUsableForTradeRoute(world, portA, playerId) ||
        !portUsableForTradeRoute(world, portB, playerId)) {
        owner.tradeRoutes.delete(route.id);
        const nearest = nearestOwnPort(world, playerId, ship);
        if (nearest) applyPortOrder(world, playerId, nearest.id, ship.id, false, true);
        pushNotice(world, playerId, `${ship.name}: route cancelled; a port is no longer usable. Cargo kept.`);
        continue;
      }

      const days = provisionsDaysLeft(
        ship.stores.provisions,
        ship.crew,
        world.hungerMultiplier,
        shipResearchModifiers(ship).supplies,
      );
      if (ship.crew <= 0 || days <= 0) {
        route.pausedReason = ship.crew <= 0 ? "No crew to sail." : "No supplies to sail.";
        ship.order = null;
        ship.route = null;
        ship.portOrderId = null;
        continue;
      }
      if (route.pausedReason) route.pausedReason = null;

      const limitGameMs = route.limitMinutes * 60_000 * settings.time.sailingTimeScale;
      if (!route.lateNotified && world.gameMs - route.startedGameMs > limitGameMs) {
        route.lateNotified = true;
        pushNotice(world, playerId, `${ship.name}: the trade trip is running late.`);
      }

      if (route.phase === "toA") {
        if (ship.dockedPortId === portA.id) {
          routeSell(world, playerId, ship, route, portA);
          if (route.pausedReason) continue;
          routeLoad(world, playerId, ship, route, portA);
          if (route.pausedReason) continue;
          route.phase = "toB";
          applyPortOrder(world, playerId, portB.id, ship.id, false, true);
          continue;
        }
        if (ship.dockedPortId === portB.id) {
          routeSell(world, playerId, ship, route, portB);
          if (route.pausedReason) continue;
          routeLoad(world, playerId, ship, route, portB);
          if (route.pausedReason) continue;
        }
        applyPortOrder(world, playerId, portA.id, ship.id, false, true);
        continue;
      }

      if (ship.dockedPortId === portB.id) {
        routeSell(world, playerId, ship, route, portB);
        if (route.pausedReason) continue;
        routeLoad(world, playerId, ship, route, portB);
        if (route.pausedReason) continue;
        route.phase = "toA";
        applyPortOrder(world, playerId, portA.id, ship.id, false, true);
        continue;
      }
      if (ship.dockedPortId === portA.id && route.cargoTonnes <= 0) {
        routeLoad(world, playerId, ship, route, portA);
        if (route.pausedReason) continue;
      }
      applyPortOrder(world, playerId, portB.id, ship.id, false, true);
    }
  }
}

/** Load from a usable port's storage, or unload into it. This is free. */
export function transferGoods(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
  rawGood: unknown,
  requested: unknown,
  direction: TransferDirection,
): boolean {
  const found = shipDockedAt(world, playerId, shipId, portId);
  if (!found) return false;
  const { ship, port } = found;
  if (!isGoodId(rawGood) || typeof requested !== "number" || !Number.isFinite(requested)) {
    return false;
  }
  if (direction !== "load" && direction !== "unload") return false;
  if (!portUsableForBuying(world, port, playerId)) {
    pushNotice(world, playerId, "You cannot use this port's storage.");
    return false;
  }
  const good = rawGood;
  const storage = portStorageFor(world, port);
  const capacities = shipStoreCapacities(shipSpecFor(ship));
  const portFree = Math.max(0, portStorageLimitFor(world, port) - totalGoods(storage));
  const quote = quoteTransfer({
    direction,
    good,
    requested,
    shipAmount: goodAmount(ship.stores, good),
    portAmount: storage[good],
    shipFree: freeSpaceForGood(ship.stores, capacities, good),
    portFree,
  });
  if (quote.amount <= 0) {
    if (quote.reason) pushNotice(world, playerId, quote.reason);
    return false;
  }

  if (direction === "load") {
    storage[good] = Math.max(0, storage[good] - quote.amount);
    addGoodToStores(ship.stores, good, quote.amount);
  } else {
    removeGoodFromStores(ship.stores, good, quote.amount);
    storage[good] += quote.amount;
  }
  refreshStarving(ship);
  pushNotice(
    world,
    playerId,
    `${direction === "load" ? "Loaded" : "Unloaded"} ${tonnesText(quote.amount)} of ${goodName(good)}.`,
  );
  return true;
}

/**
 * Fill provisions, repair materials and ammunition from the docked port. NPC
 * ports sell them at posted prices; usable ports give them from storage. The
 * summary says what moved and, at an NPC, what it cost.
 */
export function resupplyShip(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
): boolean {
  const found = shipDockedAt(world, playerId, shipId, portId);
  if (!found) return false;
  const { ship, port, owner } = found;
  const usable = portUsableForBuying(world, port, playerId);
  if (!port.npc && !usable) {
    pushNotice(world, playerId, "You cannot resupply at this port.");
    return false;
  }

  const capacities = shipStoreCapacities(shipSpecFor(ship));
  const stock = npcStockFor(world, port);
  const storage = usable ? portStorageFor(world, port) : null;
  const taken: string[] = [];
  let cost = 0;

  for (const good of ["provisions", "repairMaterials", "ammunition"] as const) {
    const cap = capacities[good];
    const needed = Math.max(0, cap - goodAmount(ship.stores, good));
    if (needed <= 0) continue;
    if (port.npc) {
      const quote = quoteBuy({
        good,
        requested: needed,
        stock: stock[good],
        money: owner.money,
        stores: ship.stores,
        capacities,
        unitPrice: localPrice(world, port, good),
      });
      if (quote.amount <= 0) continue;
      stock[good] -= quote.amount;
      owner.money -= quote.total;
      addGoodToStores(ship.stores, good, quote.amount);
      cost += quote.total;
      taken.push(`${tonnesText(quote.amount)} ${goodName(good).toLowerCase()}`);
    } else if (storage) {
      const amount = Math.min(needed, storage[good]);
      if (amount <= 0) continue;
      storage[good] -= amount;
      addGoodToStores(ship.stores, good, amount);
      taken.push(`${tonnesText(amount)} ${goodName(good).toLowerCase()}`);
    }
  }

  refreshStarving(ship);
  if (taken.length === 0) {
    pushNotice(world, playerId, "No supplies available.");
    return false;
  }
  const costText = cost > 0 ? ` for ${cost} pieces of eight` : " free";
  pushNotice(world, playerId, `Resupplied: ${taken.join(", ")}${costText}.`);
  return true;
}

/**
 * Start a port repair. NPC ports never repair ships. "stores" uses the ship's
 * own repair materials at four times the at-sea rate; "pay" charges twice the
 * materials' posted value and works at six times the rate without touching
 * the stock. The quote is for the full missing work.
 */
export function repairAtPort(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
  rawMode: unknown,
): boolean {
  if (rawMode !== "stores" && rawMode !== "pay") return false;
  const found = shipDockedAt(world, playerId, shipId, portId);
  if (!found) return false;
  const { ship, port, owner } = found;
  if (port.npc) {
    pushNotice(world, playerId, "Neutral ports do not repair ships.");
    return false;
  }
  if (!portUsableForBuying(world, port, playerId)) {
    pushNotice(world, playerId, "You cannot repair ships at this port.");
    return false;
  }
  const capacities = shipStoreCapacities(shipSpecFor(ship));
  const baseQuote = portRepairQuote(
    ship.damage,
    shipSpecFor(ship),
    capacities.repairMaterials,
    localPrice(world, port, "repairMaterials"),
    rawMode,
  );
  const repairModifiers = portModifiersFor(world, port.id);
  const quote = {
    ...baseQuote,
    money: Math.ceil(baseQuote.money * repairModifiers.repairCost),
    rateMultiplier: baseQuote.rateMultiplier * repairModifiers.repairSpeed,
  };
  if (quote.materialsTonnes < 0.001) {
    pushNotice(world, playerId, "This ship needs no repairs.");
    return false;
  }
  if (rawMode === "stores" && ship.stores.repairMaterials < 0.001) {
    pushNotice(world, playerId, "No repair materials aboard.");
    return false;
  }
  if (rawMode === "pay" && owner.money < quote.money) {
    pushNotice(world, playerId, "Not enough money.");
    return false;
  }
  if (rawMode === "pay") {
    owner.money -= quote.money;
    const payer = world.playerRecords.get(playerId);
    if (payer) payer.stats.moneySpent += quote.money;
  }
  ship.portRepair = {
    mode: rawMode,
    rateMultiplier: quote.rateMultiplier,
    materialsQuoted: quote.materialsTonnes,
    moneyQuoted: quote.money,
  };
  pushNotice(
    world,
    playerId,
    rawMode === "stores"
      ? `Repair started with ${quote.materialsTonnes.toFixed(1)} t of materials.`
      : `Repair started for ${quote.money} pieces of eight.`,
  );
  return true;
}

/** One production cycle for every port and NPC merchant in the room. */
function runProductionCycle(world: World): void {
  for (const port of PLACED_PORTS) {
    if (port.npc) {
      refillNpcStock(npcStockFor(world, port), port);
    } else {
      const portNavy = world.portBattles.get(port.id)?.ownerId
        ? navyForPlayer(world, world.portBattles.get(port.id)!.ownerId!)
        : null;
      const outputLevels = portNavy ? researchStateForNavy(world, portNavy).levels : new Map<string, number>();
      const output = portProduction(port);
      const multiplier = portOutputMultiplier(port, outputLevels);
      if (multiplier !== 1) {
        for (const good of Object.keys(output) as GoodId[]) output[good] *= multiplier;
      }
      addLimitedProduction(
        portStorageFor(world, port),
        portStorageLimitFor(world, port),
        output,
      );
    }
  }
}

/** Advance production and price shifts to the new game time. */
function updatePortEconomy(world: World): void {
  const productionEvery = gameCycleMs(settings.trade.production.cycleGameDays);
  while (world.gameMs >= world.nextProductionGameMs) {
    runProductionCycle(world);
    world.nextProductionGameMs += productionEvery;
  }

  const pricesEvery = gameCycleMs(settings.trade.pricesCycle.shiftGameDays);
  while (world.gameMs >= world.nextPriceShiftGameMs) {
    world.priceState = shiftPrices(world.priceState, PLACED_PORTS);
    world.nextPriceShiftGameMs += pricesEvery;
  }
}

/** Consume human crews' provisions. Bots keep their full larder untouched. */
function updateHunger(world: World, dtGameSeconds: number): void {
  const gameDays = dtGameSeconds /
    (settings.time.hoursPerDay * 60 * 60);
  if (!(gameDays > 0)) return;

  for (const [ownerId, fleet] of world.fleets) {
    for (const ship of fleet) {
      if (ship.crew <= 0) {
        ship.starving = false;
        continue;
      }
      const wasStarving = ship.starving;
      const result = advanceProvisions(
        ship.stores.provisions,
        ship.crew,
        gameDays,
        world.hungerMultiplier,
        shipResearchModifiers(ship).supplies,
      );
      ship.stores.provisions = result.provisions;
      ship.crew = result.crew;
      ship.damage.crew = ship.crew;
      ship.starving = result.starving && ship.crew > 0;
      if (ship.starving && !wasStarving) {
        pushNotice(world, ownerId, "Starving: no provisions left.");
      }
    }
  }
}

/** Refill every pool that has been used, from real time while occupied. */
function updateCrewPools(world: World, dtGameSeconds: number): void {
  const realSeconds = dtGameSeconds / settings.time.sailingTimeScale;
  if (!(realSeconds > 0)) return;
  for (const pool of world.crewPools.values()) {
    pool.crew = refillCrewPool(pool.crew, pool.capacity, realSeconds);
  }
}

/** Finish any delivery whose game-time moment has arrived. */
function deliverReadyShips(world: World): void {
  for (const [ownerId, fleet] of world.fleets) {
    for (const ship of fleet) {
      if (!ship.deliveryPortId || ship.deliveryReadyGameMs > world.gameMs) continue;
      const port = world.ports.get(ship.deliveryPortId);
      ship.deliveryPortId = null;
      ship.deliveryReadyGameMs = 0;
      if (!port) continue;

      ship.x = port.anchorage.x;
      ship.y = port.anchorage.y;
      ship.headingRad = 0;
      ship.speedKnots = 0;
      ship.order = null;
      ship.route = null;
      pushNotice(world, ownerId, `Ship delivered: ${ship.name} at ${port.name}.`);
      arriveAtPort(world, ownerId, ship, port);
    }
  }
}

/** Dock an arriving port order, or clear the order if it ended at a coast. */
function finishPortOrder(world: World, ownerId: string, ship: Ship): void {
  if (!ship.portOrderId || ship.order) return;
  const port = world.ports.get(ship.portOrderId);
  ship.portOrderId = null;
  if (!port || !ship.arrived) return;
  if (distanceKm(ship, port.anchorage) > settings.sailing.arrivalRadiusKm + 0.1) return;
  arriveAtPort(world, ownerId, ship, port);
}

/** Retry waiting ships oldest first, once per configured retry interval. */
function tryWaitingShips(world: World): void {
  const waitingPortIds = new Set<string>();
  for (const { ship } of allShips(world)) {
    if (ship.waitingPortId) waitingPortIds.add(ship.waitingPortId);
  }

  for (const portId of waitingPortIds) {
    const port = world.ports.get(portId);
    if (!port) continue;
    let free = portCapacity(port) - dockedCount(world, portId);
    if (free <= 0) continue;

    const waiting = allShips(world)
      .filter(({ ship }) => ship.waitingPortId === portId)
      .sort((a, b) =>
        a.ship.waitingSinceGameMs - b.ship.waitingSinceGameMs ||
        (a.ship.id < b.ship.id ? -1 : a.ship.id > b.ship.id ? 1 : 0),
      );

    for (const { ownerId, ship } of waiting) {
      const retryAfterMs =
        settings.ports.dockingRetrySeconds * settings.time.sailingTimeScale * 1_000;
      if (world.gameMs - ship.waitingSinceGameMs < retryAfterMs) {
        continue;
      }
      if (free <= 0) break;
      dockAt(world, ownerId, ship, port);
      free -= 1;
    }
  }
}

/** Where this tick's segment first leaves the chart, as a 0..1 fraction. */
function borderFraction(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): number | null {
  if (fromX < 0 || fromX > MAP_WIDTH_KM || fromY < 0 || fromY > MAP_HEIGHT_KM) {
    return 0;
  }

  const dx = toX - fromX;
  const dy = toY - fromY;
  let first: number | null = null;

  const consider = (t: number): void => {
    if (t > 0 && t <= 1 && (first === null || t < first)) first = t;
  };

  if (dx < 0) consider((0 - fromX) / dx);
  else if (dx > 0) consider((MAP_WIDTH_KM - fromX) / dx);
  if (dy < 0) consider((0 - fromY) / dy);
  else if (dy > 0) consider((MAP_HEIGHT_KM - fromY) / dy);

  return first;
}

/** True when every probe direction around a point is open water. */
function hasOffshoreClearance(x: number, y: number, radiusKm: number): boolean {
  if (isLandAt(x, y) || !isInsideMapFrame(x, y)) return false;

  const rays = settings.coast.offshoreProbeRays;
  for (let ray = 0; ray < rays; ray += 1) {
    const angle = (ray / rays) * Math.PI * 2;
    const probeX = x + Math.sin(angle) * radiusKm;
    const probeY = y - Math.cos(angle) * radiusKm;
    if (isLandAt(probeX, probeY)) return false;
  }
  return true;
}

/**
 * Find a water point about one kilometre from the coast. Walking back along
 * the incoming track normally finds open water; a ring of probes handles
 * narrow bays where simply reversing would still leave the ship too close.
 */
function offshorePoint(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  boundaryFraction: number,
): { x: number; y: number } {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const length = Math.hypot(dx, dy);
  const clearance = settings.coast.offshoreClearanceKm;
  const boundaryX = fromX + dx * boundaryFraction;
  const boundaryY = fromY + dy * boundaryFraction;

  if (length > 1e-9) {
    const backX = -dx / length;
    const backY = -dy / length;
    const maxBack = clearance + settings.coast.offshoreProbeKm;
    for (let back = 0.25; back <= maxBack; back += settings.coast.pathSampleKm) {
      const x = boundaryX + backX * back;
      const y = boundaryY + backY * back;
      if (hasOffshoreClearance(x, y, clearance)) return { x, y };
    }
  }

  // A tight bay may need a side step rather than a retreat along the track.
  for (let ring = 1; ring <= 3; ring += 1) {
    const radius = clearance * ring;
    for (let ray = 0; ray < settings.coast.offshoreProbeRays; ray += 1) {
      const angle = (ray / settings.coast.offshoreProbeRays) * Math.PI * 2;
      const x = boundaryX + Math.sin(angle) * radius;
      const y = boundaryY - Math.cos(angle) * radius;
      if (hasOffshoreClearance(x, y, clearance)) return { x, y };
    }
  }

  // Last resort: the point before the collision, if it is still water.
  if (!isLandAt(fromX, fromY) && isInsideMapFrame(fromX, fromY)) {
    return { x: fromX, y: fromY };
  }
  return { x: boundaryX, y: boundaryY };
}

/** Stop a ship at a fraction along this tick's movement and warn its player. */
function haltAt(
  world: World,
  playerId: string,
  ship: Ship,
  fromX: number,
  fromY: number,
  dx: number,
  dy: number,
  lengthKm: number,
  fraction: number,
  notice: string,
): void {
  if (notice === COAST_NOTICE) {
    const safe = offshorePoint(fromX, fromY, fromX + dx, fromY + dy, fraction);
    ship.x = safe.x;
    ship.y = safe.y;
  } else {
    // Keep a small margin inside the chart edge.
    const margin = settings.coast.stopMarginKm / Math.max(lengthKm, 1e-9);
    const safe = Math.max(0, Math.min(1, fraction - margin));
    ship.x = fromX + dx * safe;
    ship.y = fromY + dy * safe;
  }

  ship.speedKnots = 0;
  ship.arrived = false;

  // A short seaward order may simply need a few ticks to turn away from the
  // shore. Keep that order alive; an order whose straight path crosses land,
  // or that goes past the chart, still ends at the coast.
  if (ship.route) {
    // A routed ship that hits the coast stops at the coast. Re-planning the
    // same look-ahead point every tick would otherwise leave it pinned there.
    ship.order = null;
    ship.route = null;
  } else if (!orderHasClearWaterPath(ship)) {
    ship.order = null;
  }
  // The held escape heading may itself have run into a headland. Pick a fresh
  // one at the new safe position next tick.
  ship.coastEscapeHeadingRad = null;

  // Fake players have no socket and need no paper notices.
  if (world.players.has(playerId)) pushNotice(world, playerId, notice);
}

/** True when the straight water route from the ship to its order is clear. */
function orderHasClearWaterPath(ship: Ship): boolean {
  const order = ship.order;
  if (!order) return false;
  if (!isInsideMapFrame(order.x, order.y) || isLandAt(order.x, order.y)) return false;

  const dx = order.x - ship.x;
  const dy = order.y - ship.y;
  const distance = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(distance / settings.coast.pathSampleKm));
  for (let step = 1; step <= steps; step += 1) {
    const fraction = step / steps;
    if (isLandAt(ship.x + dx * fraction, ship.y + dy * fraction)) return false;
  }
  return true;
}

/** A target in open water can be reached after the ship turns offshore. */
function orderIsInOpenWater(ship: Ship): boolean {
  const order = ship.order;
  if (!order) return false;
  return isInsideMapFrame(order.x, order.y) && !isLandAt(order.x, order.y);
}

/**
 * Check the whole path a ship moved along this tick, not just its endpoint, so
 * a fast or large step cannot skip a thin island. The ship stops at the last
 * water point before land, or inside the chart edge.
 */
function resolveMovement(
  world: World,
  playerId: string,
  ship: Ship,
  fromX: number,
  fromY: number,
): void {
  const dx = ship.x - fromX;
  const dy = ship.y - fromY;
  const lengthKm = Math.hypot(dx, dy);
  if (lengthKm < 1e-9) return;

  const edgeFraction = borderFraction(fromX, fromY, ship.x, ship.y);
  const limit = edgeFraction ?? 1;
  const steps = Math.max(1, Math.ceil((lengthKm * limit) / settings.coast.pathSampleKm));
  let previous = 0;

  for (let step = 1; step <= steps; step += 1) {
    const fraction = Math.min(limit, step / steps);
    if (fraction <= previous + 1e-9) continue;

    const x = fromX + dx * fraction;
    const y = fromY + dy * fraction;

    if (isLandAt(x, y)) {
      // Find the boundary between the last water sample and this land sample.
      let low = previous;
      let high = fraction;
      for (let i = 0; i < 24; i += 1) {
        const middle = (low + high) / 2;
        if (isLandAt(fromX + dx * middle, fromY + dy * middle)) high = middle;
        else low = middle;
      }

      haltAt(
        world,
        playerId,
        ship,
        fromX,
        fromY,
        dx,
        dy,
        lengthKm,
        low,
        COAST_NOTICE,
      );
      return;
    }

    previous = fraction;
  }

  if (edgeFraction !== null) {
    haltAt(world, playerId, ship, fromX, fromY, dx, dy, lengthKm, edgeFraction, EDGE_NOTICE);
  }
}

/** Land inside a wedge ahead of a bearing, using the map the player knows. */
function landInSector(
  x: number,
  y: number,
  bearingRad: number,
  rangeKm: number,
  halfAngleDeg: number,
  knownLand: (x: number, y: number) => boolean,
): boolean {
  const half = halfAngleDeg * Math.PI / 180;
  for (const share of [0.45, 0.75, 1]) {
    const range = rangeKm * share;
    for (const offset of [-half, 0, half]) {
      const angle = bearingRad + offset;
      if (knownLand(x + Math.sin(angle) * range, y - Math.cos(angle) * range)) {
        return true;
      }
    }
  }
  return false;
}

/** The wind blows toward this coast, so a wear would run ashore. */
function isCoastDownwind(
  x: number,
  y: number,
  windFromDeg: number,
  knownLand: (x: number, y: number) => boolean,
): boolean {
  const downwind = (windFromDeg + 180) * Math.PI / 180;
  return landInSector(
    x,
    y,
    downwind,
    settings.manoeuvres.leeShoreProbeKm,
    settings.manoeuvres.leeShoreHalfAngleDeg,
    knownLand,
  );
}

/** Land close on both beams: a channel narrower than the setting. */
function isNarrowChannel(
  x: number,
  y: number,
  headingRad: number,
  knownLand: (x: number, y: number) => boolean,
): boolean {
  const halfWidth = settings.manoeuvres.narrowChannelWidthKm / 2;
  const left = headingRad - Math.PI / 2;
  const right = headingRad + Math.PI / 2;
  const landLeft = knownLand(x + Math.sin(left) * halfWidth, y - Math.cos(left) * halfWidth);
  const landRight = knownLand(x + Math.sin(right) * halfWidth, y - Math.cos(right) * halfWidth);
  return landLeft && landRight;
}

/** 3J-b test helper: is this point in a channel with land on both beams? */
export function isTestChannelAt(x: number, y: number, headingRad = 0): boolean {
  return isNarrowChannel(x, y, headingRad, isLandAt);
}

/** True when land is within a short distance of a candidate point. */
function isNearLand(x: number, y: number, radiusKm: number): boolean {
  for (let ray = 0; ray < settings.coast.offshoreProbeRays; ray += 1) {
    const angle = (ray / settings.coast.offshoreProbeRays) * Math.PI * 2;
    if (isLandAt(x + Math.sin(angle) * radiusKm, y - Math.cos(angle) * radiusKm)) {
      return true;
    }
  }
  return false;
}

/** How far a heading can run before reaching land or the chart edge. */
function openWaterDistance(ship: Ship, headingRad: number): number {
  let distance = 0;
  for (
    let step = settings.coast.pathSampleKm;
    step <= settings.coast.offshoreProbeKm;
    step += settings.coast.pathSampleKm
  ) {
    const x = ship.x + Math.sin(headingRad) * step;
    const y = ship.y - Math.cos(headingRad) * step;
    if (isLandAt(x, y) || !isInsideMapFrame(x, y)) break;
    distance = step;
  }
  return distance;
}

/**
 * Pick a heading with open water and some speed. Near an onshore wind the
 * direct seaward direction may be inside the no-sail angle, so try a spread
 * of headings and prefer the one that gets furthest from this coast.
 */
function chooseCoastEscapeHeading(ship: Ship, windFromDeg: number): number | null {
  const spec = shipSpecFor(ship);
  const order = ship.order;
  const targetBearing = order
    ? Math.atan2(order.x - ship.x, -(order.y - ship.y))
    : 0;
  let bestHeading: number | null = null;
  let bestScore = -Infinity;

  for (let ray = 0; ray < 32; ray += 1) {
    const heading = (ray / 32) * Math.PI * 2;
    if (speedForHeading(spec, heading, windFromDeg) <= 0) continue;

    const distance = openWaterDistance(ship, heading);
    if (distance < settings.coast.offshoreClearanceKm) continue;

    // Open water comes first; progress towards the order only breaks ties.
    // Trying to point straight at the target too early can keep a ship in a
    // bay, so escape the land before resuming the normal upwind zigzag.
    const progress = Math.cos(heading - targetBearing);
    const score = distance * 1000 + progress;
    if (score > bestScore) {
      bestScore = score;
      bestHeading = heading;
    }
  }

  return bestHeading;
}

/** Remove a tow link and let the fire ship hold its present position. */
function clearTow(tower: Ship | undefined, tow: Ship | undefined): void {
  if (tower) {
    tower.towedShipId = null;
    tower.stationSpeedLimit = undefined;
  }
  if (tow) {
    tow.towerShipId = null;
    tow.order = null;
    tow.route = null;
    tow.speedKnots = 0;
    tow.towed = false;
  }
}

/** Cut a tow from either end and send the one shared notice. */
export function castOffTow(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const entry = shipEntry(world, shipId);
  if (!entry || entry.ownerId !== playerId) return false;
  const ship = entry.ship;
  const tower = ship.towedShipId ? ship : undefined;
  const tow = ship.towerShipId
    ? shipEntry(world, ship.towerShipId)?.ship
    : tower?.towedShipId
      ? shipEntry(world, tower.towedShipId)?.ship
      : undefined;
  if (!tower && !tow) return false;
  clearTow(tower, tow);
  pushNoticeOnce(world, playerId, ship.id, "castOff", "Tow cast off");
  return true;
}

/** The auto cast-off conditions. */
function battleNearby(world: World, tower: Ship, tow: Ship): boolean {
  const nowMs = combatRealSeconds(world) * 1000;
  const recent = (ship: Ship): boolean =>
    ship.lastCombatRealMs !== null && nowMs - ship.lastCombatRealMs < 5_000;
  if (recent(tower) || recent(tow) || tower.fire?.burning || tow.fire?.burning) return true;
  if (world.boardingFights.has(tower.id) || world.boardingFights.has(tow.id)) return true;
  if (tower.abandoned || tow.abandoned || tower.damage.hull <= 0 || tow.damage.hull <= 0) return true;
  for (const entry of allShips(world)) {
    const other = entry.ship;
    if (other.id === tower.id || other.id === tow.id) continue;
    if (other.navy === tower.navy || other.abandoned || other.surrendered) continue;
    if (shipSpecFor(other).guns <= 0) continue;
    if (Math.hypot(other.x - tower.x, other.y - tower.y) >
        settings.ships.fireShips.autoCastOffEnemyRangeKm) continue;
    const engaged = world.engagements.has(other.id) ||
      [...world.engagements.values()].some((entry) =>
        entry.shipId === other.id || entry.targetShipId === other.id);
    if (recent(other) || engaged) return true;
  }
  return false;
}

/** Keep towed fire ships 120 m behind their tower, at tower speed less 2 knots. */
function updateTows(world: World): void {
  for (const [ownerId, fleet] of world.fleets) {
    for (const tower of fleet) {
      if (!tower.towedShipId) continue;
      const towEntry = shipEntry(world, tower.towedShipId);
      const tow = towEntry?.ship;
      if (!tow || tow.towerShipId !== tower.id) {
        tower.towedShipId = null;
        continue;
      }
      if (battleNearby(world, tower, tow)) {
        clearTow(tower, tow);
        pushNoticeOnce(world, ownerId, tower.id, "autoCastOff", "Tow cast off: battle nearby");
        continue;
      }
      const distance = settings.ships.fireShips.towDistanceM / 1_000;
      const spec = shipSpecFor(tower);
      const performance = shipPerformance(spec, tower.damage, world.windFromDeg);
      const achievable = speedForHeading(spec, tower.headingRad, world.windFromDeg) *
        performance.speedFactor;
      // A pair in irons still needs steerage way: towSpeedKnots reports zero
      // when the tower cannot carry sail, which would pin the pair stopped.
      const pairSpeed = Math.max(1, towSpeedKnots(achievable));
      tow.x = tower.x - Math.sin(tower.headingRad) * distance;
      tow.y = tower.y + Math.cos(tower.headingRad) * distance;
      tow.headingRad = tower.headingRad;
      tow.speedKnots = pairSpeed;
      tow.order = null;
      tow.route = null;
      tow.formationStation = false;
      tow.detached = true;
      tower.stationSpeedLimit = pairSpeed;
      tower.speedKnots = Math.min(tower.speedKnots, pairSpeed);
    }
  }
}

/** Keep a towed hull's speed word exactly equal to its tower's this tick. */
function syncTowedSpeeds(world: World): void {
  for (const [ownerId, fleet] of world.fleets) {
    for (const tower of fleet) {
      if (!tower.towedShipId) continue;
      const tow = shipEntry(world, tower.towedShipId)?.ship;
      if (!tow || tow.towerShipId !== tower.id) continue;
      // The tower has already answered the helm this tick. The tow must use
      // that same speed. A zero formation limit must not be written back as a
      // permanent pair speed, or a stopped pair can never get way on again.
      const limit = tower.stationSpeedLimit;
      const pairSpeed = limit !== undefined && limit > 0
        ? Math.min(tower.speedKnots, limit)
        : tower.speedKnots;
      tower.speedKnots = pairSpeed;
      tow.speedKnots = pairSpeed;
      if (pairSpeed > 0) tower.stationSpeedLimit = pairSpeed;
      void ownerId;
    }
  }
}

function towerForTow(world: World, tow: Ship): void {
  if (!tow.towerShipId) return;
  const tower = shipEntry(world, tow.towerShipId)?.ship;
  if (tower?.towedShipId === tow.id) tower.towedShipId = null;
  tow.towerShipId = null;
  tow.towed = false;
}

/** Mark one fire ship alight and let its crew escape. */
function igniteFireShip(
  world: World,
  ownerId: string,
  ship: Ship,
  mode: "now" | "contact",
  targetId: string | null,
): void {
  if (ship.fireShip?.ignited) return;
  if (ship.towerShipId) return;
  ship.crew = 0;
  ship.damage.crew = 0;
  syncDamageCrew(ship);
  ship.fire = { burning: true, strength: settings.ships.fireShips.burnStrength };
  ship.fireShip = {
    ignited: true,
    mode,
    targetShipId: targetId,
    elapsedRealSeconds: 0,
    speedAtIgnition: ship.speedKnots,
  };
  ship.fireStartedByOwnerId = ownerId;
  ship.fireStartedByNavy = ship.navy;
  ship.order = null;
  ship.route = null;
  ship.hoveTo = false;
  ship.formationStation = false;
  clearBoarding(world, ship);
  world.engagements.delete(ship.id);
  towerForTow(world, ship);
  pushNoticeOnce(world, ownerId, ship.id, "ignited", "Fire ship ignited");
  pushBattleLog(world, ownerId, `${ship.name} was set alight.`);
  recordWorldEvent(world, "fireShipIgnite",
    `fire ship ignited (${mode}${targetId ? ` at ${targetId}` : ""})`, {
      audience: playersSeeingPoint(world, ship.x, ship.y, [ownerId]),
      data: { mode, shipClass: ship.classId },
    });
  pushCombatEvent(world, { kind: "fireStarted", x: ship.x, y: ship.y, shipId: ship.id });
}

/** Start Ignite now or Ignite on contact. The server and tests share this. */
export function orderFireShipIgnite(
  world: World,
  playerId: string,
  shipId: unknown,
  mode: unknown,
  targetId?: unknown,
): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship) return false;
  const chosenMode = mode === "contact" ? "contact" : "now";
  const target = typeof targetId === "string" ? shipEntry(world, targetId)?.ship : undefined;
  const refusal = igniteRefusal({
    isFireShip: ship.classId === "fireShip",
    ignited: ship.fireShip?.ignited === true,
    towed: Boolean(ship.towerShipId),
    mode: chosenMode,
    targetIsPort: typeof targetId === "string" && world.ports.has(targetId),
    targetIsEnemyShip: Boolean(target && target.navy !== ship.navy && !target.deliveryPortId),
  });
  if (refusal) {
    if (refusal === "towed") pushNotice(world, playerId, "Cast off first");
    else if (refusal === "target is a port") pushNotice(world, playerId, "Fire ships cannot attack ports");
    return false;
  }
  if (chosenMode === "contact") {
    if (!targetId || !target) {
      pushNotice(world, playerId, "Target is not an enemy ship");
      return false;
    }
    ship.fireShip = {
      ignited: false,
      mode: "contact",
      targetShipId: target.id,
      elapsedRealSeconds: 0,
    };
    ship.order = { type: "sailTo", x: target.x, y: target.y };
    ship.route = null;
    pushNotice(world, playerId, `Fire ship: attack ${target.name}`);
  } else {
    igniteFireShip(world, playerId, ship, "now", null);
  }
  return true;
}

/** Cancel an unlit contact attack and hold position. */
export function cancelFireShipContact(
  world: World,
  playerId: string,
  shipId: unknown,
): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship?.fireShip || ship.fireShip.ignited || ship.fireShip.mode !== "contact") return false;
  ship.fireShip.mode = "now";
  ship.fireShip.targetShipId = null;
  holdPosition(ship);
  return true;
}

/** Tower a fire ship within 300 m. One tower, one tow. */
export function orderTowFireShip(
  world: World,
  playerId: string,
  towerId: unknown,
  towId: unknown,
): boolean {
  if (typeof towerId !== "string" || typeof towId !== "string") return false;
  const fleet = shipsForOwner(world, playerId);
  const tower = fleet.find((ship) => ship.id === towerId);
  const tow = fleet.find((ship) => ship.id === towId);
  if (!tower || !tow) return false;
  const distanceM = Math.hypot(tower.x - tow.x, tower.y - tow.y) * 1_000;
  const refusal = towRefusal({
    towerClass: tower.classId,
    towClass: tow.classId,
    towIgnited: tow.fireShip?.ignited === true,
    distanceM,
    towerBusy: Boolean(tower.towedShipId),
  });
  if (refusal) {
    pushNotice(world, playerId, refusal);
    return false;
  }
  tower.towedShipId = tow.id;
  tow.towerShipId = tower.id;
  tow.towed = true;
  tow.detached = true;
  tow.order = null;
  tow.route = null;
  tow.formationStation = false;
  pushNotice(world, playerId, `Towing ${tow.name}`);
  return true;
}

/** The lights flag never affects capture; it only changes night spotting. */
export function setShipLights(
  world: World,
  playerId: string,
  shipId: unknown,
  on: unknown,
): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship) return false;
  ship.lightsOff = on !== true;
  return true;
}

/** A burning fire ship decays its speed over 20 real seconds, then drifts. */
function stepIgnitedFireShip(
  world: World,
  ownerId: string,
  ship: Ship,
  dtGameSeconds: number,
  windFromDeg: number,
): void {
  const state = ship.fireShip;
  if (!state) return;
  const realSeconds = dtGameSeconds / settings.time.sailingTimeScale;
  state.elapsedRealSeconds += realSeconds;
  const fall = settings.ships.fireShips.speedFallRealSeconds;
  if (state.elapsedRealSeconds < fall) {
    const fromX = ship.x;
    const fromY = ship.y;
    const start = state.speedAtIgnition ?? ship.speedKnots;
    ship.speedKnots = Math.max(0, start * (1 - state.elapsedRealSeconds / fall));
    const travelKm = ship.speedKnots * 1.852 * (dtGameSeconds / 3_600);
    ship.x += Math.sin(ship.headingRad) * travelKm;
    ship.y -= Math.cos(ship.headingRad) * travelKm;
    resolveMovement(world, ownerId, ship, fromX, fromY);
    return;
  }
  ship.speedKnots = 0;
  ship.order = null;
  ship.route = null;
  stepShip(ship, dtGameSeconds, windFromDeg);
}

/** Contact steering; ignition at 100 m, low hull, or the 150 s give-up. */
function stepContactFireShip(
  world: World,
  ownerId: string,
  ship: Ship,
  dtGameSeconds: number,
): boolean {
  const state = ship.fireShip;
  if (!state || state.ignited || state.mode !== "contact") return false;
  state.elapsedRealSeconds += dtGameSeconds / settings.time.sailingTimeScale;
  const targetEntry = state.targetShipId ? shipEntry(world, state.targetShipId) : null;
  const target = targetEntry?.ship;
  const lost = !target || target.deliveryPortId || target.damage.hull <= 0 ||
    Math.hypot(target.x - ship.x, target.y - ship.y) > settings.ships.fireShips.sightKm;
  if (lost) {
    holdPosition(ship);
    state.mode = "now";
    state.targetShipId = null;
    return true;
  }
  const distanceM = Math.hypot(target.x - ship.x, target.y - ship.y) * 1_000;
  if (hullTooLowToWait(ship.damage.hull, shipSpecFor(ship).hull) ||
      contactIgnitionInRange(distanceM, shipResearchModifiers(ship).ignitionRangeM)) {
    // A contact fire ship has arrived at its target. Stop it there so the
    // burning hulk can actually pass fire to the ship it rammed; an Ignite
    // now hulk still keeps its way and drifts.
    ship.speedKnots = 0;
    igniteFireShip(world, ownerId, ship, "contact", target.id);
    return true;
  }
  if (target.speedKnots > shipSpecFor(ship).topKnots + 0.5 ||
      contactAttackGivenUp(state.elapsedRealSeconds)) {
    state.mode = "now";
    state.gaveUp = true;
    state.targetShipId = null;
    holdPosition(ship);
    pushNoticeOnce(world, ownerId, ship.id, "cannotReach", "Cannot reach: target is faster");
    return true;
  }
  // Same predicted-intercept aim as boarding, not a plain chase.
  const aim = boardingPredictedPoint(ship, target);
  ship.order = { type: "sailTo", x: aim.x, y: aim.y };
  ship.route = null;
  return false;
}

/** Update every owner's discovered ground from all of that owner's ships. */
export function updateFog(world: World): void {
  const clock = gameClockAt(world.gameMs);
  const daylight = settings.fog.nightSightEnabled ? (world.testDaylight ?? clock.daylight) : 1;
  const moon = world.testMoonPhase ?? moonPhase(world.gameMs).phase;
  for (const [ownerId, chart] of world.charts) {
    if (chart.all) continue;
    for (const ship of shipsForOwner(world, ownerId)) {
      if (ship.deliveryPortId) continue;
      const sight = sightRangeKm(
        { daySightKm: shipSightRadiusKm(ship), lightsOn: false },
        daylight,
        moon,
        false,
      );
      revealCircle(chart, ship.x, ship.y, sight);
    }
    awardExploredCells(world, ownerId, chart);
  }
}

/** Advance every ship by a number of game seconds. */
/** Set an automatic anchor; the reason is shown once to a human owner. */
function autoAnchorShip(world: World, ownerId: string, ship: Ship, reason: string): void {
  if (ship.anchored) return;
  ship.anchored = true;
  ship.autoAnchor = true;
  ship.weighAnchorRemainingRealSeconds = undefined;
  ship.hoveTo = false;
  ship.speedKnots = 0;
  ship.order = null;
  ship.route = null;
  ship.helmTarget = undefined;
  ship.manoeuvre = undefined;
  ship.formationStation = false;
  ship.idleSinceGameMs = undefined;
  if (world.players.has(ownerId)) pushNoticeOnce(world, ownerId, ship.id, "autoAnchor", `${ship.name}: ${reason}`);
  recordWorldEvent(world, "sailing", `${ship.classId}: ${reason}`, {
    privateTo: ownerId,
    data: { action: "anchor", reason },
  });
}

/** Reset the idle clock and anchor a ship that has waited long enough. */
function updateIdleAnchor(
  world: World,
  ownerId: string,
  ship: Ship,
): void {
  if (
    !ship.autoAnchor ||
    ship.anchored ||
    ship.order ||
    ship.route ||
    ship.formationStation ||
    ship.fleetId ||
    ship.dockedPortId ||
    ship.deliveryPortId ||
    ship.waitingPortId ||
    ship.towerShipId ||
    ship.towedShipId ||
    ship.fireShip?.ignited ||
    ship.boardingShipId ||
    ship.runState ||
    world.engagements.has(ship.id) ||
    ship.speedKnots > settings.manoeuvres.anchorMaxSpeedKnots
  ) {
    ship.idleSinceGameMs = undefined;
    return;
  }
  const port = [...world.ports.values()].some((candidate) =>
    distanceKm(ship, candidate.anchorage) <= settings.coastSafety.portRelaxKm
  );
  if (port) {
    ship.idleSinceGameMs = undefined;
    return;
  }
  ship.idleSinceGameMs ??= world.gameMs;
  if (
    world.gameMs - ship.idleSinceGameMs >=
    settings.manoeuvres.autoAnchorIdleGameMinutes * 60 * 1000
  ) {
    autoAnchorShip(world, ownerId, ship, "anchored after lying idle.");
  }
}

/**
 * 3H-b2: every two real seconds, look three kilometres ahead for a coast. A
 * lee shore is probed 2.5 times further. A ship with a seaward escape turns
 * away; an idle ship anchors. Port approaches are already safe.
 */
function updateCoastSafety(world: World, windFromDeg: number): void {
  for (const { ownerId, ship } of allShips(world)) {
    if (
      ship.anchored ||
      ship.dockedPortId ||
      ship.deliveryPortId ||
      ship.waitingPortId ||
      ship.runState ||
      ship.boardingShipId ||
      ship.fireShip?.ignited ||
      ship.fireShip?.mode === "contact" ||
      ship.towerShipId ||
      ship.towedShipId ||
      world.engagements.has(ship.id)
    ) continue;
    if (
      [...world.ports.values()].some((port) =>
        distanceKm(ship, port.anchorage) <= settings.coastSafety.portRelaxKm
      )
    ) continue;

    const bearing = ship.order
      ? Math.atan2(ship.order.x - ship.x, -(ship.order.y - ship.y))
      : ship.headingRad;
    const lee = isCoastDownwind(ship.x, ship.y, windFromDeg, isLandAt);
    const range = settings.coastSafety.probeKm *
      (lee ? settings.coastSafety.leeShoreMultiplier : 1);
    const ahead = landInSector(
      ship.x,
      ship.y,
      bearing,
      range,
      settings.coastSafety.halfAngleDeg,
      isLandAt,
    );
    if (!ahead && !lee) continue;

    if (!ship.order && ship.speedKnots <= settings.manoeuvres.anchorMaxSpeedKnots) {
      autoAnchorShip(world, ownerId, ship, "coast close; anchored.");
      continue;
    }
    if (ship.order) {
      ship.coastEscapeHeadingRad ??= chooseCoastEscapeHeading(ship, windFromDeg);
      if (world.players.has(ownerId)) {
        pushNoticeOnce(world, ownerId, ship.id, "coastSafety", "Coast ahead: standing off.");
      }
      recordWorldEvent(world, "sailing", `${ship.classId}: coast avoidance`, {
        privateTo: ownerId,
        data: { action: "coastAvoidance" },
      });
    }
  }
}

/** 3H-b2: warn, then clear an order that has made no progress for too long. */
function updateStuckRoutes(world: World): void {
  for (const { ownerId, ship } of allShips(world)) {
    // Neutral hulls use their own 2 Hz brain; the player recovery path would
    // keep clearing and re-planning their coastal courses.
    if (ship.isNpc) continue;
    if (
      !ship.route ||
      !ship.order ||
      ship.formationStation ||
      ship.fleetId ||
      ship.runState ||
      ship.boardingShipId ||
      ship.anchored ||
      world.engagements.has(ship.id)
    ) continue;
    const distance = distanceKm(ship, ship.route.goal);
    const progressKm = settings.manoeuvres.stuckProgressM / 1000;
    if (
      ship.orderBestDistanceKm === undefined ||
      distance <= ship.orderBestDistanceKm - progressKm
    ) {
      ship.orderBestDistanceKm = distance;
      ship.orderLastProgressGameMs = world.gameMs;
    }
    // A hull that still has steerage way is not stuck: long tacks and a
    // circuitous but legal route must not trip the recovery timer.
    if (ship.speedKnots >= 0.5) {
      ship.orderLastProgressGameMs = world.gameMs;
      continue;
    }
    const last = ship.orderLastProgressGameMs ?? world.gameMs;
    const idleGameSeconds = Math.max(0, (world.gameMs - last) / 1000);
    if (
      !ship.orderStuckWarned &&
      idleGameSeconds >= settings.manoeuvres.stuckWarnGameMinutes * 60
    ) {
      ship.orderStuckWarned = true;
      ship.manoeuvreCooldownSeconds = 0;
      ship.tackCooldownSeconds = 0;
      if (world.players.has(ownerId)) {
        pushNotice(world, ownerId, `${ship.name}: no progress; trying a new tack.`);
      }
      recordWorldEvent(world, "sailing", `${ship.classId}: stuck, trying a new tack`, {
        privateTo: ownerId,
        data: { action: "stuck" },
      });
    }
    if (idleGameSeconds >= settings.manoeuvres.stuckClearGameMinutes * 60) {
      ship.order = null;
      ship.route = null;
      ship.helmTarget = undefined;
      ship.speedKnots = 0;
      ship.arrived = false;
      autoAnchorShip(world, ownerId, ship, "no progress; order cleared.");
    }
  }
}

function stepOwnerShip(
  world: World,
  ownerId: string,
  ship: Ship,
  dtGameSeconds: number,
  windFromDeg: number,
): void {
  if (ship.damage.hull <= 0) {
    ship.speedKnots = 0;
    ship.order = null;
    return;
  }

  if (ship.deliveryPortId) {
    ship.speedKnots = 0;
    ship.order = null;
    return;
  }

  if (ship.dockedPortId) {
    ship.speedKnots = 0;
    ship.order = null;
    return;
  }

  // A towed fire ship accepts no order except Cast off.
  if (ship.towerShipId) {
    ship.speedKnots = 0;
    ship.order = null;
    ship.route = null;
    ship.formationStation = false;
    return;
  }

  if (ship.fireShip?.ignited) {
    stepIgnitedFireShip(world, ownerId, ship, dtGameSeconds, windFromDeg);
    return;
  }

  if (stepContactFireShip(world, ownerId, ship, dtGameSeconds)) return;

  updateIdleAnchor(world, ownerId, ship);

  // 3H anchors: a held hull does not drift. It swings slowly head to wind,
  // and weighing anchor is a 20 real-second job before the helm answers.
  if (ship.weighAnchorRemainingRealSeconds !== undefined) {
    const realSeconds = dtGameSeconds / settings.time.sailingTimeScale;
    ship.weighAnchorRemainingRealSeconds = Math.max(
      0,
      ship.weighAnchorRemainingRealSeconds - realSeconds,
    );
    if (ship.weighAnchorRemainingRealSeconds <= 0) {
      delete ship.weighAnchorRemainingRealSeconds;
      ship.anchored = false;
    }
  }
  if (ship.anchored) {
    // An automatic anchor never blocks a real order, including one issued by a
    // contact fire ship or a fleet rather than through applyOrder.
    if (ship.autoAnchor && ship.order) {
      ship.anchored = false;
      ship.autoAnchor = false;
      ship.weighAnchorRemainingRealSeconds = undefined;
    } else {
      ship.speedKnots = 0;
      ship.order = null;
      ship.route = null;
    const spec = shipSpecFor(ship);
    const performance = shipPerformance(spec, ship.damage, windFromDeg);
    const maxTurn = performance.turnRateDegPerSecond *
      settings.manoeuvres.anchorSwingRateShare * dtGameSeconds;
    const turn = Math.max(
      -maxTurn,
      Math.min(maxTurn, shortestTurnDegrees(ship.headingRad, windFromDeg * Math.PI / 180)),
    );
      ship.headingRad += turn * Math.PI / 180;
      return;
    }
  }

  if (ship.route && !ship.isNpc) {
    // The helm follows a pure-pursuit point, not the next waypoint vertex.
    // 4C-fix-2: re-aim every tick so a sideways push is corrected by the next
    // helm order, rather than waiting for the current leg to finish.
    startRouteLeg(ship, windFromDeg);

    const activeRoute = ship.route;
    if (activeRoute) {
      const knownLand = routeKnownLand(world, ownerId);
      if (knownLand(activeRoute.goal.x, activeRoute.goal.y)) {
        // The destination was unknown sea when ordered. Now it is land, so
        // finish at the nearest reachable sea point and say why.
        const seaPoint = nearestSeaPoint(
          activeRoute.goal,
          knownLand,
          80,
          isInsideMapFrame,
        );
        if (seaPoint) {
          pushNotice(world, ownerId, ROUTE_NEAREST_SEA);
          activeRoute.goal = { x: seaPoint.x, y: seaPoint.y };
          replanRoute(world, ownerId, ship, true);
        } else {
          pushNotice(world, ownerId, ROUTE_LAND);
          ship.order = null;
          ship.route = null;
        }
      } else if (routeAheadBlocked(world, ownerId, ship)) {
        replanRoute(world, ownerId, ship);
      } else if (
        distanceKm(ship, activeRoute.goal) > 16 &&
        !hasRouteClearance(
          { x: ship.x, y: ship.y },
          knownLand,
          settings.route.clearanceKm,
        )
      ) {
        replanRoute(world, ownerId, ship);
      }
    }
  }

  // A ship close to a coast first turns and sails for open water. This gives
  // a new seaward order a way out even when the wind is blowing onshore.
  if (
    !ship.runState &&
    ship.order &&
    orderHasClearWaterPath(ship) &&
    isNearLand(ship.x, ship.y, settings.coast.tackAwarenessKm)
  ) {
    ship.coastEscapeHeadingRad ??= chooseCoastEscapeHeading(ship, windFromDeg);
  } else if (!ship.runState) {
    ship.coastEscapeHeadingRad = null;
  }

  const fromX = ship.x;
  const fromY = ship.y;
  if (ship.hoveTo) {
    const spec = shipSpecFor(ship);
    if (ship.speedKnots > 0.05) {
      const stopRate = spec.cruiseKnots / Math.max(1, settings.combat.hoveToStopGameSeconds);
      ship.speedKnots = Math.max(0, ship.speedKnots - stopRate * dtGameSeconds);
      const travelKm = ship.speedKnots * 1.852 * (dtGameSeconds / 3600);
      ship.x += Math.sin(ship.headingRad) * travelKm;
      ship.y -= Math.cos(ship.headingRad) * travelKm;
      resolveMovement(world, ownerId, ship, fromX, fromY);
    }
    if (ship.speedKnots <= 0.2) {
      const engagement = world.engagements.get(ship.id);
      const target = engagement ? shipEntry(world, engagement.targetShipId)?.ship : null;
      if (target) {
        const wanted = beamHeadingFor(ship, target);
        const performance = shipPerformance(spec, ship.damage, windFromDeg);
        const maxTurn = performance.turnRateDegPerSecond *
          settings.combat.pivotRateAtRestShare * dtGameSeconds;
        const turn = Math.max(-maxTurn, Math.min(maxTurn,
          shortestTurnDegrees(ship.headingRad, wanted)));
        ship.headingRad += turn * Math.PI / 180;
      }
    }
    return;
  }
  let preferredTackSide: 1 | -1 | undefined;
  if (ship.order && ship.route) {
    const knownLand = routeKnownLand(world, ownerId);
    preferredTackSide = chooseTackSide(
      ship,
      shipSpecFor(ship),
      { x: ship.order.x, y: ship.order.y },
      windFromDeg,
      knownLand,
      settings.route.clearanceKm,
    );
  }
  stepShip(
    ship,
    dtGameSeconds,
    windFromDeg,
    preferredTackSide,
    ship.runState?.headingRad ?? ship.boardingForcedHeadingRad ?? ship.coastEscapeHeadingRad ?? undefined,
    ship.runState
      ? undefined
      : ship.boardingShipId
        // The general 4 km arrival radius would treat a 3 km boarding target
        // as already reached. Use a point just inside grapple range instead.
        ? Math.max(0.006, settings.combat.boardingRangeM / 1000 * 0.1)
        : ship.fireShip?.mode === "contact"
        ? Math.max(0.006, settings.ships.fireShips.igniteRangeM / 1000 * 0.5)
        : world.engagements.has(ship.id)
          ? 0.02
          : ship.formationStation
            ? settings.fleets.stationArrivalRadiusKm
            : ship.route
              // A look-ahead point is re-aimed every tick; it must not be
              // treated as the 4 km destination radius, or a shortened
              // off-track aim would freeze the hull.
              ? ship.helmTarget
                ? settings.sailing.helmTargetRadiusKm
                : ship.route.arrivalKm ?? settings.sailing.arrivalRadiusKm
              : undefined,
    ship.formationStation || ship.runState || ship.boardingShipId || world.engagements.has(ship.id)
      ? 0
      : settings.sailing.finalApproachKm,
    Boolean(ship.boardingShipId || world.engagements.has(ship.id) ||
      ship.fireShip?.mode === "contact"),
    undefined,
    (() => {
      // The helm uses the same discovered land as the planner and coast probes.
      const knownLand = routeKnownLand(world, ownerId);
      const nearCoast = isNearLand(
        ship.x,
        ship.y,
        settings.manoeuvres.shortenSailCoastKm,
      );
      const narrowChannel = isNarrowChannel(
        ship.x,
        ship.y,
        ship.headingRad,
        knownLand,
      );
      return {
        nearCoast,
        narrowChannel,
        confined: nearCoast || narrowChannel,
        towing: Boolean(ship.towedShipId || ship.towerShipId),
        disableManoeuvres: Boolean(
          !ship.towedShipId && ship.order && distanceKm(ship, ship.order) < 0.5
        ),
        coastDownwind: isCoastDownwind(
          ship.x,
          ship.y,
          windFromDeg,
          knownLand,
        ),
        portWater: [...world.ports.values()].some((port) =>
          Math.hypot(port.anchorage.x - ship.x, port.anchorage.y - ship.y) <=
            settings.manoeuvres.warpRangeKm),
      };
    })(),
    // A look-ahead point is not the destination. Reaching it must not stop the
    // ship; startRouteLeg immediately supplies the next point.
    !(ship.helmTarget && ship.route),
  );
  resolveMovement(world, ownerId, ship, fromX, fromY);

  // stepShip clears the order on reaching a look-ahead point. Continue the
  // route in the same tick so the ship never pauses between curves.
  if (ship.route && !ship.order) startRouteLeg(ship, windFromDeg);

  finishPortOrder(world, ownerId, ship);
}


// --- 3D: crew, claims, boarding, fire and sinking -------------------------

function removeFromOwner(world: World, ownerId: string, shipId: string): void {
  const fleet = world.fleets.get(ownerId);
  if (fleet) {
    const kept = fleet.filter((ship) => ship.id !== shipId);
    if (kept.length > 0) world.fleets.set(ownerId, kept);
    else world.fleets.delete(ownerId);
    const alias = world.players.get(ownerId);
    if (alias?.id === shipId) {
      if (kept[0]) world.players.set(ownerId, kept[0]);
      else world.players.delete(ownerId);
    }
    syncPlayerFleets(world, ownerId);
  }
  const bots = world.botFleets.get(ownerId);
  if (bots) {
    const kept = bots.filter((ship) => ship.id !== shipId);
    if (kept.length > 0) world.botFleets.set(ownerId, kept);
    else world.botFleets.delete(ownerId);
  }
}

function clearBoarding(world: World, ship: Ship | undefined): void {
  if (!ship) return;
  const otherId = ship.boardingShipId;
  ship.boardingShipId = null;
  ship.boardingAttacker = false;
  ship.boardingApproachStartedRealMs = undefined;
  ship.boardingStuckSinceRealMs = null;
  ship.boardingLastDistanceM = undefined;
  ship.boardingStep = undefined;
  ship.boardingSide = undefined;
  ship.boardingBestDistanceM = undefined;
  ship.boardingLastProgressRealMs = undefined;
  ship.boardingIronsSinceRealMs = null;
  ship.boardingTurningBackSinceRealMs = null;
  ship.boardingLastPlanRealMs = undefined;
  ship.boardingForcedHeadingRad = undefined;
  ship.boardingPowerKnots = undefined;
  if (otherId) {
    const other = shipEntry(world, otherId)?.ship;
    if (other && other.boardingShipId === ship.id) {
      other.boardingShipId = null;
      other.boardingAttacker = false;
    }
  }
  world.boardingFights.delete(ship.id);
}

/** Move a prize into the accepting player's fleet, with all its damage. */
function takePrize(
  world: World,
  target: Ship,
  oldOwner: string,
  acceptingOwner: string,
  acceptingNavy: NavyId,
): boolean {
  removeFromOwner(world, oldOwner, target.id);
  world.abandonedShips = world.abandonedShips.filter((ship) => ship.id !== target.id);
  for (const [shipId, engagement] of [...world.engagements]) {
    if (shipId === target.id || engagement.targetShipId === target.id) clearEngagement(world, shipId);
  }
  world.shipCommands.delete(target.id);
  const oldGroups = world.controlGroups.get(oldOwner);
  if (oldGroups) {
    for (const ids of Object.values(oldGroups)) {
      const index = ids.indexOf(target.id);
      if (index >= 0) ids.splice(index, 1);
    }
  }
  target.navy = acceptingNavy;
  target.fleetId = null;
  target.detached = false;
  target.surrendered = false;
  target.battleOrder = undefined;
  target.runState = undefined;
  target.lastAttackerShipId = undefined;
  target.lastAttackedRealMs = undefined;
  target.abandoned = false;
  target.boardingShipId = null;
  if (target.isNpc) {
    world.npcShips = world.npcShips.filter((ship) => ship.id !== target.id);
    world.npcReplacements.push({
      kind: target.npcKind ?? "merchant",
      groupId: target.npcGroupId ?? "merchants",
      homePortId: target.npcHomePortId ?? PLACED_PORTS[0]?.id ?? "",
      slot: world.nextNpcId,
      dueGameMs: world.gameMs +
        settings.npcs.replacementRealMinutes * 60 * 1000 * settings.time.sailingTimeScale,
    });
    target.isNpc = false;
    target.npcClaimed = true;
    target.npcHiredBy = null;
    target.npcMode = "patrol";
    target.npcEscortTargetId = null;
  }
  target.boardingAttacker = false;
  const wasFlagship = target.isFlagship === true;
  holdPosition(target);
  world.fleets.set(acceptingOwner, [...shipsForOwner(world, acceptingOwner), target]);
  const acceptingRecord = world.playerRecords.get(acceptingOwner);
  if (acceptingRecord) acceptingRecord.stats.shipsCaptured += 1;
  if (wasFlagship && world.playerRecords.has(oldOwner)) {
    handleFlagshipLoss(world, oldOwner, target, "captured", acceptingOwner);
  }
  target.isFlagship = false;
  if (target.research?.fitted && target.research.fitted.size > 0) {
    unlockResearchFromCapture(world, acceptingOwner, target.research.fitted);
  }
  return true;
}

function noteDistance(world: World, ownerId: string, fromX: number, fromY: number, ship: Ship): void {
  const record = world.playerRecords.get(ownerId);
  if (!record || ship.deliveryPortId) return;
  const km = Math.hypot(ship.x - fromX, ship.y - fromY);
  if (Number.isFinite(km) && km > 0) record.stats.distanceSailedKm += km;
}

function noteDamageCredit(
  world: World,
  ship: Ship,
  ownerId: string,
  navy: NavyId,
  atRealMs: number,
): void {
  if (!ownerId) return;
  const list = world.damageCredits.get(ship.id) ?? [];
  list.push({ playerId: ownerId, navy, atRealMs });
  while (list.length > 40) list.shift();
  world.damageCredits.set(ship.id, list);
  ship.lastDamageOwnerId = ownerId;
  ship.lastDamageNavy = navy;
  ship.lastDamageRealMs = atRealMs;
}

function creditForSink(world: World, ship: Ship, ownerId: string, ownerNavy: NavyId): string[] {
  return damageCredit({
    ownerId,
    ownerNavy,
    credits: world.damageCredits.get(ship.id) ?? [],
    nowRealMs: combatRealSeconds(world) * 1000,
    alliesOf: (playerId) => alliedPlayerIds(world, playerId),
  });
}

/** Allies are a Phase 4 hook. Nobody is an ally yet. */
export function alliedPlayerIds(_world: World, _playerId: string): string[] {
  return [];
}

/** Ports are a 3F hook. Nobody owns a port yet. */
export function portsForPlayer(world: World, playerId: string): string[] {
  return [...world.portBattles.entries()]
    .filter(([, state]) => state.ownerId === playerId)
    .map(([portId]) => portId);
}

function removeFromControlGroups(world: World, playerId: string, shipId: string): void {
  const groups = world.controlGroups.get(playerId);
  if (!groups) return;
  for (const ids of Object.values(groups)) {
    const index = ids.indexOf(shipId);
    if (index >= 0) ids.splice(index, 1);
  }
}

/** Value a ship for an even inheritance: price plus cargo and ammunition. */
function shipAssetValue(world: World, ship: Ship): number {
  let value = shipPrice(ship.classId) ?? 0;
  for (const [good, tonnes] of Object.entries(ship.stores.cargo)) {
    const price = settings.trade.prices[good as keyof typeof settings.trade.prices] ?? 0;
    value += Math.max(0, tonnes) * price;
  }
  value += Math.max(0, ship.stores.ammunition) * settings.trade.prices.ammunition;
  return value;
}

/** Move one surviving ship to a new owner without changing its condition. */
function giveShipToPlayer(world: World, ship: Ship, recipientId: string): void {
  const oldEntry = shipEntry(world, ship.id);
  const oldOwner = oldEntry?.ownerId ?? "";
  if (oldOwner) removeFromOwner(world, oldOwner, ship.id);
  const recipient = world.playerRecords.get(recipientId);
  if (!recipient) return;
  clearBoarding(world, ship);
  for (const [shipId, engagement] of [...world.engagements]) {
    if (shipId === ship.id || engagement.targetShipId === ship.id) clearEngagement(world, shipId);
  }
  world.shipCommands.delete(ship.id);
  world.fleetCommands.delete(ship.fleetId ?? "");
  removeFromControlGroups(world, oldOwner, ship.id);
  world.abandonedShips = world.abandonedShips.filter((candidate) => candidate.id !== ship.id);
  ship.navy = recipient.navy;
  ship.fleetId = null;
  ship.detached = false;
  ship.isFlagship = false;
  ship.surrendered = false;
  ship.battleOrder = undefined;
  ship.runState = undefined;
  ship.stance = DEFAULT_STANCE;
  holdPosition(ship);
  world.fleets.set(recipientId, [...shipsForOwner(world, recipientId), ship]);
  if (!world.players.has(recipientId)) world.players.set(recipientId, ship);
  syncPlayerFleets(world, recipientId);
}

/** Leave a ship ownerless, keeping its condition and taking 3D decay. */
function abandonForInheritance(world: World, ownerId: string, ship: Ship): void {
  clearBoarding(world, ship);
  removeFromOwner(world, ownerId, ship.id);
  for (const [shipId, engagement] of [...world.engagements]) {
    if (shipId === ship.id || engagement.targetShipId === ship.id) clearEngagement(world, shipId);
  }
  removeFromControlGroups(world, ownerId, ship.id);
  ship.abandoned = true;
  ship.surrendered = false;
  ship.battleOrder = undefined;
  ship.runState = undefined;
  ship.stance = DEFAULT_STANCE;
  ship.crew = 0;
  syncDamageCrew(ship);
  ship.hadMinimumCrew = false;
  ship.route = null;
  ship.order = null;
  ship.stationSpeedLimit = undefined;
  ship.speedKnots = 0;
  ship.fleetId = null;
  ship.detached = false;
  if (!world.abandonedShips.some((candidate) => candidate.id === ship.id)) {
    world.abandonedShips.push(ship);
  }
}

function eliminateNavyIfNeeded(world: World, navy: NavyId): void {
  if (world.eliminatedNavies.has(navy)) return;
  const standings = playerStandings(world);
  const hasFlagship = standings.some((entry) => entry.navy === navy && entry.hasFlagship);
  if (hasFlagship) return;
  world.eliminatedNavies.add(navy);
  for (const playerId of world.playerRecords.keys()) {
    pushNotice(world, playerId, `Navy ${navy} eliminated`);
    pushBattleLog(world, playerId, `Navy ${navy} eliminated.`);
  }
}

function finishGame(world: World): void {
  if (world.gameOver) return;
  const standings = playerStandings(world);
  const victory = victoryFor(standings, world.startedNavies.size);
  if (!victory) return;
  const nowReal = combatRealSeconds(world);
  const gameDays = world.gameMs / (settings.time.hoursPerDay * 60 * 60 * 1000);
  const winnerIds = new Set(victory.playerIds);
  const players = [...world.playerRecords.values()].map((record) => {
    const winner = winnerIds.has(record.id);
    if (winner && record.flagshipId) {
      record.stats.flagshipSurvivedRealSeconds = Math.max(0, nowReal - record.flagshipStartedRealMs / 1000);
    }
    return {
      id: record.id,
      name: record.name,
      navy: record.navy,
      flagshipName: record.flagshipName,
      left: record.eliminated ? reasonText(record.eliminated.reason) : "won",
      stats: { ...record.stats, gameDaysPlayed: gameDays },
      winner,
    };
  });
  world.gameOver = {
    navy: victory.navy,
    winnerIds: victory.playerIds,
    players,
    atGameMs: world.gameMs,
  };
  for (const playerId of world.playerRecords.keys()) {
    pushNotice(world, playerId, `Navy ${victory.navy} wins`);
    pushBattleLog(world, playerId, `Navy ${victory.navy} wins the war.`);
  }
}

/**
 * The one place a flagship loss becomes an elimination. The lost flagship must
 * already have left the owner's fleet (sunk, captured, surrendered, abandoned
 * or resigned). Remaining property follows the AGREED inheritance table.
 */
export function handleFlagshipLoss(
  world: World,
  ownerId: string,
  ship: Ship,
  reason: EliminationReason,
  byId: string | null = null,
  forcedRecipients?: string[],
): boolean {
  const record = world.playerRecords.get(ownerId);
  if (!record || record.eliminated) return false;
  if (!ship.isFlagship) return false;
  const nowReal = combatRealSeconds(world);
  const nowMs = nowReal * 1000;
  if (isDamageLoss(reason)) {
    const credits = world.damageCredits.get(ship.id) ?? [];
    const by = damageCredit({
      ownerId,
      ownerNavy: record.navy,
      credits,
      nowRealMs: nowMs,
      alliesOf: (playerId) => alliedPlayerIds(world, playerId),
    });
    record.eliminated = {
      reason,
      atGameMs: world.gameMs,
      byIds: by,
      heirIds: [],
      shipsGiven: 0,
      moneyGiven: 0,
    };
  } else {
    record.eliminated = {
      reason,
      atGameMs: world.gameMs,
      byIds: directCredit(byId),
      heirIds: [],
      shipsGiven: 0,
      moneyGiven: 0,
    };
  }
  const elimination = record.eliminated!;
  record.stats.shipsLost += 1;
  if (reason === "sunk" || reason === "blewUp") {
    for (const by of elimination.byIds) {
      const credit = world.playerRecords.get(by);
      if (!credit) continue;
      credit.stats.shipsSunk += 1;
      credit.stats.flagshipsDestroyed += 1;
    }
  }
  record.stats.flagshipSurvivedRealSeconds = Math.max(
    0, nowReal - record.flagshipStartedRealMs / 1000,
  );
  record.flagshipId = null;

  // The surviving teammate inherits first, whatever the cause. Otherwise the
  // credited player or alliance takes it. With neither, it is abandoned.
  const teammate = survivingTeammate(ownerId, record.navy, playerStandings(world));
  const activeCredits = elimination.byIds.filter((id) =>
    world.playerRecords.has(id) && playerHasFlagship(world, id)
  );
  // A resignation names its heir explicitly, even over a surviving teammate.
  // An empty list means the resigning captain chose Nobody.
  const recipients = forcedRecipients
    ? forcedRecipients.filter((id) => world.playerRecords.has(id) && playerHasFlagship(world, id))
    : teammate ? [teammate] : activeCredits;
  const remaining = shipsForOwner(world, ownerId).filter((candidate) => candidate.id !== ship.id);
  const units = remaining.map((candidate) => ({
    id: candidate.id,
    value: shipAssetValue(world, candidate),
  }));
  const owner = world.owners.get(ownerId);
  const money = settings.elimination.inheritMoney ? owner?.money ?? 0 : 0;
  if (recipients.length > 0) {
    const shipsFor = distributeByValue(units, recipients);
    const moneyFor = splitMoney(money, recipients);
    for (const recipientId of recipients) {
      const ids = shipsFor.get(recipientId) ?? [];
      for (const id of ids) {
        const candidate = remaining.find((entry) => entry.id === id);
        if (candidate) giveShipToPlayer(world, candidate, recipientId);
      }
      const share = moneyFor.get(recipientId) ?? 0;
      const receiver = world.owners.get(recipientId);
      if (receiver && share > 0) receiver.money += share;
      if (world.playerRecords.has(recipientId)) {
        const pieces = share > 0 ? ` (and ${share} pieces)` : "";
        pushNotice(world, recipientId, `You received ${ids.length} ships${pieces}`);
      }
      const recipientRecord = world.playerRecords.get(recipientId);
      if (recipientRecord) recipientRecord.stats.shipsCaptured += ids.length;
    }
    elimination.heirIds = recipients;
    elimination.shipsGiven = units.length;
    elimination.moneyGiven = money;
  } else {
    for (const candidate of remaining) abandonForInheritance(world, ownerId, candidate);
  }

  // 3F: ports follow the same heir or victor rules as the ships. With no
  // recipient they become unowned and keep their tier.
  const ownedPortIds = portsForPlayer(world, ownerId);
  if (ownedPortIds.length > 0) {
    const entries = ownedPortIds
      .map((portId) => {
        const port = world.ports.get(portId);
        const state = world.portBattles.get(portId);
        return port && state ? { port: battlePort(port), state } : null;
      })
      .filter((entry): entry is { port: PortBattlePort; state: PortBattle } => entry !== null);
    const assignments = eliminatePorts(entries, null, recipients);
    for (const assignment of assignments) {
      const state = world.portBattles.get(assignment.portId);
      if (!state) continue;
      state.ownerId = assignment.ownerId;
      if (assignment.ownerId) {
        world.portOwners.set(assignment.portId, assignment.ownerId);
        pushNotice(world, assignment.ownerId, `You received the port ${world.ports.get(assignment.portId)?.name ?? ""}.`);
      } else {
        world.portOwners.delete(assignment.portId);
      }
    }
  }
  void alliedPlayerIds;

  world.fleetModels.delete(ownerId);
  world.fleetCommands.delete(ownerId);
  world.controlGroups.delete(ownerId);
  world.shipCommands.delete(ship.id);
  if (owner) owner.money = 0;
  if (world.flagshipLost.some((event) => event.shipId === ship.id) === false) {
    world.flagshipLost.push({ ownerId, shipId: ship.id, atGameMs: world.gameMs });
    pushCombatEvent(world, { kind: "flagshipLost", x: ship.x, y: ship.y, shipId: ship.id });
  }

  const byNames = elimination.byIds.length > 0
    ? elimination.byIds.map((id) => `${playerName(world, id)} (${world.playerRecords.get(id)?.navy ?? "unknown"})`).join(", ")
    : "no one";
  const publicText = `Captain ${record.name} (${record.navy}) was eliminated by ${byNames}`;
  for (const otherId of world.playerRecords.keys()) {
    pushNotice(world, otherId, publicText);
    pushBattleLog(world, otherId, `${publicText}.`);
  }
  pushNotice(world, ownerId,
    `Your flagship ${ship.name} was ${reasonText(reason)}. You are out of the game.`);
  if (elimination.heirIds.length > 0) {
    const heirs = elimination.heirIds.map((id) => playerName(world, id)).join(", ");
    pushNotice(world, ownerId, `Your remaining ${elimination.shipsGiven} ships went to ${heirs}.`);
  } else if (remaining.length > 0) {
    pushNotice(world, ownerId, "Your remaining ships were abandoned.");
  }

  eliminateNavyIfNeeded(world, record.navy);
  finishGame(world);
  return true;
}

/** Resign is final and sends the flagship and all property to the chosen player. */
export function resignPlayer(
  world: World,
  playerId: string,
  recipientId: string | null,
): boolean {
  const record = world.playerRecords.get(playerId);
  const ship = record?.flagshipId
    ? shipsForOwner(world, playerId).find((candidate) => candidate.id === record.flagshipId)
    : null;
  if (!record || !ship || record.eliminated || world.gameOver) return false;
  if (recipientId !== null) {
    if (recipientId === playerId || !world.playerRecords.has(recipientId)) return false;
    const recipient = world.playerRecords.get(recipientId);
    if (!recipient || recipient.eliminated) return false;
  }
  removeFromOwner(world, playerId, ship.id);
  if (recipientId) {
    giveShipToPlayer(world, ship, recipientId);
    // The flagship still belongs to the eliminated player for the loss rules;
    // it simply already rests with its new owner.
    ship.isFlagship = true;
  } else {
    abandonForInheritance(world, playerId, ship);
  }
  const result = handleFlagshipLoss(
    world,
    playerId,
    ship,
    "resigned",
    recipientId,
    recipientId ? [recipientId] : [],
  );
  ship.isFlagship = false;
  const recipientRecord = recipientId ? world.playerRecords.get(recipientId) : null;
  if (recipientRecord) recipientRecord.stats.shipsCaptured += 1;
  return result;
}

/** Weather is a later hook; the loss path already exists and is testable. */
export function loseFlagshipToWeather(world: World, playerId: string): boolean {
  const record = world.playerRecords.get(playerId);
  const ship = record?.flagshipId
    ? shipsForOwner(world, playerId).find((candidate) => candidate.id === record.flagshipId)
    : null;
  if (!record || !ship) return false;
  removeFromOwner(world, playerId, ship.id);
  ship.abandoned = true;
  ship.crew = 0;
  ship.damage.crew = 0;
  ship.damage.hull = 0;
  world.abandonedShips.push(ship);
  return handleFlagshipLoss(world, playerId, ship, "weather", null);
}

function minCrew(ship: Ship): number {
  return minimumCrewFor(ship.fullCrew);
}

/** Crew transfer between two of the player's ships, within 300 m. */
export function previewCrewTransfer(
  world: World,
  playerId: string,
  donorId: unknown,
  receiverId: unknown,
  amount: unknown,
): { ok: boolean; message: string } {
  if (typeof donorId !== "string" || typeof receiverId !== "string") {
    return { ok: false, message: "Choose two of your ships." };
  }
  const fleet = shipsForOwner(world, playerId);
  const donor = fleet.find((ship) => ship.id === donorId);
  const receiver = fleet.find((ship) => ship.id === receiverId);
  if (!donor || !receiver || donor === receiver) return { ok: false, message: "Choose two of your ships." };
  if (!withinRange(donor, receiver, settings.combat.transferRangeM)) {
    return { ok: false, message: "Ships must be within 300 m." };
  }
  const wanted = typeof amount === "number" ? amount : 0;
  const result = transferCrew(donor, receiver, wanted);
  return { ok: result.ok, message: result.problem ?? "" };
}

export function transferPlayerCrew(
  world: World,
  playerId: string,
  donorId: unknown,
  receiverId: unknown,
  amount: unknown,
): boolean {
  const check = previewCrewTransfer(world, playerId, donorId, receiverId, amount);
  if (!check.ok) {
    pushNotice(world, playerId, check.message);
    return false;
  }
  const fleet = shipsForOwner(world, playerId);
  const donor = fleet.find((ship) => ship.id === donorId)!;
  const receiver = fleet.find((ship) => ship.id === receiverId)!;
  const result = transferCrew(donor, receiver, amount as number);
  donor.crew = result.donorCrew;
  receiver.crew = result.receiverCrew;
  syncDamageCrew(donor);
  syncDamageCrew(receiver);
  if (receiver.crew >= minCrew(receiver)) receiver.hadMinimumCrew = true;
  pushNotice(world, playerId, `Moved ${Math.floor(amount as number)} crew.`);
  return true;
}

/** The Board sheet's odds; the server uses the real numbers. */
export function boardingOddsFor(
  world: World,
  playerId: string,
  shipId: unknown,
  targetId: unknown,
): number | null {
  if (typeof shipId !== "string" || typeof targetId !== "string") return null;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  const target = shipEntry(world, targetId)?.ship;
  if (!ship || !target || ship.surrendered || ship.abandoned || target.abandoned ||
    (!target.isNpc && target.navy === ship.navy)) {
    return null;
  }
  if (!ownerCanSeeShip(world, playerId, target)) return null;
  return boardingOdds(boardingStrength(ship.crew, { quality: shipResearchModifiers(ship).boardingStrength }), boardingStrength(target.crew));
}

/** Start the Board order: close to 60 m, then grapple. */
function boardingOwnerId(world: World, ship: Ship): string {
  return shipEntry(world, ship.id)?.ownerId ?? "";
}

function boardingAbeamPoint(target: Ship, side: 1 | -1, aheadKm = 0): { x: number; y: number } {
  const abeamKm = settings.combat.boardingAbeamM / 1_000;
  const beam = target.headingRad + side * Math.PI / 2;
  return {
    x: target.x + Math.sin(beam) * abeamKm + Math.sin(target.headingRad) * aheadKm,
    y: target.y - Math.cos(beam) * abeamKm - Math.cos(target.headingRad) * aheadKm,
  };
}

/** The side of the target this ship is already on; chosen once for the approach. */
function boardingSideFor(ship: Ship, target: Ship): 1 | -1 {
  const bearing = Math.atan2(ship.x - target.x, -(ship.y - target.y));
  return shortestTurnDegrees(target.headingRad, bearing) >= 0 ? 1 : -1;
}

function boardingPredictedPoint(ship: Ship, target: Ship): { x: number; y: number } {
  if (target.speedKnots < 0.2) return { x: target.x, y: target.y };
  const spec = shipSpecFor(ship);
  const shipKmPerSecond = Math.max(0.001, spec.cruiseKnots * 1.852 / 3600);
  const distanceKm = Math.hypot(target.x - ship.x, target.y - ship.y);
  const seconds = Math.min(
    settings.combat.boardingInterceptCapGameSeconds,
    distanceKm / shipKmPerSecond,
  );
  const targetKmPerSecond = target.speedKnots * 1.852 / 3600;
  return {
    x: target.x + Math.sin(target.headingRad) * targetKmPerSecond * seconds,
    y: target.y - Math.cos(target.headingRad) * targetKmPerSecond * seconds,
  };
}

/** Plan a long boarding leg with the normal route and tacking code. */
function planBoardingGoal(
  world: World,
  ship: Ship,
  point: { x: number; y: number },
  nowRealSeconds: number,
  force = false,
): void {
  const ownerId = boardingOwnerId(world, ship);
  const lastPlan = ship.boardingLastPlanRealMs;
  const currentGoal = ship.route?.goal ?? (ship.order ? { x: ship.order.x, y: ship.order.y } : null);
  const goalMovedM = currentGoal
    ? Math.hypot(currentGoal.x - point.x, currentGoal.y - point.y) * 1000
    : Infinity;
  if (!force && lastPlan !== undefined &&
    nowRealSeconds * 1000 - lastPlan < settings.combat.boardingInterceptSeconds * 1000 &&
    ship.order) return;
  // A stopped target's point does not move; keep the planned tacking route.
  if (!force && ship.route && currentGoal && goalMovedM < settings.combat.boardingReplanDistanceM) return;
  // Re-planning a moving intercept must not throw away the way already on the
  // ship; with eased acceleration that would stop it every couple of seconds.
  const carriedSpeedKnots = ship.speedKnots;
  ship.route = null;
  ship.order = null;
  if (isInsideMapFrame(point.x, point.y) && !isLandAt(point.x, point.y)) {
    installRoute(world, ownerId, ship, point, "point", null);
    if (!ship.order) ship.order = { type: "sailTo", x: point.x, y: point.y };
  }
  ship.speedKnots = carriedSpeedKnots;
  ship.boardingLastPlanRealMs = nowRealSeconds * 1000;
}

/** A close-range point ahead of the target, so the hull eases parallel. */
function planBoardingClose(
  world: World,
  ship: Ship,
  target: Ship,
  side: 1 | -1,
  aheadKm: number,
): void {
  const point = boardingAbeamPoint(target, side, aheadKm);
  ship.route = null;
  if (isInsideMapFrame(point.x, point.y) && !isLandAt(point.x, point.y)) {
    ship.order = { type: "sailTo", x: point.x, y: point.y };
  }
}

function boardingFailure(world: World, ship: Ship, reason: string): void {
  const ownerId = boardingOwnerId(world, ship);
  pushNotice(world, ownerId, reason);
  pushBattleLog(world, ownerId, reason);
  clearBoarding(world, ship);
  ship.route = null;
  holdPosition(ship);
}

function startBoardingApproach(
  world: World,
  ship: Ship,
  target: Ship,
  nowRealSeconds: number,
): void {
  ship.boardingShipId = target.id;
  ship.boardingAttacker = true;
  ship.boardingApproachStartedRealMs = nowRealSeconds * 1000;
  ship.boardingStuckSinceRealMs = null;
  ship.boardingLastDistanceM = Math.hypot(target.x - ship.x, target.y - ship.y) * 1000;
  ship.boardingBestDistanceM = ship.boardingLastDistanceM;
  ship.boardingLastProgressRealMs = nowRealSeconds * 1000;
  ship.boardingIronsSinceRealMs = null;
  ship.boardingTurningBackSinceRealMs = null;
  // The side is chosen when the ship is close enough to be clearly on one
  // side. Choosing it at 3 km from directly astern picks the wrong beam.
  ship.boardingSide = undefined;
  ship.boardingStep = "intercepting";
  ship.boardingForcedHeadingRad = undefined;
  ship.boardingPowerKnots = undefined;
  target.boardingShipId = ship.id;
  target.boardingAttacker = false;
  ship.battleOrder = "capture";
  world.shipCommands.delete(ship.id);
  world.engagements.delete(ship.id);
  planBoardingGoal(world, ship, boardingPredictedPoint(ship, target), nowRealSeconds, true);
}

/** Start the Board order: intercept, close alongside, then grapple. */
export function orderBoarding(
  world: World,
  playerId: string,
  shipId: unknown,
  targetId: unknown,
): boolean {
  if (world.gameOver || typeof shipId !== "string" || typeof targetId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  const targetEntry = shipEntry(world, targetId);
  if (!ship || !targetEntry || !world.players.has(playerId)) return false;
  const target = targetEntry.ship;
  if ((!target.isNpc && target.navy === ship.navy) || target.abandoned || target.surrendered) {
    pushNotice(world, playerId, target.abandoned
      ? "Use Claim on an abandoned ship."
      : target.surrendered ? "Use Accept on a surrendered ship." : "That ship cannot be boarded.");
    return false;
  }
  if (!ownerCanSeeShip(world, playerId, target)) return false;
  if (ship.boardingShipId) cancelBoarding(world, playerId, ship.id);
  if (target.boardingShipId) return false;
  clearEngagement(world, ship.id);
  clearRun(ship);
  ship.stationSpeedLimit = undefined;
  ship.hoveTo = false;
  ship.route = null;
  ship.battleOrder = "capture";
  const initialDistanceM = Math.hypot(target.x - ship.x, target.y - ship.y) * 1000;
  const headingDifferenceDeg = Math.abs(shortestTurnDegrees(ship.headingRad, target.headingRad));
  const speedDifferenceKnots = Math.abs(ship.speedKnots - target.speedKnots);
  if (
    initialDistanceM <= settings.combat.boardingRangeM &&
    headingDifferenceDeg <= settings.combat.boardingMaxHeadingDifferenceDeg &&
    speedDifferenceKnots <= settings.combat.boardingSpeedMatchKnots
  ) {
    const problem = boardingProblem({
      distanceM: initialDistanceM,
      speedDifferenceKnots,
      targetSurrendered: target.surrendered,
      targetAbandoned: target.abandoned,
      targetSinking: target.damage.hull <= 0,
      attackerCrew: ship.crew,
      attackerFullCrew: ship.fullCrew,
      seaState: 0,
    });
    if (!problem) {
      world.shipCommands.delete(ship.id);
      startBoardingApproach(world, ship, target, combatRealSeconds(world));
      beginBoarding(world, ship, target, combatRealSeconds(world));
      pushBattleLog(world, playerId, `Your ${ship.name} is closing to board the ${target.name}.`);
      return true;
    }
  }
  startBoardingApproach(world, ship, target, combatRealSeconds(world));
  pushBattleLog(world, playerId, `Your ${ship.name} is closing to board the ${target.name}.`);
  return true;
}

export function cancelBoarding(world: World, playerId: string, shipId: unknown): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || !ship.boardingShipId) return false;
  if (world.boardingFights.has(ship.id)) return false;
  clearBoarding(world, ship);
  holdPosition(ship);
  return true;
}

/** Auto-board starts only under the AGREED conditions. */
function updateAutoBoarding(world: World): void {
  for (const engagement of [...world.engagements.values()]) {
    if (engagement.objective !== "capture") continue;
    const ship = shipEntry(world, engagement.shipId)?.ship;
    const target = shipEntry(world, engagement.targetShipId)?.ship;
    if (!ship || !target || ship.autoBoard === false || ship.boardingShipId) continue;
    if (target.abandoned || target.surrendered) continue;
    const odds = boardingOdds(boardingStrength(ship.crew, { quality: shipResearchModifiers(ship).boardingStrength }), boardingStrength(target.crew));
    const percents = damagePercents(target.damage, damageCapacities(shipSpecFor(target)));
    if (autoBoardingAllowed({
      objective: "capture",
      odds,
      targetCrewShare: percents.crew / 100,
      targetSailsShare: percents.sails / 100,
      targetMastsShare: percents.masts / 100,
      autoBoard: true,
    })) {
      orderBoarding(world, engagement.ownerId, ship.id, target.id);
    }
  }
}

export function setAutoBoard(world: World, playerId: string, shipId: unknown, enabled: unknown): boolean {
  if (typeof shipId !== "string" || typeof enabled !== "boolean") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship) return false;
  ship.autoBoard = enabled;
  return true;
}

/** The same toggle for every member of a saved fleet. */
export function setFleetAutoBoard(
  world: World,
  playerId: string,
  fleetId: unknown,
  enabled: unknown,
): boolean {
  if (typeof fleetId !== "string" || typeof enabled !== "boolean") return false;
  const fleet = fleetFor(world, playerId, fleetId);
  if (!fleet) return false;
  for (const ship of shipsForOwner(world, playerId)) {
    if (fleet.members.includes(ship.id)) ship.autoBoard = enabled;
  }
  return true;
}


function beginBoarding(world: World, attacker: Ship, defender: Ship, nowRealSeconds: number): void {
  const attackerEntry = shipEntry(world, attacker.id);
  const defenderEntry = shipEntry(world, defender.id);
  if (!attackerEntry || !defenderEntry) return;
  const result = boardingCasualties({
    attackerCrew: attacker.crew,
    defenderCrew: defender.crew,
    attackerStrength: boardingStrength(attacker.crew, { quality: shipResearchModifiers(attacker).boardingStrength }),
    defenderStrength: boardingStrength(defender.crew),
    random: world.combatRandom,
  });
  const seconds = settings.combat.boardingDefaultSeconds;
  world.boardingFights.set(attacker.id, {
    attackerId: attacker.id,
    defenderId: defender.id,
    attackerOwnerId: attackerEntry.ownerId,
    defenderOwnerId: defenderEntry.ownerId,
    startedRealMs: nowRealSeconds * 1000,
    endsRealMs: (nowRealSeconds + seconds) * 1000,
    winner: result.winner,
    attackerLost: result.attackerLost,
    defenderLost: result.defenderLost,
    capturedCrew: result.capturedCrew,
    applied: false,
    fullSeconds: seconds,
  });
  attacker.speedKnots = 0;
  defender.speedKnots = 0;
  attacker.order = null;
  defender.order = null;
  attacker.route = null;
  defender.route = null;
  attacker.stationSpeedLimit = undefined;
  defender.stationSpeedLimit = undefined;
  clearEngagement(world, attacker.id);
  clearEngagement(world, defender.id);
  pushCombatEvent(world, { kind: "boarding", x: defender.x, y: defender.y, shipId: defender.id });
  for (const id of [attackerEntry.ownerId, defenderEntry.ownerId]) {
    if (world.players.has(id)) pushNotice(world, id, `Boarding begun: ${attacker.name} and ${defender.name}.`);
  }
}

function updateBoarding(world: World, nowRealSeconds: number, windFromDeg: number): void {
  for (const { ship } of allShips(world)) {
    if (!ship.boardingShipId || !ship.boardingAttacker || world.boardingFights.has(ship.id)) continue;
    const target = shipEntry(world, ship.boardingShipId)?.ship;
    if (!target || target.abandoned || target.surrendered) {
      clearBoarding(world, ship);
      continue;
    }
    const ownerId = boardingOwnerId(world, ship);
    const distanceM = Math.hypot(target.x - ship.x, target.y - ship.y) * 1000;
    const speedDifferenceKnots = Math.abs(ship.speedKnots - target.speedKnots);
    const headingDifferenceDeg = Math.abs(shortestTurnDegrees(ship.headingRad, target.headingRad));
    const startedMs = ship.boardingApproachStartedRealMs ?? nowRealSeconds * 1000;
    const elapsedSeconds = nowRealSeconds - startedMs / 1000;
    const spec = shipSpecFor(ship);

    if (elapsedSeconds >= settings.combat.boardingApproachTimeoutSeconds) {
      boardingFailure(world, ship, "Could not reach in time");
      continue;
    }

    // Track the best distance, so a slow tack is not mistaken for being stuck.
    const best = ship.boardingBestDistanceM ?? distanceM;
    if (distanceM < best - 2) {
      ship.boardingBestDistanceM = distanceM;
      ship.boardingLastProgressRealMs = nowRealSeconds * 1000;
    } else if (ship.boardingBestDistanceM === undefined) {
      ship.boardingBestDistanceM = distanceM;
      ship.boardingLastProgressRealMs = nowRealSeconds * 1000;
    }
    const lastProgress = ship.boardingLastProgressRealMs ?? nowRealSeconds * 1000;
    // Once alongside, pivoting onto the target's heading can take several
    // seconds with the eased helm even though the approach is working. Do not
    // mistake that alignment pause for being stuck.
    const reachedAlongside = (ship.boardingBestDistanceM ?? Infinity) <=
      settings.combat.boardingAlongsideRangeM;
    if (
      !reachedAlongside &&
      nowRealSeconds - lastProgress / 1000 >= settings.combat.boardingNoProgressSeconds
    ) {
      const faster = target.speedKnots > spec.cruiseKnots + 0.5;
      boardingFailure(world, ship, faster
        ? "Cannot reach: target is faster"
        : "Could not reach in time");
      continue;
    }

    const irons = ship.speedKnots < 0.2 && distanceM > settings.combat.boardingRangeM;
    if (irons) {
      ship.boardingIronsSinceRealMs ??= nowRealSeconds * 1000;
      if (nowRealSeconds - (ship.boardingIronsSinceRealMs ?? nowRealSeconds * 1000) / 1000 >=
        settings.combat.boardingIronsSeconds) {
        boardingFailure(world, ship, "Cannot reach: in irons");
        continue;
      }
    } else {
      ship.boardingIronsSinceRealMs = null;
    }

    if (target.speedKnots > spec.cruiseKnots + 0.5 && distanceM > settings.combat.boardingClosingRangeM) {
      boardingFailure(world, ship, "Cannot reach: target is faster");
      continue;
    }

    // Do not board until the pair is slow enough, close enough and parallel.
    if (
      distanceM <= settings.combat.boardingRangeM &&
      speedDifferenceKnots <= settings.combat.boardingSpeedMatchKnots &&
      headingDifferenceDeg <= settings.combat.boardingMaxHeadingDifferenceDeg
    ) {
      const problem = boardingProblem({
        distanceM,
        speedDifferenceKnots,
        targetSurrendered: target.surrendered,
        targetAbandoned: target.abandoned,
        targetSinking: target.damage.hull <= 0,
        attackerCrew: ship.crew,
        attackerFullCrew: ship.fullCrew,
        seaState: 0,
      });
      if (!problem) {
        ship.route = null;
        ship.order = null;
        ship.stationSpeedLimit = undefined;
        ship.boardingForcedHeadingRad = undefined;
        ship.boardingPowerKnots = undefined;
        ship.boardingStep = "boarding";
        beginBoarding(world, ship, target, nowRealSeconds);
        continue;
      }
    }

    const bearingToTarget = Math.atan2(target.x - ship.x, -(target.y - ship.y));
    const offBowDeg = Math.abs(shortestTurnDegrees(ship.headingRad, bearingToTarget));
    const lastDistance = ship.boardingLastDistanceM ?? distanceM;
    if (distanceM > lastDistance + 0.5 && distanceM < settings.combat.boardingOvershootRangeM) {
      ship.boardingStuckSinceRealMs ??= nowRealSeconds * 1000;
    } else {
      ship.boardingStuckSinceRealMs = null;
    }
    const growingFor = ship.boardingStuckSinceRealMs === null
      ? 0
      : nowRealSeconds - ship.boardingStuckSinceRealMs / 1000;
    // A stopped hull alongside can pivot on the spot; turning away would only
    // restart the approach. Only a hull still carrying way needs to go round.
    // A parallel hull sliding past the target's beam is still on a boarding
    // course; only a hull pointing across the bearing needs to go round again.
    const wrongWay = distanceM > settings.combat.boardingRangeM &&
      distanceM < settings.combat.boardingTurnBackRangeM &&
      offBowDeg > settings.combat.boardingTurnBackAngleDeg &&
      headingDifferenceDeg > settings.combat.boardingMaxHeadingDifferenceDeg &&
      ship.speedKnots > 1;
    if (growingFor >= settings.combat.boardingOvershootSeconds || wrongWay) {
      ship.boardingTurningBackSinceRealMs ??= nowRealSeconds * 1000;
    }
    ship.boardingLastDistanceM = distanceM;

    // Once stopped alongside, cancel any old turn-back timer: the hull can
    // pivot in place instead of starting another retreat loop.
    if (
      distanceM <= settings.combat.boardingAlongsideRangeM &&
      ship.speedKnots < 1
    ) {
      ship.boardingTurningBackSinceRealMs = null;
    }

    if (ship.boardingTurningBackSinceRealMs !== null && ship.boardingTurningBackSinceRealMs !== undefined) {
      const turningFor = nowRealSeconds - ship.boardingTurningBackSinceRealMs / 1000;
      if (turningFor < settings.combat.boardingTurnBackSeconds) {
        ship.boardingStep = "turning back to board";
        ship.stationSpeedLimit = undefined;
        ship.boardingForcedHeadingRad = undefined;
        ship.boardingPowerKnots = undefined;
        // Pull away first: an order back onto a target only 5 m away would
        // arrive immediately and leave the ship unable to turn.
        const away = Math.atan2(ship.x - target.x, -(ship.y - target.y));
        const retreat = {
          x: target.x + Math.sin(away) * 0.45,
          y: target.y - Math.cos(away) * 0.45,
        };
        planBoardingGoal(world, ship, retreat, nowRealSeconds, true);
        continue;
      }
      ship.boardingTurningBackSinceRealMs = null;
    }

    if (distanceM > settings.combat.boardingClosingRangeM) {
      ship.boardingStep = "intercepting";
      if (ship.order && ship.route) {
        const goalBearing = Math.atan2(ship.order.x - ship.x, -(ship.order.y - ship.y));
        if (angleOffWindDeg(goalBearing, windFromDeg) < spec.closestAngleDeg) {
          const leg = (ship.route.index ?? 0) + 1;
          ship.boardingStep = `tacking upwind (leg ${leg > 1 ? leg : 2})`;
        }
      }
      ship.stationSpeedLimit = undefined;
      ship.boardingForcedHeadingRad = undefined;
      ship.boardingPowerKnots = undefined;
      planBoardingGoal(world, ship, boardingPredictedPoint(ship, target), nowRealSeconds);
      continue;
    }

    if (distanceM > settings.combat.boardingAlongsideRangeM) {
      ship.boardingSide ??= boardingSideFor(ship, target);
      ship.boardingStep = "closing";
      const point = boardingAbeamPoint(target, ship.boardingSide, 0);
      ship.boardingForcedHeadingRad = Math.atan2(point.x - ship.x, -(point.y - ship.y));
      ship.boardingPowerKnots = Math.max(
        0.8,
        target.speedKnots + settings.combat.boardingClosingSpeedBonusKnots,
      );
      ship.stationSpeedLimit = undefined;
      planBoardingClose(world, ship, target, ship.boardingSide, 0);
      continue;
    }

    // Alongside: steer a little ahead on the chosen beam so the headings ease
    // parallel, and never snap speed to the target.
    ship.boardingSide ??= boardingSideFor(ship, target);
    ship.boardingStep = "alongside";
    ship.stationSpeedLimit = undefined;
    if (distanceM > settings.combat.boardingRangeM) {
      // Still outside grapple range: slide onto the chosen beam at low speed.
      const point = boardingAbeamPoint(target, ship.boardingSide, 0);
      ship.boardingForcedHeadingRad = Math.atan2(point.x - ship.x, -(point.y - ship.y));
      ship.boardingPowerKnots = Math.max(0.8, target.speedKnots + 0.5);
      planBoardingClose(world, ship, target, ship.boardingSide, 0);
    } else {
      // Close enough: stop (or match a moving target) and pivot onto its heading.
      ship.boardingForcedHeadingRad = target.headingRad;
      ship.boardingPowerKnots = target.speedKnots > 0.2 ? target.speedKnots + 0.4 : 0;
      planBoardingClose(world, ship, target, ship.boardingSide, 0.40);
    }
  }

  for (const [attackerId, fight] of [...world.boardingFights]) {
    const attacker = shipEntry(world, attackerId)?.ship;
    const defender = shipEntry(world, fight.defenderId)?.ship;
    if (!attacker || !defender) {
      world.boardingFights.delete(attackerId);
      continue;
    }
    if (nowRealSeconds * 1000 < fight.endsRealMs) continue;
    fight.applied = true;
    attacker.crew = Math.max(0, attacker.crew - fight.attackerLost);
    defender.crew = Math.max(0, defender.crew - fight.defenderLost);
    syncDamageCrew(attacker);
    syncDamageCrew(defender);
    if (fight.winner === "attacker") {
      const captured = defender.crew;
      if (takePrize(world, defender, fight.defenderOwnerId, fight.attackerOwnerId,
        shipsForOwner(world, fight.attackerOwnerId)[0]?.navy ?? attacker.navy)) {
        defender.crew = 0;
        defender.capturedCrew = captured;
        defender.capturedChoiceDeadlineRealMs =
          combatRealSeconds(world) * 1000 + settings.combat.capturedChoiceSeconds * 1000;
        defender.hadMinimumCrew = false;
        if (world.gameOver && defender.capturedCrew) {
          defender.crew = defender.capturedCrew;
          defender.capturedCrew = 0;
          defender.capturedChoiceDeadlineRealMs = null;
          defender.hadMinimumCrew = true;
        }
        syncDamageCrew(defender);
        pushNotice(world, fight.attackerOwnerId, `You captured the ${defender.name}.`);
        pushNotice(world, fight.defenderOwnerId, `Your ship ${defender.name} was boarded and taken.`);
        pushBattleLog(world, fight.attackerOwnerId, `Your ${attacker.name} captured the ${defender.name}.`);
      }
    } else {
      pushNotice(world, fight.defenderOwnerId, `You beat off the boarding of ${defender.name}.`);
      pushNotice(world, fight.attackerOwnerId, `Your boarding of ${defender.name} failed.`);
      pushBattleLog(world, fight.attackerOwnerId, `Your ${attacker.name} lost the boarding of ${defender.name}.`);
    }
    const odds = boardingOdds(
      boardingStrength(attacker.crew, { quality: shipResearchModifiers(attacker).boardingStrength }),
      boardingStrength(defender.crew),
    );
    recordWorldEvent(world, "boarding",
      `${attacker.classId} vs ${defender.classId}: ${fight.winner}, ` +
      `odds ${Math.round(odds * 20) * 5}%, losses ${fight.attackerLost}/${fight.defenderLost}`, {
        audience: playersSeeingPoint(world, defender.x, defender.y, [
          fight.attackerOwnerId,
          fight.defenderOwnerId,
        ]),
        data: {
          attackerClass: attacker.classId,
          defenderClass: defender.classId,
          odds: Math.round(odds * 20) * 5,
          result: fight.winner,
          attackerLost: fight.attackerLost,
          defenderLost: fight.defenderLost,
        },
      });
    pushCombatEvent(world, { kind: "boarding", x: defender.x, y: defender.y, shipId: defender.id });
    clearBoarding(world, attacker);
    clearBoarding(world, defender);
    world.boardingFights.delete(attackerId);
    attacker.speedKnots = 0;
    defender.speedKnots = 0;
    holdPosition(attacker);
    if (!defender.abandoned) holdPosition(defender);
  }
}

/** Apply Join / Kill / Take prisoners to one captured prize. */
export function chooseCapturedCrew(
  world: World,
  playerId: string,
  shipId: unknown,
  choice: unknown,
  prisonerCount = 0,
): boolean {
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship || !(ship.capturedCrew && ship.capturedCrew > 0)) return false;
  const wanted: CapturedChoice = choice === "join" || choice === "kill" || choice === "prisoners"
    ? choice
    : capturedChoiceAfterTimeout(null);
  const plan = capturedCrewPlan(
    ship.capturedCrew,
    ship.fullCrew,
    wanted,
    typeof prisonerCount === "number" ? prisonerCount : 0,
  );
  if (plan.problem) pushNotice(world, playerId, plan.problem);
  ship.capturedCrew = 0;
  ship.capturedChoiceDeadlineRealMs = null;
  if (wanted === "kill") {
    ship.crew = 0;
    ship.hadMinimumCrew = false;
  } else {
    ship.crew = Math.max(0, ship.crew + plan.join);
    ship.prisoners = (ship.prisoners ?? 0) + plan.prisoners;
    const captorRecord = world.playerRecords.get(playerId);
    if (captorRecord) captorRecord.stats.prisonersTaken += plan.prisoners;
    if (ship.crew >= minCrew(ship)) ship.hadMinimumCrew = true;
  }
  syncDamageCrew(ship);
  pushNotice(world, playerId, wanted === "kill"
    ? `Captured crew of ${ship.name} were killed.`
    : wanted === "prisoners"
      ? `${plan.prisoners} prisoners taken; ${plan.join} joined.`
      : `Captured crew joined ${ship.name}.`);
  return true;
}

function updateCapturedChoices(world: World, nowRealSeconds: number): void {
  for (const { ship } of allShips(world)) {
    if (!ship.capturedCrew || ship.capturedCrew <= 0) continue;
    const deadline = ship.capturedChoiceDeadlineRealMs;
    if (deadline !== null && deadline !== undefined && nowRealSeconds * 1000 < deadline) continue;
    const ownerId = shipEntry(world, ship.id)?.ownerId ?? "";
    if (ownerId && world.players.has(ownerId)) {
      chooseCapturedCrew(world, ownerId, ship.id, "join");
    }
  }
}

/** Claim an abandoned hull with crew from one of the player's ships. */
export function claimPlayerShip(
  world: World,
  playerId: string,
  prizeId: unknown,
  donorId: unknown,
): boolean {
  if (world.gameOver || typeof prizeId !== "string" || typeof donorId !== "string") return false;
  const prize = world.abandonedShips.find((ship) => ship.id === prizeId);
  const donor = shipsForOwner(world, playerId).find((ship) => ship.id === donorId);
  if (!prize || !donor) return false;
  const fleet = shipsForOwner(world, playerId);
  const result = claimAbandoned({
    abandoned: prize.abandoned === true,
    fleetCount: fleet.length,
    inRange: withinRange(donor, prize, settings.combat.transferRangeM),
    donor,
    prize: { crew: prize.crew, fullCrew: prize.fullCrew },
  });
  if (!result.ok) {
    pushNotice(world, playerId, result.problem ?? "Claim refused.");
    return false;
  }
  donor.crew = result.donorCrew;
  prize.crew = result.prizeCrew;
  syncDamageCrew(donor);
  syncDamageCrew(prize);
  if (!takePrize(world, prize, "", playerId, fleet[0]?.navy ?? prize.navy)) return false;
  prize.hadMinimumCrew = true;
  syncDamageCrew(prize);
  pushCombatEvent(world, { kind: "claim", x: prize.x, y: prize.y, shipId: prize.id });
  pushNotice(world, playerId, `Claimed ${prize.name}.`);
  pushBattleLog(world, playerId, `You claimed the abandoned ${prize.name}.`);
  return true;
}

/** Hand prisoners over at a usable port for the AGREED bounty. */
export function handOverPrisoners(
  world: World,
  playerId: string,
  shipId: unknown,
  portId: unknown,
): boolean {
  if (typeof shipId !== "string" || typeof portId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  const owner = world.owners.get(playerId);
  if (!ship || !owner || ship.dockedPortId !== portId) return false;
  const port = world.ports.get(portId);
  if (!port || !portUsableForBuying(world, port, playerId)) return false;
  const count = Math.max(0, Math.floor(ship.prisoners ?? 0));
  if (count <= 0) return false;
  const money = prisonerBounty(count);
  owner.money += money;
  const captor = world.playerRecords.get(playerId);
  if (captor) captor.stats.moneyEarned += money;
  ship.prisoners = 0;
  pushNotice(world, playerId, `Handed over ${count} prisoners for ${money} pieces.`);
  return true;
}

function abandonNow(world: World, ownerId: string, ship: Ship): void {
  if (ship.abandoned) return;
  clearBoarding(world, ship);
  ship.abandoned = true;
  ship.hadMinimumCrew = true;
  ship.route = null;
  ship.order = null;
  ship.stationSpeedLimit = undefined;
  ship.speedKnots = 0;
  ship.battleOrder = undefined;
  ship.surrendered = false;
  // Tell the former owner before the last-ship cleanup removes the player.
  if (world.players.has(ownerId)) {
    pushNotice(world, ownerId, `Your ship ${ship.name} was abandoned`);
    pushBattleLog(world, ownerId, `Your ship ${ship.name} was abandoned.`);
  }
  recordWorldEvent(world, "abandonment", `${ship.classId} abandoned`, {
    audience: playersSeeingPoint(world, ship.x, ship.y, [ownerId]),
    data: { shipClass: ship.classId, owner: ownerId },
  });
  removeFromOwner(world, ownerId, ship.id);
  for (const [shipId, engagement] of [...world.engagements]) {
    if (shipId === ship.id || engagement.targetShipId === ship.id) clearEngagement(world, shipId);
  }
  const groups = world.controlGroups.get(ownerId);
  if (groups) {
    for (const ids of Object.values(groups)) {
      const index = ids.indexOf(ship.id);
      if (index >= 0) ids.splice(index, 1);
    }
  }
  world.abandonedShips.push(ship);
  const wasFlagship = ship.isFlagship === true;
  const record = world.playerRecords.get(ownerId);
  if (record && !wasFlagship) record.stats.shipsLost += 1;
  if (wasFlagship && record) {
    handleFlagshipLoss(world, ownerId, ship, "abandoned");
  }
  ship.isFlagship = false;
}

function updateAbandonment(world: World, dtGameSeconds: number): void {
  for (const { ownerId, ship } of allShips(world)) {
    if (ownerId === "" || ship.abandoned || ship.deliveryPortId) continue;
    // Ignition empties the ship on purpose. It is a burning hulk, not an
    // abandoned prize, and must stay in its owner's fleet until it sinks.
    if (ship.fireShip?.ignited) continue;
    if (ship.crew >= minCrew(ship)) ship.hadMinimumCrew = true;
    if (ship.capturedCrew && ship.capturedCrew > 0) continue;
    if (shouldAbandon({
      crew: ship.crew,
      fullCrew: ship.fullCrew,
      hadMinimumCrew: ship.hadMinimumCrew,
      abandoned: false,
    })) {
      abandonNow(world, ownerId, ship);
    }
  }
  const gameHours = dtGameSeconds / 3600;
  const lost = new Set<string>();
  for (const ship of world.abandonedShips) {
    ship.damage.hull = abandonedHullAfter(ship.damage.hull, shipSpecFor(ship).hull, gameHours);
    if (ship.damage.hull <= 0) lost.add(ship.id);
  }
  if (lost.size > 0) {
    for (const ship of world.abandonedShips) {
      if (!lost.has(ship.id)) continue;
      const nowMs = combatRealSeconds(world) * 1000;
      world.sinkingShips.push({ ship, ownerId: "", startedRealMs: nowMs, state: startSinking(nowMs) });
      pushCombatEvent(world, { kind: "sunk", x: ship.x, y: ship.y, shipId: ship.id });
    }
    world.abandonedShips = world.abandonedShips.filter((ship) => !lost.has(ship.id));
  }
}


/** Fires, fire fighting, spread, explosions and blast damage. */
function updateFires(world: World, dtGameSeconds: number): void {
  const seconds = dtGameSeconds / settings.time.sailingTimeScale;
  const sunk = new Set<string>();
  for (const { ownerId, ship } of allShips(world)) {
    const fire = ship.fire ?? { burning: false, strength: 0 };
    ship.fire = fire;
    if (!fire.burning) continue;
    const spec = shipSpecFor(ship);
    const damage = fireDamage(fire.strength, spec.hull, spec.crew, seconds);
    if (ship.fireShip?.ignited) {
      // A fire ship is consumed deliberately. Its full hull burn lasts the
      // Draft 200 seconds even though ordinary fire alone would take longer.
      damage.hullLoss = Math.max(
        damage.hullLoss,
        (spec.hull / settings.ships.fireShips.burnSeconds) * Math.max(0, seconds),
      );
    }
    if (ship.fireStartedByOwnerId && ship.fireStartedByNavy) {
      noteDamageCredit(world, ship, ship.fireStartedByOwnerId, ship.fireStartedByNavy,
        combatRealSeconds(world) * 1000 + 0);
    }
    ship.damage.hull = Math.max(0, ship.damage.hull - damage.hullLoss);
    ship.crew = Math.max(0, ship.crew - damage.crewLoss);
    syncDamageCrew(ship);
    const crewPct = crewPercent(ship.damage, damageCapacities(spec));
    const fought = fightFire(fire, crewPct, ship.stores.repairMaterials, seconds);
    ship.stores.repairMaterials = Math.max(0, ship.stores.repairMaterials - fought.materialsUsed);
    ship.fire = { burning: fought.burning, strength: fought.strength };
    if (!fought.burning) {
      pushCombatEvent(world, { kind: "fireOut", x: ship.x, y: ship.y, shipId: ship.id });
      if (ownerId && world.players.has(ownerId)) {
        pushNotice(world, ownerId, "Fire out");
        pushBattleLog(world, ownerId, `Fire out aboard ${ship.name}.`);
      }
    }
    if (ship.damage.hull <= 0) sunk.add(ship.id);
    const explosion = explosionChance(spec.hull, ship.damage.hull, seconds);
    if (explosion > 0 && world.combatRandom() < explosion) {
      ship.crew = 0;
      ship.damage.crew = 0;
      ship.damage.hull = 0;
      world.explodedShips.add(ship.id);
      sunk.add(ship.id);
      pushCombatEvent(world, { kind: "explosion", x: ship.x, y: ship.y, shipId: ship.id });
      for (const other of allShips(world)) {
        if (other.ship.id === ship.id) continue;
        if (Math.hypot(other.ship.x - ship.x, other.ship.y - ship.y) * 1000 > settings.combat.blastRangeM) continue;
        const blast = explosionBlast(shipSpecFor(other.ship).hull, other.ship.fullCrew, true);
        other.ship.damage.hull = Math.max(0, other.ship.damage.hull - blast.hullLoss);
        other.ship.crew = Math.max(0, other.ship.crew - blast.crewLoss);
        syncDamageCrew(other.ship);
        if (other.ship.damage.hull <= 0) sunk.add(other.ship.id);
      }
      if (ownerId && world.players.has(ownerId)) {
        pushNotice(world, ownerId, "Ship exploded");
        pushBattleLog(world, ownerId, `Your ${ship.name} exploded.`);
      }
    }
  }

  // Spread to any ship within 100 m, including friends. A burning target is skipped.
  for (const source of allShips(world)) {
    if (!source.ship.fire?.burning) continue;
    const spreadTargets = world.spatial
      ? world.spatial.query(source.ship.x, source.ship.y, settings.combat.fireSpreadRangeM / 1000 + 0.02)
      : allShips(world).map(({ ownerId, ship }) => ({ ownerId, ship, x: ship.x, y: ship.y }));
    for (const target of spreadTargets) {
      if (target.ship.id === source.ship.id || target.ship.fire?.burning) continue;
      const distanceM = Math.hypot(target.ship.x - source.ship.x, target.ship.y - source.ship.y) * 1000;
      const chance = fireSpreadChance({
        strength: source.ship.fire.strength,
        seconds,
        bearingRad: bearingRad(source.ship, target.ship),
        windFromDeg: settings.weather.windFromDeg,
        targetBurning: false,
        inRange: distanceM <= settings.combat.fireSpreadRangeM,
      });
      if (chance <= 0 || world.combatRandom() >= chance) continue;
      target.ship.fire = { burning: true, strength: settings.combat.fireStartStrength };
      recordWorldEvent(world, "fireSpread",
        `fire spread ${source.ship.classId} to ${target.ship.classId}`, {
          audience: playersSeeingPoint(world, target.ship.x, target.ship.y, [
            source.ownerId,
            ...(target.ownerId ? [target.ownerId] : []),
          ]),
          data: { shipClass: target.ship.classId },
        });
      pushCombatEvent(world, {
        kind: "fireStarted", x: target.ship.x, y: target.ship.y, shipId: target.ship.id,
      });
      if (target.ownerId && world.players.has(target.ownerId)) {
        pushNotice(world, target.ownerId, "Fire aboard");
      }
    }
  }
  if (sunk.size > 0) removeSunkShips(world, sunk);
}

/** A greyed sinking hull is removed after the agreed 20 seconds. */
function updateSinkingShips(world: World): void {
  const nowMs = combatRealSeconds(world) * 1000;
  world.sinkingShips = world.sinkingShips.filter((entry) => !sinkingComplete(entry.state, nowMs));
}

/** Test/dev helper: abandoned hulls about 2 km from the player's start. */
export function spawnTestAbandoned(
  world: World,
  playerId: string,
  spec: string,
): number {
  if (world.kind === "normal") return 0;
  const leader = shipsForOwner(world, playerId)[0];
  if (!leader) return 0;
  const parts = spec.split(",").map((part) => part.trim()).filter(Boolean);
  let made = 0;
  for (const part of parts) {
    const [rawClass, rawCount] = part.split(":");
    const classId = rawClass ? parseShipClass(rawClass) : null;
    const count = rawCount && /^\d+$/.test(rawCount) ? Number(rawCount) : 0;
    if (!classId || count < 1) return -1;
    for (let index = 0; index < count; index += 1) {
      const point = enemySpawnPoint(leader, 2, Math.PI / 2 + index * 0.12);
      const ship = createShip(
        `abandoned-${world.nextShipId++}`,
        classId,
        point.x,
        point.y,
        leader.headingRad,
        world.navy,
        `Abandoned ${classId}`,
      );
      ship.crew = 0;
      ship.damage.crew = 0;
      ship.damage.hull = Math.max(1, ship.damage.hull * 0.7);
      ship.hadMinimumCrew = true;
      ship.abandoned = true;
      ship.fire = { burning: false, strength: 0 };
      world.abandonedShips.push(ship);
      made += 1;
    }
  }
  if (made > 0) pushNotice(world, playerId, `Spawned ${made} abandoned ship${made === 1 ? "" : "s"}, about 2 km east.`);
  return made;
}

/** Test/dev helper: set every dummy enemy's crew to a percent of full. */
export function setTestEnemyCrew(world: World, percent: number): number {
  if (world.kind === "normal" || !Number.isFinite(percent)) return 0;
  let changed = 0;
  for (const ship of world.botFleets.get("TEST-ENEMY") ?? []) {
    ship.crew = Math.max(1, Math.round(ship.fullCrew * Math.max(0, Math.min(100, percent)) / 100));
    ship.damage.crew = ship.crew;
    if (ship.crew >= minCrew(ship)) ship.hadMinimumCrew = true;
    changed += 1;
  }
  return changed;
}

/** Test/dev helper: set the selected ship alight. */
export function setTestFire(world: World, playerId: string, shipId: unknown): boolean {
  if (world.kind === "normal") return false;
  if (typeof shipId !== "string") return false;
  const ship = shipsForOwner(world, playerId).find((candidate) => candidate.id === shipId);
  if (!ship) return false;
  ship.fire = { burning: true, strength: settings.combat.fireStartStrength };
  pushCombatEvent(world, { kind: "fireStarted", x: ship.x, y: ship.y, shipId: ship.id });
  pushNotice(world, playerId, "Fire aboard");
  return true;
}

function updateFlagshipDanger(world: World): void {
  for (const record of world.playerRecords.values()) {
    if (record.eliminated || !record.flagshipId) continue;
    const ship = shipsForOwner(world, record.id).find((candidate) => candidate.id === record.flagshipId);
    if (!ship) continue;
    const spec = shipSpecFor(ship);
    const hullShare = spec.hull > 0 ? ship.damage.hull / spec.hull : 0;
    const grappling = [...world.boardingFights.values()].some((fight) =>
      fight.attackerId === ship.id || fight.defenderId === ship.id
    );
    if (hullShare > settings.elimination.flagshipDangerHullShare &&
        ship.fire?.burning !== true && !grappling) continue;
    pushNoticeOnce(world, record.id, ship.id, "flagshipDanger", "Your flagship is in danger");
  }
}

function buildSpatialGrid(world: World): SpatialGrid<{ ownerId: string; ship: Ship; x: number; y: number }> {
  const grid = new SpatialGrid<{ ownerId: string; ship: Ship; x: number; y: number }>(0.1);
  world.shipIndex = new Map();
  for (const { ownerId, ship } of allShips(world)) {
    grid.insert({ ownerId, ship, x: ship.x, y: ship.y });
    world.shipIndex.set(ship.id, { ownerId, ship });
  }
  return grid;
}

/**
 * Keep hulls apart. Close ships are steered away and slowed; a hard positional
 * push guarantees the 40 m minimum even when both ships are stopped or their
 * helms are locked by boarding. Grappled pairs are left at their 45-60 m
 * spacing so a boarding fight cannot be shoved apart by traffic.
 */
function separateShips(world: World, dtGameSeconds: number): boolean {
  const grid = buildSpatialGrid(world);
  world.spatial = grid;
  const grappled = new Set<string>();
  for (const fight of world.boardingFights.values()) {
    grappled.add(fight.attackerId);
    grappled.add(fight.defenderId);
  }
  const sinking = new Set(world.sinkingShips.map((entry) => entry.ship.id));
  const entries = allShips(world).filter(({ ship }) =>
    !ship.dockedPortId && !ship.deliveryPortId && !sinking.has(ship.id),
  );
  const pushes = new Map<string, { x: number; y: number }>();
  const nearPairs: Array<[Ship, Ship]> = [];
  const minKm = settings.fleets.separationMinM / 1000;
  const avoidKm = settings.fleets.separationAvoidM / 1000;
  const slowKm = settings.fleets.separationSlowM / 1000;
  const maxTurn = settings.fleets.separationTurnDegPerGameSecond * Math.max(0, dtGameSeconds) * Math.PI / 180;
  for (const { ship } of entries) {
    const neighbours = grid.query(ship.x, ship.y, avoidKm + 1e-6);
    for (const other of neighbours) {
      const mate = other.ship;
      if (mate.id <= ship.id) continue;
      if (mate.dockedPortId || mate.deliveryPortId || sinking.has(mate.id)) continue;
      const dx = mate.x - ship.x;
      const dy = mate.y - ship.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= avoidKm) continue;
      if (grappled.has(ship.id) && grappled.has(mate.id)) continue;
      nearPairs.push([ship, mate]);
      if (distance < slowKm) {
        const cap = settings.fleets.separationSlowKnots;
        ship.speedKnots = Math.min(ship.speedKnots, cap);
        mate.speedKnots = Math.min(mate.speedKnots, cap);
      }
      if (distance > 1e-6) {
        // A hove-to or anchored hull must not swing every tick just because a
        // neighbour is inside the avoid band. Only steer hulls that are under
        // way; the hard push below still protects stopped ships.
        if (ship.speedKnots > 0.2) {
          const away = Math.atan2(-dx, dy);
          const turn = shortestTurnDegrees(ship.headingRad, away) * Math.PI / 180;
          ship.headingRad += Math.max(-maxTurn, Math.min(maxTurn, turn));
        }
        if (mate.speedKnots > 0.2) {
          const awayMate = Math.atan2(dx, -dy);
          const turnMate = shortestTurnDegrees(mate.headingRad, awayMate) * Math.PI / 180;
          mate.headingRad += Math.max(-maxTurn, Math.min(maxTurn, turnMate));
        }
      }
      if (distance < minKm) {
        const need = (minKm + settings.fleets.separationClearanceM / 1000 - distance) / 2;
        if (need > 0) {
          const ux = distance > 1e-6 ? dx / distance : 0;
          const uy = distance > 1e-6 ? dy / distance : 1;
          const a = pushes.get(ship.id) ?? { x: 0, y: 0 };
          const b = pushes.get(mate.id) ?? { x: 0, y: 0 };
          a.x -= ux * need;
          a.y -= uy * need;
          b.x += ux * need;
          b.y += uy * need;
          pushes.set(ship.id, a);
          pushes.set(mate.id, b);
        }
      }
    }
  }
  for (const { ship } of entries) {
    const push = pushes.get(ship.id);
    if (!push) continue;
    const x = ship.x + push.x;
    const y = ship.y + push.y;
    if (isInsideMapFrame(x, y) && !isLandAt(x, y)) {
      ship.x = x;
      ship.y = y;
    }
  }
  if (pushes.size === 0) return false;
  // Several close neighbours can cancel part of one another's push. Only the
  // pairs that were already inside the floor can matter: pushes move hulls
  // apart, never together. Correct those pairs directly instead of rebuilding
  // the grid and rescanning the whole battle.
  const floorKm = settings.fleets.separationMinM / 1000 +
    settings.fleets.separationClearanceM / 1000;
  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false;
    for (const [ship, mate] of nearPairs) {
      const dx = mate.x - ship.x;
      const dy = mate.y - ship.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= floorKm) continue;
      const need = (floorKm - distance) / 2;
      const ux = distance > 1e-6 ? dx / distance : 0;
      const uy = distance > 1e-6 ? dy / distance : 1;
      const ax = ship.x - ux * need;
      const ay = ship.y - uy * need;
      if (isInsideMapFrame(ax, ay) && !isLandAt(ax, ay)) {
        ship.x = ax;
        ship.y = ay;
        moved = true;
      }
      const bx = mate.x + ux * need;
      const by = mate.y + uy * need;
      if (isInsideMapFrame(bx, by) && !isLandAt(bx, by)) {
        mate.x = bx;
        mate.y = by;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return true;
}

/** Last-resort floor for a boarding approach, which runs after the main pass. */
function enforceBoardingSpacing(world: World): void {
  const floorKm = settings.fleets.separationMinM / 1000 +
    settings.fleets.separationClearanceM / 1000;
  const grappling = new Set<string>();
  for (const fight of world.boardingFights.values()) {
    grappling.add(fight.attackerId);
    grappling.add(fight.defenderId);
  }
  for (const { ship } of allShips(world)) {
    const target = ship.boardingShipId ? shipEntry(world, ship.boardingShipId)?.ship : undefined;
    if (!target || grappling.has(ship.id) || ship.dockedPortId || ship.deliveryPortId) continue;
    const dx = target.x - ship.x;
    const dy = target.y - ship.y;
    const distance = Math.hypot(dx, dy);
    if (distance >= floorKm) continue;
    const need = (floorKm - distance) / 2;
    const ux = distance > 1e-6 ? dx / distance : 0;
    const uy = distance > 1e-6 ? dy / distance : 1;
    ship.x -= ux * need;
    ship.y -= uy * need;
    target.x += ux * need;
    target.y += uy * need;
  }
}

export function stepWorld(
  world: World,
  dtGameSeconds: number,
  windFromDeg: number = world.windFromDeg,
): void {
  if (world.gameOver) return;
  for (const playerId of world.fleets.keys()) {
    syncPlayerFleets(world, playerId);
  }
  updateNpcs(world);
  for (const { ship } of allShips(world)) ship.formationStation = false;
  prepareShipCommands(world);
  prepareFleetCommands(world);
  const coastIntervalMs = settings.coastSafety.intervalRealSeconds * 1000 *
    settings.time.sailingTimeScale;
  if (world.gameMs - world.lastCoastSafetyGameMs >= coastIntervalMs) {
    updateCoastSafety(world, windFromDeg);
    world.lastCoastSafetyGameMs = world.gameMs;
  }
  applyStances(world);
  updateEngagements(world);

  for (const [playerId, fleet] of world.fleets) {
    for (const ship of fleet) {
      const fromX = ship.x;
      const fromY = ship.y;
      stepOwnerShip(world, playerId, ship, dtGameSeconds, windFromDeg);
      noteDistance(world, playerId, fromX, fromY, ship);
    }
  }

  // TEMP-DEBUG: load-test ships use the same movement path as players.
  for (const [ownerId, fleet] of world.botFleets) {
    for (const ship of fleet) {
      stepOwnerShip(world, ownerId, ship, dtGameSeconds, windFromDeg);
    }
  }
  for (const ship of world.npcShips) {
    if (ship.abandoned) continue;
    stepOwnerShip(world, NPC_OWNER, ship, dtGameSeconds, windFromDeg);
  }
  updateTows(world);

  const separationMovedShips = separateShips(world, dtGameSeconds);
  updateFleetCommands(world);
  updateShipCommands(world);
  updateStuckRoutes(world);
  // Formation and special orders can change the tower's limit after the tow
  // pass. Make both hulls agree on the final pair speed for this tick.
  syncTowedSpeeds(world);
  if (separationMovedShips) world.spatial = buildSpatialGrid(world);
  resolveCombat(world);
  updateAutoBoarding(world);
  updateBoarding(world, combatRealSeconds(world), windFromDeg);
  if (allShips(world).some(({ ship }) => ship.boardingShipId)) {
    enforceBoardingSpacing(world);
  }
  updateCapturedChoices(world, combatRealSeconds(world));
  updateRuns(world);
  updateFires(world, dtGameSeconds);
  updateAbandonment(world, dtGameSeconds);
  updateRepairs(world, dtGameSeconds);
  updatePortRepairs(world, dtGameSeconds);
  updateFlagshipDanger(world);
  updateSinkingShips(world);
  recordFleetPaths(world);
  refreshPredictedRoutes(world, windFromDeg);
  refreshBotOrders(world);
  updateTradeRoutes(world);
  recordManoeuvreChanges(world);
  world.tick += 1;
  // Integer milliseconds avoid a slowly drifting clock. A tick always adds the
  // same amount, and nothing is added while the room has no players.
  const elapsedMs = Number.isFinite(dtGameSeconds)
    ? Math.round(Math.max(0, dtGameSeconds) * 1000)
    : 0;
  world.gameMs += elapsedMs;
  world.gameSeconds = world.gameMs / 1000;
  recordJourneys(world);
  updateHunger(world, dtGameSeconds);
  updatePortEconomy(world);
  updateCrewPools(world, dtGameSeconds);
  deliverReadyShips(world);
  stepPortBattles(world, dtGameSeconds);
  updatePortIncome(world);
  updateFog(world);
  tryWaitingShips(world);
}

/** Advance each player's one active route line by a small shared budget. */
function refreshPredictedRoutes(world: World, windFromDeg: number): void {
  if (world.gameOver) return;
  for (const [playerId, fleet] of world.fleets) {
    const owner = world.owners.get(playerId);
    if (!owner?.routeLineEnabled) {
      for (const member of fleet) world.routePredictions.delete(member.id);
      continue;
    }
    if (!owner.selectedShipId) continue;
    let ship = fleet.find((candidate) => candidate.id === owner.selectedShipId);
    if (!ship) continue;
    // A selected formation member still shows its leader's one line.
    if (ship.fleetId && !ship.detached) {
      const formation = [...fleetMapFor(world, playerId).values()]
        .find((candidate) => candidate.id === ship!.fleetId);
      const leader = formation
        ? fleet.find((candidate) => candidate.id === formation.leaderId)
        : undefined;
      if (leader) ship = leader;
    }
    refreshOnePrediction(world, playerId, ship, windFromDeg);
  }
}

function refreshOnePrediction(world: World, playerId: string, ship: Ship, windFromDeg: number): void {
  const route = ship.route;
  if (!route) {
    world.routePredictions.delete(ship.id);
    return;
  }
  const spec = shipSpecFor(ship);
  const performanceData = shipPerformance(spec, ship.damage, windFromDeg);
  const speedFactor = speedForHeading(spec, ship.headingRad, windFromDeg);
  const turnRate = performanceData.turnRateDegPerSecond;
  let cached = world.routePredictions.get(ship.id);
  const activeJob = cached?.job;
  const activeJobWindChanged = activeJob && cached &&
    Math.abs(((windFromDeg - cached.windFromDeg + 540) % 360) - 180) >
      settings.route.predictionWindChangeDeg;
  if (activeJob && activeJobWindChanged) {
    // A job computed for another wind would finish with stale dots. Drop it
    // and start again from the current ship position and wind.
    world.routePredictions.delete(ship.id);
    cached = undefined;
  } else if (activeJob && cached) {
    advancePredictionJob(activeJob, settings.route.predictionBudgetMs, 500);
    // The first line has no old path to show; draw the growing job instead.
    if (!activeJob.done && cached && cached.points.length <= 1) {
      cached.points = predictionSendPoints(activeJob.points);
    }
    if (activeJob.done) {
      const path = jobPath(activeJob);
      world.routePredictions.set(ship.id, {
        points: path.reached ? path.points : [],
        routeTick: route.plannedTick,
        windFromDeg,
        windSpeedKnots: world.windSpeedKnots,
        computedGameMs: world.gameMs,
        speedFactor,
        turnRate,
        reached: path.reached,
        truncated: path.truncated,
      });
    }
    return;
  }
  const windChanged = !cached ||
    Math.abs(((windFromDeg - cached.windFromDeg + 540) % 360) - 180) >
      settings.route.predictionWindChangeDeg;
  const windSpeedChanged = !cached || Math.abs(world.windSpeedKnots - cached.windSpeedKnots) >
    Math.max(1, cached.windSpeedKnots) * settings.route.predictionWindSpeedChangeShare;
  const performanceChanged = !cached ||
    Math.abs(speedFactor - cached.speedFactor) >
      Math.max(0.1, Math.abs(cached.speedFactor)) * settings.route.predictionPerformanceChangeShare ||
    Math.abs(turnRate - cached.turnRate) >
      Math.max(0.01, cached.turnRate) * settings.route.predictionPerformanceChangeShare;
  const offLine = cached && cached.points.length > 1 &&
    distanceToPathKm({ x: ship.x, y: ship.y }, cached.points) > settings.route.predictionOffLineKm;
  const stale = !cached || cached.routeTick !== route.plannedTick ||
    (world.gameMs - cached.computedGameMs) / 1000 >= settings.route.predictionRefreshGameSeconds ||
    windChanged || windSpeedChanged || performanceChanged || offLine;
  if (!stale) return;
  // Keep the old points visible while the replacement job runs.
  const job = createPredictionJob(ship, route, windFromDeg);
  world.routePredictions.set(ship.id, {
    points: cached?.points?.length ? cached.points : predictionSendPoints(job.points),
    routeTick: route.plannedTick,
    windFromDeg: cached?.windFromDeg ?? windFromDeg,
    windSpeedKnots: cached?.windSpeedKnots ?? world.windSpeedKnots,
    computedGameMs: world.gameMs,
    speedFactor: cached?.speedFactor ?? speedFactor,
    turnRate: cached?.turnRate ?? turnRate,
    reached: cached?.reached ?? true,
    truncated: cached?.truncated ?? false,
    job,
  });
  advancePredictionJob(job, settings.route.predictionBudgetMs, 500);
  const entry = world.routePredictions.get(ship.id);
  if (!entry) return;
  if (job.done) {
    const path = jobPath(job);
    entry.points = path.reached ? path.points : [];
    entry.reached = path.reached;
    entry.truncated = path.truncated;
    entry.windFromDeg = windFromDeg;
    entry.windSpeedKnots = world.windSpeedKnots;
    entry.computedGameMs = world.gameMs;
    delete entry.job;
  } else if (entry.points.length <= 1) {
    entry.points = predictionSendPoints(job.points);
  }
}

function distanceToPathKm(point: MapPoint, path: ReadonlyArray<MapPoint>): number {
  let best = Infinity;
  for (let index = 0; index + 1 < path.length; index += 1) {
    const a = path[index]!;
    const b = path[index + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length > 1e-12
      ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length))
      : 0;
    best = Math.min(best, Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)));
  }
  return best;
}

/** Batteries, port attacks, repairs, builds, capture and docked ships. */
function stepPortBattles(world: World, dtGameSeconds: number): void {
  const nowReal = combatRealSeconds(world);
  const clock = gameClockAt(world.gameMs);
  const same = (a: string, b: string): boolean => sameSide(world, a, b);
  const sunk = new Set<string>();

  // Ships firing at a port this tick. A landed shot marks the aggressor.
  for (const [shipId, portId] of world.portAttackTargets) {
    const entry = shipEntry(world, shipId);
    const ship = entry?.ship;
    const port = world.ports.get(portId);
    const state = world.portBattles.get(portId);
    if (!ship || !port || !state || ship.damage.hull <= 0 || ship.dockedPortId) {
      world.portAttackTargets.delete(shipId);
      continue;
    }
    const distance = Math.hypot(ship.x - port.anchorage.x, ship.y - port.anchorage.y);
    if (distance > settings.ports.battle.engageRangeKm + 0.05) continue;
    if (nowReal < ship.reloadReadyRealSeconds || ship.stores.ammunition <= 0) continue;
    const spec = shipSpecFor(ship);
    const portFireResearch = shipResearchModifiers(ship);
    const result = resolveFiring({
      spec,
      damage: createShipDamage(spec),
      targetClass: ship.classId,
      distanceKm: distance,
      targetBearingRad: bearingRad(ship, { x: port.anchorage.x, y: port.anchorage.y }),
      headingRad: ship.headingRad,
      ammunitionTonnes: ship.stores.ammunition,
      objective: "sink",
      random: world.combatRandom,
      hitChanceMultiplier: portFireResearch.hitChance,
      chainDamageMultiplier: portFireResearch.chainGrape,
      grapeDamageMultiplier: portFireResearch.chainGrape,
      grapeRangeKm: portFireResearch.grapeRangeM / 1_000,
    });
    if (!result.fired) continue;
    ship.stores.ammunition = Math.max(0, ship.stores.ammunition - result.ammunitionUsed);
    ship.reloadStartedRealSeconds = nowReal;
    ship.reloadReadyRealSeconds = nowReal +
      reloadRealSeconds(spec, crewPercent(ship.damage, damageCapacities(spec)));
    if (result.hits > 0) {
      const healthBefore = state.health;
      damagePort(state, battlePort(port), entry!.ownerId, result.pounds, nowReal);
      const hullLost = Math.max(0, healthBefore - state.health);
      pushCombatEvent(world, { kind: "portHit", x: port.anchorage.x, y: port.anchorage.y });
      pushBattleLog(world, entry!.ownerId, `Your ships hit ${port.name}: ${Math.round(result.pounds)} lb landed.`);
      recordWorldEvent(world, "portAttack",
        `${port.name}: ${Math.round(result.pounds)} lb, health ${Math.round(state.health)}`, {
          audience: playersSeeingPoint(world, port.anchorage.x, port.anchorage.y, [entry!.ownerId]),
          data: {
            port: port.id,
            pounds: result.pounds,
            hullLost,
            health: state.health,
            tier: state.tier,
          },
        });
      if (state.ownerId) {
        pushNoticeOnce(world, state.ownerId, port.id, "portAttack", `Port ${port.name} is under attack`);
      }
      if (state.health <= 0) {
        const firstHit = world.recorder.find((event) =>
          event.kind === "portAttack" && event.data?.port === port.id);
        const silencedAfterMs = firstHit ? Math.max(0, Date.now() - firstHit.realMs) : 0;
        recordWorldEvent(world, "portSilenced",
          `${port.name} silenced after ${(silencedAfterMs / 1000).toFixed(1)}s`, {
            audience: playersSeeingPoint(world, port.anchorage.x, port.anchorage.y, [entry!.ownerId]),
            data: { port: port.id, silencedAfterMs },
          });
        pushCombatEvent(world, { kind: "portSilenced", x: port.anchorage.x, y: port.anchorage.y });
        if (state.ownerId) pushNoticeOnce(world, state.ownerId, port.id, "portSilenced", `Port ${port.name} silenced`);
      }
    }
  }

  // Repairs and builds happen even while the port is quiet.
  for (const port of PLACED_PORTS) {
    const state = world.portBattles.get(port.id);
    if (!state) continue;
    if (tickPortBuild(state, battlePort(port), world.gameMs) && state.ownerId) {
      pushNotice(world, state.ownerId, `${port.name} is now tier ${state.tier}.`);
    }
    const before = state.health;
    repairPort(battlePort(port), state, dtGameSeconds, nowReal);
    if (state.health > 0 && before <= 0) {
      pushCombatEvent(world, { kind: "portFire", x: port.anchorage.x, y: port.anchorage.y });
    }
  }

  // Batteries fire after the ships, only at marked aggressors in range.
  const targets = allShips(world)
    .filter(({ ownerId, ship }) => ownerId !== "" && !ship.deliveryPortId && !ship.dockedPortId)
    .map(({ ownerId, ship }) => ({
      id: ship.id,
      ownerId,
      x: ship.x,
      y: ship.y,
      guns: shipSpecFor(ship).guns,
      ammunition: ship.stores.ammunition,
      crewShare: ship.fullCrew > 0 ? ship.crew / ship.fullCrew : 0,
      abandoned: ship.abandoned,
      surrendered: ship.surrendered,
      dockedPortId: ship.dockedPortId,
      damage: ship.damage,
    }));
  for (const port of PLACED_PORTS) {
    const state = world.portBattles.get(port.id);
    if (!state || state.health <= 0) continue;
    const ready = world.portBatteryReady.get(port.id) ?? 0;
    if (nowReal < ready) continue;
    const batteryNavy = state.ownerId ? navyForPlayer(world, state.ownerId) : null;
    const batteryLevels = batteryNavy ? researchStateForNavy(world, batteryNavy).levels : new Map<string, number>();
    const batteryModifiers = computeResearchModifiers(batteryLevels);
    const shots = firePortBatteries(
      state,
      battlePort(port),
      targets,
      nowReal,
      world.combatRandom,
      same,
      batteryModifiers.hitChance,
      hotShotLevel(batteryLevels) > 0 ? batteryModifiers.hotShotChance : 0,
    );
    if (shots.length === 0) continue;
    world.portBatteryReady.set(
      port.id,
      nowReal + settings.ports.battle.reloadGameMinutes * 60 / settings.time.sailingTimeScale,
    );
    let anyHit = false;
    for (const shot of shots) {
      if (!shot.hit) continue;
      anyHit = true;
      const target = shipEntry(world, shot.shipId)?.ship;
      if (!target) continue;
      target.damage.hull = Math.max(0, target.damage.hull - shot.pounds);
      target.lastAttackedRealMs = nowReal * 1000;
      if (shot.fire && target.damage.hull > 0) {
        target.fire = { burning: true, strength: settings.combat.fireStartStrength };
        pushCombatEvent(world, { kind: "fireStarted", x: target.x, y: target.y, shipId: target.id });
        if (world.players.has(target.id)) pushNotice(world, target.id, "Fire aboard");
      }
      if (target.damage.hull <= 0) sunk.add(target.id);
      if (state.ownerId) {
        pushBattleLog(world, state.ownerId, `${port.name} hit ${target.name} for ${shot.pounds} lb.`);
      }
    }
    if (anyHit) pushCombatEvent(world, { kind: "portFire", x: port.anchorage.x, y: port.anchorage.y });
  }
  removeSunkShips(world, sunk);

  // One side holding alone at zero health takes the port after 300 seconds.
  const captureShips = allShips(world)
    .filter(({ ownerId }) => world.players.has(ownerId))
    .map(({ ownerId, ship }) => ({
      id: ship.id,
      ownerId,
      x: ship.x,
      y: ship.y,
      guns: shipSpecFor(ship).guns,
      ammunition: ship.stores.ammunition,
      crewShare: ship.fullCrew > 0 ? ship.crew / ship.fullCrew : 0,
      abandoned: ship.abandoned,
      surrendered: ship.surrendered,
      drifting: false,
      grappled: world.boardingFights.has(ship.id),
      dockedPortId: ship.dockedPortId,
    }));
  for (const port of PLACED_PORTS) {
    const state = world.portBattles.get(port.id);
    if (!state) continue;
    const status = tickPortCapture(
      battlePort(port),
      state,
      captureShips,
      {
        paused: false,
        gameHour: clock.hour,
        sameSide: same,
      },
      dtGameSeconds / settings.time.sailingTimeScale,
      world.captureHoldRealSeconds,
    );
    if (!status.capturedBy) continue;
    const previousOwner = state.ownerId;
    world.portOwners.set(port.id, status.capturedBy);
    world.portIncomeNextGameMs.set(port.id, world.gameMs + portIncomeCycleGameMs());
    const capturedLevels = new Map(world.portResearch.get(port.id) ?? []);
    if (previousOwner) {
      const previousNavy = navyForPlayer(world, previousOwner);
      if (previousNavy) {
        for (const [id, level] of researchStateForNavy(world, previousNavy).levels) {
          capturedLevels.set(id, Math.max(capturedLevels.get(id) ?? 0, level));
        }
      }
    }
    if (state.tier > 0) capturedLevels.set("fortification", state.tier);
    world.portResearch.set(port.id, capturedLevels);
    const captorNavy = navyForPlayer(world, status.capturedBy);
    if (captorNavy) {
      const captorState = researchStateForNavy(world, captorNavy);
      const award = awardPortCapture(captorState, port.id, port.size);
      world.research.set(captorNavy, award.state);
      pushNotice(world, status.capturedBy,
        `Port taken: ${port.name} (+${award.awarded} research points).`);
      unlockResearchFromCapture(world, status.capturedBy, capturedLevels);
    }
    pushCombatEvent(world, { kind: "portCaptured", x: port.anchorage.x, y: port.anchorage.y });
    recordWorldEvent(world, "portCaptured",
      `${port.name} captured by ${status.capturedBy} after ${Math.round(state.capture?.seconds ?? 0)}s hold`, {
        audience: playersSeeingPoint(world, port.anchorage.x, port.anchorage.y, [status.capturedBy]),
        data: {
          port: port.id,
          tier: state.tier,
          holdSeconds: Math.round(state.capture?.seconds ?? 0),
        },
      });
    const docked = allShips(world)
      .filter(({ ship }) => ship.dockedPortId === port.id)
      .map(({ ownerId, ship }) => ({
        ship,
        ownerId,
        fightBack:
          (ship.stance === "engage" || ship.stance === "fightIfAttacked") &&
          ship.crew >= ship.fullCrew * 0.1 &&
          shipSpecFor(ship).guns > 0,
        flagship: ship.isFlagship === true,
      }));
    const result = resolveDockedShips(
      docked.map(({ ship, ownerId, fightBack, flagship }) => ({
        id: ship.id,
        ownerId,
        fightBack,
        flagship,
      })),
      status.capturedBy,
    );
    for (const captured of result.captured) {
      const ship = docked.find((entry) => entry.ship.id === captured.id)?.ship;
      if (ship) {
        giveShipToPlayer(world, ship, status.capturedBy);
        ship.crew = ship.fullCrew;
        syncDamageCrew(ship);
        if (ship.research?.fitted && ship.research.fitted.size > 0) {
          unlockResearchFromCapture(world, status.capturedBy, ship.research.fitted);
        }
      }
    }
    for (const pushed of result.pushedOut) {
      const ship = docked.find((entry) => entry.ship.id === pushed.id)?.ship;
      if (!ship) continue;
      const dx = ship.x - port.anchorage.x;
      const dy = ship.y - port.anchorage.y;
      const length = Math.hypot(dx, dy) || 1;
      ship.dockedPortId = null;
      ship.x = port.anchorage.x + (dx / length) * settings.ports.battle.dockedPushKm;
      ship.y = port.anchorage.y + (dy / length) * settings.ports.battle.dockedPushKm;
      ship.order = null;
      ship.route = null;
      ship.speedKnots = 0;
      pushNotice(world, pushed.ownerId, "Your docked ship was pushed out.");
    }
    pushNotice(world, status.capturedBy, `Port ${port.name} captured.`);
    if (previousOwner && previousOwner !== status.capturedBy) {
      pushNotice(world, previousOwner, `Port ${port.name} captured by ${playerName(world, status.capturedBy)}.`);
    }
  }
}

/** Normalise a heading in radians to whole compass degrees. */
function headingDegrees(headingRad: number): number {
  return Math.round(((headingRad * RAD) % 360 + 360) % 360) % 360;
}

/**
 * Turn the world into the update one player may see.
 *
 * This is the ONLY function that world information may leave through. The
 * server sends its result and nothing else; when hidden information arrives,
 * this is the one place that filters it.
 */
export function visibleStateFor(
  world: World,
  playerId: string,
  blockLookup?: ReadonlyMap<string, ChartBlock>,
  maxBlocks: number = settings.fog.maxBlocksPerMessage,
  includeFleet = true,
): StateMessage {
  const own = shipsForOwner(world, playerId);
  const ownIds = new Set(own.map((ship) => ship.id));
  const activeOwn = own.filter((ship) => !ship.deliveryPortId);
  const clock = gameClockAt(world.gameMs);
  const daylight = settings.fog.nightSightEnabled ? (world.testDaylight ?? clock.daylight) : 1;
  const moon = world.testMoonPhase ?? moonPhase(world.gameMs).phase;
  const sightByOwn = new Map<Ship, number>();
  for (const ship of activeOwn) {
    sightByOwn.set(ship, sightRangeKm(
      { daySightKm: shipSightRadiusKm(ship), lightsOn: false },
      daylight,
      moon,
      false,
    ));
  }
  const maxSightKm = Math.max(settings.fog.sightRangeKm,
    ...activeOwn.map((ship) => sightByOwn.get(ship) ?? settings.fog.sightRangeKm));
  const ownGrid = new SpatialGrid<Ship>(maxSightKm);
  for (const ship of activeOwn) ownGrid.insert(ship);
  const seesPoint = (x: number, y: number): boolean => activeOwn.some((ship) => {
    const radius = sightByOwn.get(ship) ?? settings.fog.sightRangeKm;
    return (ship.x - x) ** 2 + (ship.y - y) ** 2 <= radius ** 2;
  });
  const isVisible = (ship: Ship): boolean => {
    if (ownGrid.query(ship.x, ship.y, maxSightKm).length === 0) return false;
    const fireShipFactor = ship.classId === "fireShip"
      ? shipResearchModifiers(ship).fireShipSpot
      : 1;
    const lit = ship.fire?.burning === true || ship.lightsOff !== true;
    const targetRange = sightRangeKm(
      { daySightKm: shipSightRadiusKm(ship), lightsOn: lit },
      daylight,
      moon,
      lit,
    ) * fireShipFactor;
    return activeOwn.some((viewer) =>
      Math.hypot(viewer.x - ship.x, viewer.y - ship.y) <=
        Math.max(sightByOwn.get(viewer) ?? settings.fog.sightRangeKm, targetRange),
    );
  };

  const chart = world.charts.get(playerId) ?? createChart(world.kind);
  world.charts.set(playerId, chart);
  awardExploredCells(world, playerId, chart);

  // A port is found by its anchorage, not its coast. Dev rooms know them all.
  if (chart.all) {
    for (const port of PLACED_PORTS) chart.foundPorts.add(port.id);
  } else {
    for (const port of PLACED_PORTS) {
      if (chart.foundPorts.has(port.id)) continue;
      if (seesPoint(port.anchorage.x, port.anchorage.y)) {
        chart.foundPorts.add(port.id);
        const navy = navyForPlayer(world, playerId);
        if (navy) {
          const state = researchStateForNavy(world, navy);
          const award = awardPortDiscovery(state, port.id, port.size);
          if (award.awarded > 0) {
            world.research.set(navy, award.state);
            pushNotice(world, playerId,
              `Port found: ${port.name} (+${award.awarded} research points).`);
          }
        }
      }
    }
  }

  const ships: ShipSnapshot[] = [];
  const visibleIds = new Set<string>();

  // A fleet owner sees every one of its own ships plus foreign ships inside
  // the sight circle of any of them. The client uses the same path for one
  // ship; this only exists for the temporary load test.
  const allShips: Ship[] = [];
  for (const fleet of world.fleets.values()) allShips.push(...fleet);
  for (const fleet of world.botFleets.values()) allShips.push(...fleet);
  // An abandoned neutral hull stays afloat and lootable, so it remains in the
  // visible ship list; only a claimed hull has left the neutral layer.
  allShips.push(...world.npcShips.filter((ship) => !ship.npcClaimed));
  for (const entry of world.sinkingShips) {
    if (!allShips.some((ship) => ship.id === entry.ship.id)) allShips.push(entry.ship);
  }

  for (const ship of allShips) {
    if (ship.deliveryPortId) continue;
    if (!ownIds.has(ship.id) && !isVisible(ship)) continue;

    visibleIds.add(ship.id);
    ships.push([
      ship.id,
      ship.classId,
      Number(ship.x.toFixed(2)),
      Number(ship.y.toFixed(2)),
      headingDegrees(ship.headingRad),
      Number(ship.speedKnots.toFixed(1)),
      ship.navy,
      ship.dockedPortId,
      ship.waitingPortId,
      ship.isNpc ? 1 : 0,
      ship.npcKind ?? null,
    ]);
  }

  const near = activeOwn[0] ? { x: activeOwn[0].x, y: activeOwn[0].y } : undefined;

  // Remember foreign ships while they are visible; when they leave the circle
  // their last position becomes a faded marker with an age in game time.
  for (const ship of allShips) {
    if (ownIds.has(ship.id) || !visibleIds.has(ship.id)) continue;
    chart.seen.set(ship.id, {
      classId: ship.classId,
      navy: ship.navy,
      x: Number(ship.x.toFixed(2)),
      y: Number(ship.y.toFixed(2)),
      atGameSeconds: world.gameSeconds,
      npcKind: ship.isNpc ? ship.npcKind ?? "merchant" : null,
    });
  }

  const lastSeen: LastSeenSnapshot[] = [];
  for (const [id, seen] of chart.seen) {
    if (visibleIds.has(id)) continue;
    const lastSeenRow: LastSeenSnapshot = [
      seen.classId,
      seen.navy,
      seen.x,
      seen.y,
      Math.max(0, Math.round(world.gameSeconds - seen.atGameSeconds)),
    ];
    if (seen.npcKind) lastSeenRow.push(seen.npcKind as NpcKind);
    lastSeen.push(lastSeenRow);
  }

  // Free places are only for a port where this player already has a berth.
  // Prices need a berth or a usable port. Storage needs a usable port.
  const ports: PortSnapshot[] = [];
  for (const port of PLACED_PORTS) {
    if (!chart.foundPorts.has(port.id)) continue;
    const dockedHere = own.some((ship) => ship.dockedPortId === port.id);
    const usable = portUsableForBuying(world, port, playerId);
    const pool = portCrewPool(world, port);
    const storage = usable ? roundedGoods(portStorageFor(world, port)) : null;
    const trade: PortTradeSnapshot = {
      prices: dockedHere || usable
        ? priceList(port, world.priceState)
        : null,
      storage,
      storageLimit: portStorageLimitFor(world, port),
      npcStock: port.npc && dockedHere
        ? roundedGoods(npcStockFor(world, port))
        : null,
    };
    const snapshot: PortSnapshot = [
      port.id,
      port.name,
      port.size,
      port.npc ? 1 : 0,
      Number(port.anchorage.x.toFixed(2)),
      Number(port.anchorage.y.toFixed(2)),
      port.region,
      port.good,
      dockedHere ? Math.max(0, portCapacity(port) - dockedCount(world, port.id)) : null,
      usable ? 1 : 0,
      Math.floor(pool.crew),
      trade,
    ];
    ports.push(snapshot);
  }

  const owner = world.owners.get(playerId);
  const nowRealMs = combatRealSeconds(world) * 1000;
  const researchState = researchStateForPlayer(world, playerId);
  const unlockedLevels = researchState?.levels ?? new Map<string, number>();
  const fleet: OwnShipSnapshot[] = !includeFleet ? [] : own.map((ship) => {
    const spec = shipSpecFor(ship);
    const capacities = shipStoreCapacities(spec);
    const combatCapacities = damageCapacities(spec);
    const damage = damagePercents(ship.damage, combatCapacities);
    const performance = shipPerformance(spec, ship.damage);
    const reloadDuration = reloadRealSeconds(spec, damage.crew);
    const reloadLeft = Math.max(0, ship.reloadReadyRealSeconds - nowRealMs / 1000);
    const engagement = world.engagements.get(ship.id);
    const days = provisionsDaysLeft(
      ship.stores.provisions,
      ship.crew,
      world.hungerMultiplier,
      shipResearchModifiers(ship).supplies,
    );
    const normalSpeed = speedForHeading(spec, ship.headingRad);
    let portRepair: OwnShipSnapshot["portRepair"];
    if (ship.dockedPortId) {
      const port = world.ports.get(ship.dockedPortId);
      if (port && !port.npc && portUsableForBuying(world, port, playerId)) {
        if (ship.portRepair) {
          portRepair = {
            mode: ship.portRepair.mode,
            materials: ship.portRepair.materialsQuoted,
            money: ship.portRepair.moneyQuoted,
            rateMultiplier: ship.portRepair.rateMultiplier,
            active: true,
          };
        } else {
          const stores = portRepairQuote(
            ship.damage,
            spec,
            capacities.repairMaterials,
            localPrice(world, port, "repairMaterials"),
            "stores",
          );
          const pay = portRepairQuote(
            ship.damage,
            spec,
            capacities.repairMaterials,
            localPrice(world, port, "repairMaterials"),
            "pay",
          );
          if (stores.materialsTonnes > 0.001) {
            portRepair = {
              mode: "stores",
              materials: stores.materialsTonnes,
              money: pay.money,
              rateMultiplier: stores.rateMultiplier,
              active: false,
            };
          }
        }
      }
    }
    const boardingFight = [...world.boardingFights.values()].find(
      (fight) => fight.attackerId === ship.id || fight.defenderId === ship.id,
    );
    const boardingTarget = ship.boardingShipId
      ? shipEntry(world, ship.boardingShipId)?.ship
      : null;
    const combatTarget = engagement
      ? shipEntry(world, engagement.targetShipId)?.ship
      : boardingTarget;
    const combatDistanceM = combatTarget
      ? Math.hypot(combatTarget.x - ship.x, combatTarget.y - ship.y) * 1000
      : undefined;
    const targetBearing = combatTarget ? bearingRad(ship, combatTarget) : null;
    const bearingOffBeam = targetBearing === null
      ? undefined
      : Math.abs(Math.abs(shortestTurnDegrees(ship.headingRad, targetBearing)) - 90);
    const gunsBear = targetBearing === null
      ? undefined
      : bearingGunGroups(spec, ship.headingRad, targetBearing).length > 0;
    const phase = boardingFight ? "grappled"
      : ship.boardingShipId ? "boarding approach"
      : ship.hoveTo ? "hove"
      : engagement ? (combatDistanceM !== undefined && combatDistanceM > 450 ? "closing" : "in range")
      : ship.order ? "sailing"
      : "holding";
    const sailingLabel = sailingStateLabel({
      hoveTo: ship.hoveTo,
      hasOrder: Boolean(ship.order || engagement || ship.boardingShipId),
      speedKnots: ship.speedKnots,
      effectiveSailPercent: performance.effectiveSailPercent,
      driftSpeedKnots: performance.driftSpeedKnots,
      headingIntoWind:
        angleOffWindDeg(ship.headingRad, settings.weather.windFromDeg) < spec.closestAngleDeg,
      hasSails: performance.effectiveSailPercent > 0,
      hasRudder: performance.rudderPercent > 0,
    });
    const stateLabel = manoeuvreStateLabel(ship) ?? sailingLabel;
    const debugCombat = world.kind === "normal" ? undefined : firingReadout({
      order: ship.boardingShipId ? "board" : ship.battleOrder ?? null,
      phase,
      distanceM: combatDistanceM,
      bearingOffBeamDeg: bearingOffBeam,
      reloadSeconds: reloadLeft,
      ammunitionBroadsides: ammunitionBroadsideCount(spec, ship.stores.ammunition),
      crewTooLow: performance.crewTooLow,
      gunsPercent: damage.guns,
      hasTarget: combatTarget !== null && combatTarget !== undefined,
      gunsBear,
      boardingStep: ship.boardingStep ?? ship.combatStep,
    });
    const dockPortId = ship.dockedPortId;
    const portModifiers = dockPortId ? portModifiersFor(world, dockPortId) : undefined;
    const fitting = fittingPlan({
      classId: ship.classId,
      fitted: ship.research?.fitted ?? new Map(),
      unlocked: unlockedLevels,
      portModifiers,
    });
    const dockedForFitting = canFitAtDock(world, playerId, ship);
    const fittingReason = fitting.missingLevels <= 0
      ? "All unlocked upgrades are fitted"
      : !dockedForFitting
        ? "Not docked at your port"
        : (owner?.money ?? 0) < fitting.cost
          ? "Not enough money"
          : null;
    const fittedRecord: Record<string, number> = {};
    for (const [id, level] of ship.research?.fitted ?? []) fittedRecord[id] = level;
    const unlockedRecord: Record<string, number> = {};
    for (const [id, level] of unlockedLevels) unlockedRecord[id] = level;
    const dockUntilGameMs = ship.research?.dockUntilGameMs ?? 0;
    const hasResearch = Object.keys(fittedRecord).length > 0 ||
      Object.keys(unlockedRecord).length > 0 || dockUntilGameMs > 0;
    return {
      id: ship.id,
      name: ship.name,
      ...(hasResearch ? {
        research: {
          fitted: fittedRecord,
          unlocked: unlockedRecord,
          dockUntilGameMs,
          fitting: dockUntilGameMs > world.gameMs,
          missingLevels: fitting.missingLevels,
          cost: fitting.cost,
          gameDays: fitting.gameDays,
          canFit: dockedForFitting && fitting.missingLevels > 0 && (owner?.money ?? 0) >= fitting.cost,
          reason: fittingReason,
        },
      } : {}),
      isFlagship: world.playerRecords.get(playerId)?.flagshipId === ship.id,
      classId: ship.classId,
      navy: ship.navy,
      crew: ship.crew,
      fullCrew: ship.fullCrew,
      status: shipStatus(ship),
      portId: ship.deliveryPortId ?? ship.dockedPortId ?? ship.waitingPortId,
      deliveryLeftMs: ship.deliveryPortId
        ? Math.max(0, Math.round(ship.deliveryReadyGameMs - world.gameMs))
        : 0,
      x: Number(ship.x.toFixed(2)),
      y: Number(ship.y.toFixed(2)),
      stores: cloneStores(ship.stores),
      capacities,
      cargoUsed: Number(cargoTotal(ship.stores.cargo).toFixed(2)),
      provisionsDays: Number.isFinite(days)
        ? Number(days.toFixed(2))
        : 9_999,
      starving: ship.starving,
      route: ship.route
        ? remainingRouteCurve(ship.route.curve ?? ship.route.waypoints, ship).map((point) => [
            Number(point.x.toFixed(2)),
            Number(point.y.toFixed(2)),
          ])
        : null,
      destination: ship.order
        ? [Number(ship.order.x.toFixed(2)), Number(ship.order.y.toFixed(2))]
        : null,
      crossTrackM: ship.route && Number.isFinite(ship.crossTrackM)
        ? Math.round(ship.crossTrackM! * 10) / 10
        : null,
      predictedPath: owner?.routeLineEnabled && owner.selectedShipId === ship.id
        ? world.routePredictions.get(ship.id)?.points.map((point) => [
            Number(point.x.toFixed(2)),
            Number(point.y.toFixed(2)),
          ]) ?? null
        : null,
      trail: owner?.journeys.get(ship.id)
        ? simplifyTrail(owner.journeys.get(ship.id)!.trail).map((point) => [
            Number(point.x.toFixed(2)),
            Number(point.y.toFixed(2)),
          ])
        : null,
      journey: owner?.journeys.get(ship.id)
        ? {
            distanceKm: Number(owner.journeys.get(ship.id)!.distanceKm.toFixed(2)),
            startedGameMs: owner.journeys.get(ship.id)!.startedGameMs,
          }
        : null,
      fleetId: ship.fleetId,
      detached: ship.detached,
      stance: ship.stance,
      orderLines: orderLinesFor(world, playerId, ship),
      damage,
      damagePoints: { ...ship.damage },
      damageCapacities: combatCapacities,
      ammunitionBroadsides: Number(ammunitionBroadsideCount(spec, ship.stores.ammunition).toFixed(1)),
      reloadProgress: reloadLeft <= 0 ? 1 : Math.max(0, Math.min(1, 1 - reloadLeft / Math.max(1e-9, reloadDuration))),
      reloadLeftSeconds: Number(reloadLeft.toFixed(2)),
      inCombat: isInCombat(ship.lastCombatRealMs, nowRealMs),
      canRepair: !isInCombat(ship.lastCombatRealMs, nowRealMs),
      repairEnabled: ship.repairEnabled,
      crewTooLow: performance.crewTooLow,
      portRepair,
      effectiveSpeedKnots: Number((performance.driftSpeedKnots > 0
        ? performance.driftSpeedKnots
        : normalSpeed * performance.speedFactor).toFixed(2)),
      normalSpeedKnots: Number(normalSpeed.toFixed(2)),
      effectiveTurnDegPerSecond: Number(performance.turnRateDegPerSecond.toFixed(3)),
      normalTurnDegPerSecond: Number(performance.turnRateDegPerSecond.toFixed(3)),
      engagement: engagement
        ? { targetId: engagement.targetShipId, objective: engagement.objective }
        : null,
      boardingProgress: world.boardingFights.get(ship.id)
        ? Math.max(0, Math.min(1,
            (nowRealMs - world.boardingFights.get(ship.id)!.startedRealMs) /
            Math.max(1, world.boardingFights.get(ship.id)!.endsRealMs - world.boardingFights.get(ship.id)!.startedRealMs)))
        : undefined,
      boardingSecondsLeft: world.boardingFights.get(ship.id)
        ? Math.max(0, Math.ceil((world.boardingFights.get(ship.id)!.endsRealMs - nowRealMs) / 1000))
        : undefined,
      stateLabel,
      anchored: ship.anchored,
      weighingAnchor: ship.weighAnchorRemainingRealSeconds !== undefined,
      debugCombat,
      battleOrder: ship.battleOrder,
      surrendered: ship.surrendered === true,
      running: ship.runState !== undefined,
      abandoned: ship.abandoned === true,
      burning: ship.fire?.burning === true,
      fireStrength: ship.fire?.burning ? Number((ship.fire.strength ?? 0).toFixed(1)) : 0,
      fireShipIgnited: ship.fireShip?.ignited === true,
      fireShipMode: ship.fireShip?.mode,
      fireShipTargetId: ship.fireShip?.targetShipId ?? null,
      towedBy: ship.towerShipId ?? null,
      towingId: ship.towedShipId ?? null,
      lightsOn: ship.lightsOff !== true,
      prisoners: Math.max(0, Math.floor(ship.prisoners ?? 0)),
      capturedCrew: Math.max(0, Math.floor(ship.capturedCrew ?? 0)),
      capturedChoiceSeconds: ship.capturedChoiceDeadlineRealMs
        ? Math.max(0, Math.ceil((ship.capturedChoiceDeadlineRealMs - nowRealMs) / 1000))
        : 0,
      autoBoard: true,
    };
  });

  const visibleEvents = world.combatEvents.filter((event) => {
    if (event.id <= (chart.combatCursor ?? 0)) return false;
    return seesPoint(event.x, event.y);
  });
  // Fire is the noisiest effect. Keep the first two per ship in each second;
  // the client only needs enough to read the battle, not every gun.
  const fireSecond = Math.floor(nowRealMs / 1000);
  const fireBudget = chart.fireBudget ?? (chart.fireBudget = new Map());
  const events = visibleEvents.filter((event) => {
    if (event.kind !== "fire") return true;
    const key = event.shipId ?? `event-${event.id}`;
    let entry = fireBudget.get(key);
    if (!entry || entry.second !== fireSecond) {
      entry = { second: fireSecond, count: 0 };
      fireBudget.set(key, entry);
    }
    if (entry.count >= settings.combat.maxFireEffectsPerShipPerSecond) return false;
    entry.count += 1;
    return true;
  });
  const lastEventId = world.combatEvents[world.combatEvents.length - 1]?.id;
  if (lastEventId !== undefined) chart.combatCursor = lastEventId;

  const battleLog = world.battleLogs.get(playerId);
  const surrenderFlags = ships
    .filter((snapshot) => {
      const entry = shipEntry(world, snapshot[0]);
      return entry?.ship.surrendered === true && !ownIds.has(snapshot[0]);
    })
    .map((snapshot) => snapshot[0]);
  const abandonedFlags = ships
    .filter((snapshot) => world.abandonedShips.some((ship) => ship.id === snapshot[0]))
    .map((snapshot) => snapshot[0]);
  const burningFlags = ships
    .filter((snapshot) => shipEntry(world, snapshot[0])?.ship.fire?.burning === true)
    .map((snapshot) => snapshot[0]);
  const burningStrength: Record<string, number> = {};
  for (const id of burningFlags) {
    const strength = shipEntry(world, id)?.ship.fire?.strength ?? 0;
    burningStrength[id] = Number(Math.max(0, Math.min(100, strength)).toFixed(1));
  }
  const nightLightsOff = clock.isDay ? [] : ships
    .filter((snapshot) => shipEntry(world, snapshot[0])?.ship.lightsOff === true)
    .map((snapshot) => snapshot[0]);
  const grappled: Array<[string, string]> = [];
  for (const fight of world.boardingFights.values()) {
    if (visibleIds.has(fight.attackerId) && visibleIds.has(fight.defenderId)) {
      grappled.push([fight.attackerId, fight.defenderId]);
    }
  }
  const sinkingFlags = ships
    .filter((snapshot) => world.sinkingShips.some((entry) => entry.ship.id === snapshot[0]))
    .map((snapshot) => snapshot[0]);
  const trailAdds: Record<string, Array<[number, number]>> = {};
  const trailReset: string[] = [];
  const sent = world.trailSent.get(playerId) ?? new Map<string, number>();
  world.trailSent.set(playerId, sent);
  if (includeFleet) {
    // A full fleet update carries the simplified trail itself; start a new
    // incremental cursor so later updates only carry the additions.
    for (const [shipId, journey] of owner?.journeys ?? []) sent.set(shipId, journey.trail.length);
    for (const shipId of [...sent.keys()]) {
      if (!owner?.journeys.has(shipId)) sent.delete(shipId);
    }
  } else {
    for (const [shipId, journey] of owner?.journeys ?? []) {
      const from = sent.get(shipId) ?? 0;
      if (journey.trail.length <= from) continue;
      const fresh = journey.trail.slice(
        from,
        from + settings.journey.maxTrailUpdatePoints,
      );
      trailAdds[shipId] = fresh.map((point) => [point.x, point.y]);
      sent.set(shipId, from + fresh.length);
    }
    for (const shipId of [...sent.keys()]) {
      if (!owner?.journeys.has(shipId)) {
        trailReset.push(shipId);
        sent.delete(shipId);
      }
    }
  }

  const portBattle: PortBattleSnapshot[] = [];
  for (const port of PLACED_PORTS) {
    if (!chart.foundPorts.has(port.id)) continue;
    const battle = world.portBattles.get(port.id);
    if (!battle) continue;
    const battleRow: PortBattleSnapshot = {
      id: port.id,
      owner: battle.ownerId,
      navy: battle.ownerId ? world.playerRecords.get(battle.ownerId)?.navy ?? null : null,
      tier: battle.tier,
      condition: portCondition(battle, battlePort(port)),
      silenced: battle.health <= 0,
      rangeKm: captureRangeKm(
        battlePort(port),
        battle.tier,
        { gameHour: gameClockAt(world.gameMs).hour },
      ),
    };
    if (battle.ownerId === playerId) {
      battleRow.health = battle.health;
      battleRow.maxHealth = portMaxHealthFor(battle);
      battleRow.stock = { ...battle.stock };
      battleRow.build = battle.build ? { ...battle.build } : undefined;
      battleRow.nextCost = battle.tier < 3 ? portBuildCost(battlePort(port), battle.tier + 1) : undefined;
      battleRow.aggressors = [...battle.aggressors.keys()];
      battleRow.guns = portGuns(port.size, battle.tier);
    }
    if (battle.ownerId === playerId || battle.capture?.sideId === playerId) {
      const capture = captureStatus(
        battlePort(port),
        battle,
        [...world.fleets.entries()]
          .filter(([ownerId]) => world.players.has(ownerId))
          .flatMap(([ownerId, fleet]) => fleet.map((ship) => ({
            id: ship.id,
            ownerId,
            x: ship.x,
            y: ship.y,
            guns: shipSpecFor(ship).guns,
            ammunition: ship.stores.ammunition,
            crewShare: ship.fullCrew > 0 ? ship.crew / ship.fullCrew : 0,
            abandoned: ship.abandoned,
            surrendered: ship.surrendered,
            dockedPortId: ship.dockedPortId,
          }))),
        { paused: false, gameHour: gameClockAt(world.gameMs).hour, sameSide: (a, b) => sameSide(world, a, b) },
      );
      battleRow.capture = {
        seconds: battle.capture?.seconds ?? 0,
        requiredSeconds: world.captureHoldRealSeconds,
        sideId: battle.capture?.sideId ?? null,
        reason: capture.reason,
      };
    }
    portBattle.push(battleRow);
  }

  const npcContacts: NpcContactSnapshot[] = world.npcShips
    .filter((ship) => visibleIds.has(ship.id))
    .map((ship) => {
      const lootable = ship.abandoned === true || ship.surrendered === true ||
        ship.crew <= 0;
      const contact: NpcContactSnapshot = {
        id: ship.id,
        name: ship.name,
        kind: ship.npcKind ?? "merchant",
        groupId: ship.npcGroupId ?? "",
        homePortId: ship.npcHomePortId ?? null,
        hiredBy: ship.npcHiredBy ?? null,
        mode: ship.npcMode ?? "patrol",
        contractRemainingGameSeconds: Math.max(
          0,
          Math.round(((ship.npcContractUntilGameMs ?? 0) - world.gameMs) / 1000),
        ),
        fee: ship.npcFee ?? 0,
      };
      // Cargo is a post-surrender detail. An ordinary neutral contact stays
      // identity-only, which is what keeps an unboarded hold secret.
      if (lootable) {
        contact.lootCargo = TRADE_GOOD_IDS
          .map((good) => ({ good, tonnes: Math.max(0, ship.stores.cargo[good] ?? 0) }))
          .filter((row) => row.tonnes > 0)
          .map((row) => ({ good: row.good, tonnes: Math.round(row.tonnes * 10) / 10 }));
        contact.looted = ship.npcLooted === true;
      }
      return contact;
    });

  const escorts: EscortSnapshot[] = world.npcShips
    .filter((ship) => ship.npcHiredBy === playerId)
    .map((ship) => {
      const target = ship.npcEscortTargetId
        ? own.find((candidate) => candidate.id === ship.npcEscortTargetId)
        : undefined;
      return {
        id: ship.id,
        name: ship.name,
        mode: ship.npcMode ?? "patrol",
        targetId: ship.npcEscortTargetId ?? null,
        targetName: target?.name ?? null,
        contractRemainingGameSeconds: Math.max(
          0,
          Math.round(((ship.npcContractUntilGameMs ?? 0) - world.gameMs) / 1000),
        ),
      };
    });

  const state: StateMessage = {
    t: "s",
    tick: world.tick,
    you: playerId,
    w: world.windFromDeg,
    k: world.kind,
    g: Math.round(world.gameMs),
    ships,
    l: lastSeen,
    chart: takeChartUpdate(chart, blockLookup, maxBlocks, near),
    ports,
    portBattle,
    m: owner?.money ?? 0,
    routes: tradeRouteSnapshotsFor(world, playerId),
    pi: portIncomeSnapshotFor(world, playerId) ?? undefined,
    sel: owner?.selectedShipId ?? null,
    fleet,
    fleets: includeFleet ? fleetSnapshotsFor(world, playerId) : [],
    groups: world.controlGroups.get(playerId) ?? {},
  };
  if (world.testMoonPhase !== undefined) state.moon = world.testMoonPhase;
  state.npcs = npcContacts;
  state.escorts = escorts;
  if (Object.keys(trailAdds).length > 0) state.trailAdds = trailAdds;
  if (trailReset.length > 0) state.trailReset = trailReset;
  if ((owner?.lostMarks.length ?? 0) > 0) {
    state.lostMarks = (owner?.lostMarks ?? []).map((point) => [point.x, point.y]);
  }
  if (events.length > 0) state.events = events;
  if (surrenderFlags.length > 0) state.sf = surrenderFlags;
  if (battleLog && battleLog.length > 0) state.log = battleLog.slice(-settings.combat.maxBattleLogLines);
  if (world.startPort) state.sp = world.startPort.name;
  if (world.kind !== "normal") state.h = world.hungerMultiplier;
  const ownRecord = world.playerRecords.get(playerId);
  if (ownRecord?.eliminated) {
    const elimination = ownRecord.eliminated;
    state.out = {
      reason: reasonText(elimination.reason),
      flagshipName: ownRecord.flagshipName,
      byNames: elimination.byIds.map((id) => playerName(world, id)),
      byNavies: elimination.byIds
        .map((id) => world.playerRecords.get(id)?.navy)
        .filter((navy): navy is NavyId => navy !== undefined),
      heirNames: elimination.heirIds.map((id) => playerName(world, id)),
      shipsGiven: elimination.shipsGiven,
      moneyGiven: elimination.moneyGiven,
      stats: { ...ownRecord.stats, gameDaysPlayed: world.gameMs / (settings.time.hoursPerDay * 60 * 60 * 1000) },
    };
  }
  if (world.gameOver) state.go = world.gameOver;
  state.roster = [...world.playerRecords.values()]
    .filter((record) => !record.eliminated)
    .map((record) => ({ id: record.id, name: record.name, navy: record.navy }));
  if (abandonedFlags.length > 0) state.abandoned = abandonedFlags;
  if (burningFlags.length > 0) state.burning = burningFlags;
  if (burningFlags.length > 0) state.burningStrength = burningStrength;
  if (nightLightsOff.length > 0) state.nightLightsOff = nightLightsOff;
  if (grappled.length > 0) state.grappled = grappled;
  if (sinkingFlags.length > 0) state.sinking = sinkingFlags;
  if (!includeFleet) {
    delete (state as Partial<StateMessage>).fleet;
    delete (state as Partial<StateMessage>).fleets;
  }
  if (researchState &&
    (researchState.points > 0 || researchState.levels.size > 0 || researchState.capturePoints.size > 0)) {
    const levels: Record<string, number> = {};
    for (const [id, level] of researchState.levels) levels[id] = level;
    const capturePoints: Record<string, number> = {};
    for (const [id, points] of researchState.capturePoints) capturePoints[id] = points;
    state.research = {
      points: Number(researchState.points.toFixed(2)),
      units: researchUnits(researchState.points),
      levels,
      capturePoints,
    };
  }
  return state;
}

function roundedGoods(goods: Readonly<GoodsAmounts>): GoodsAmounts {
  const out = emptyGoods();
  for (const good of Object.keys(goods) as GoodId[]) {
    out[good] = Number(Math.max(0, goods[good]).toFixed(3));
  }
  return out;
}
