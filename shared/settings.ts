// The single settings file. Every tuning number in the game belongs here.
//
// The design notes mark values that still need tuning as "Draft". When a Draft
// number is agreed, it goes into the matching group below, with a short comment
// saying what it does and why it has that value.
//
// Rules for this file:
// - Only numbers that a designer might want to change: times, speeds, costs,
//   ranges, rates, capacities.
// - Plain TypeScript only. No browser code, no server code.

export const settings = {
  /** Game clock and other timing values. */
  time: {
    /** Game seconds that pass for every real second. Draft: 144. */
    sailingTimeScale: 144,
    /** The clock starts at Day 1, this hour. Draft: 08:00. */
    startHour: 8,
    /** One game day. Twenty-four is the design, not a calendar. */
    hoursPerDay: 24,
    /** Nominal daylight: 06:00 to 18:00. */
    daylightStartHour: 6,
    daylightEndHour: 18,
    /** Dawn and dusk blend over this many game hours. Draft: 1. */
    twilightHours: 1,
    /** The moon repeats every this many game days. Draft: 29.5. */
    moonCycleDays: 29.5,
  },

  /** The browser build and its update check. */
  client: {
    /** How often an open page checks for a newer build. Draft: 60 seconds. */
    versionCheckMs: 60_000,
    /** Largest device pixel ratio the canvas may use. */
    maxDevicePixelRatio: 2,
    /** Context losses inside this window count toward the reload notice. */
    graphicsFailureWindowMs: 60_000,
    /** This many losses shows the tap-to-reload notice. */
    graphicsFailureLimit: 3,
    /** Draft: live combat effects kept before the oldest is dropped. */
    maxLiveEffects: 150,
    /** Draft: same-fleet ships closer than this on screen share one marker. */
    fleetGroupPx: 14,
    /** Draw from the newest snapshot, dead reckoning between packets. Draft: 0. */
    renderDelayMs: 0,
    /** Longest motion extrapolation across a dropped packet, in milliseconds. */
    renderExtrapolationMs: 400,
    /** Critically damped correction rate for a late packet, per second. Draft: 9. */
    renderCorrectionRate: 9,
    /** Draft: selected-ship panel refresh rate. */
    shipPanelHz: 2,
    /** Draft: Fleet card and battle-log refresh rate. */
    panelHz: 4,
    /** Draft: resolution multiplier when the governor reaches its last step. */
    lowResolutionScale: 0.7,
    /** 4C-fix-2: a hidden tab may resume with one long frame. No single frame
     *  may advance the drawn world by more than this. Draft: 250 ms. */
    maxFrameStepMs: 250,
    /** Draft: how long "Catching up…" stays up before it clears itself. */
    catchUpNoticeMs: 4_000,
  },

  /** Draft: burning-ship ink, the effect gallery and the lights-off ring. */
  effects: {
    /** Close zoom: flames and their smoke are drawn in this much screen. */
    closeZoomMaxKm: 2.5,
    /** Mid zoom: an orange glow and smoke, up to this view width. */
    midZoomMaxKm: 30,
    /** A flame is at least this many pixels tall at close zoom. */
    closeFlameMinPx: 5,
    /** Flames along the deck: 3 at low strength and 5 at full strength. */
    closeFlameCountMin: 3,
    closeFlameCountMax: 5,
    /** How often flame shapes flicker, in cycles per second. */
    flickerHz: 5.5,
    /** Flame alpha stays well above the 0.5 draw-plan requirement. */
    flameAlphaMin: 0.58,
    flameAlphaMax: 0.94,
    /** Mid-zoom orange glow radius in pixels. */
    midGlowMinPx: 10,
    midGlowMaxPx: 18,
    midGlowAlpha: 0.72,
    /** Far zoom: the pulsing orange dot is at least this many px across. */
    farDotDiameterPx: 14,
    farDotAlphaMin: 0.62,
    farDotAlphaMax: 0.94,
    farDotPulseHz: 0.9,
    /** Smoke puffs, drift and fade. */
    smokePuffs: 3,
    smokeDriftPx: 15,
    smokeAlpha: 0.3,
    /** A short orange-white ignition flash after a ship catches fire. */
    ignitionFlashMs: 650,
    ignitionFlashRadiusPx: 20,
    /** Effect gallery: seconds for each named effect. */
    gallerySeconds: 6,
    /** Lights-off night ring at the agreed 5 km spotting range. */
    lightsRingDashCount: 48,
    lightsRingDashShare: 0.48,
    lightsRingWidthPx: 1.3,
    lightsRingAlpha: 0.22,
    lightsRingLabel: "Seen within 5 km",
  },

  /** The chart: the flat map frame and how it is turned into tiles. */
  map: {
    /** The map frame, in degrees. x grows east and y grows south. */
    frame: {
      lonMinDeg: -100,
      lonMaxDeg: -28,
      latMaxDeg: 24,
      latMinDeg: -78,
    },

    /** Half real-life scale. One degree is this many map kilometres. */
    kmPerLonDegree: 52.93,
    kmPerLatDegree: 55.3,

    /** Drawing tiles: how many levels, and the size of a tile at the finest
     *  level. Level 0 is the coarsest; each level halves the tile size. */
    tileLevels: 5,
    finestTileKm: 128,

    /** A tile may not grow past these limits. Denser coast is simplified
     *  further until it fits, so phones never draw a huge tile. */
    tileFileBudgetBytes: 60 * 1024,
    tilePointsBudget: 8_000,

    /** How far neighbouring tiles overlap, in km, so their edges meet cleanly. */
    tileOverlapKm: 0.75,

    /** The largest tile set allowed: Cloudflare static hosting limits. */
    maxTileFiles: 5_000,
    maxTileSetBytes: 20 * 1024 * 1024,

    /** Coast simplification at each level, coarsest first, in map km. The
     *  finest level keeps Natural Earth detail for the 5 km view. */
    levelToleranceKm: [6, 3, 1, 0.25, 0.01],

    /** Grid cell for the server land lookup, in map km. Smaller is more
     *  accurate but larger to send to Cloudflare. */
    landCellKm: 1,

    /** The land lookup must stay under this size once compressed. */
    maxLookupCompressedBytes: 1_000_000,
  },

  /** Ship buying, delivery and crew numbers. Draft values. */
  ships: {
    /** Pieces of eight for each buyable role, the same for every navy. */
    prices: {
      raider: 1_000,
      escort: 2_500,
      trade: 3_000,
      frigate: 6_000,
      line: 14_000,
      /** AGREED: a fire ship costs 500 pieces of eight. */
      fireShip: 500,
    },
    /** Game days from purchase to delivery, by ship size. */
    deliveryGameDays: {
      small: 1,
      mid: 2,
      large: 3,
    },
    /** Test and dev rooms speed delivery up by this factor. */
    testDeliveryMultiplier: 0.1,
    /** A player may own no more than this, counting ships in delivery. */
    maxShipsPerPlayer: 30,
    /** Crew needed to sail, as a share of the full complement. */
    minimumCrewShare: 0.1,
    /** Pieces of eight paid to the port for each sailor hired. */
    crewHireFee: 5,
    /** A port crew pool refills from empty to full in this many real minutes. */
    crewRefillRealMinutes: 25,
    /** Starting money by room kind. */
    startMoney: {
      normal: 0,
      test: 50_000,
      dev: 50_000,
    },
    /** The longest permanent ship name the server accepts. */
    maxNameLength: 40,

    /** Fire ships, towing and lights. Every number here is Draft unless marked. */
    fireShips: {
      /** AGREED: 10% of that navy's raider crew, rounded up. */
      crewShareOfRaider: 0.1,
      /** The smallest fire-ship complement, whatever the share rounds to. */
      minCrew: 3,
      /** Draft: turn rate as a share of a raider's, so 60% and clumsy. */
      turnRateShareOfRaider: 0.6,
      /** AGREED: 15 km sight is stored here until sight is per-ship. */
      sightKm: 15,
      /** AGREED: 2.5 m draught. */
      draughtM: 2.5,
      /** Draft: contact ignition distance and the badly-shot-up hull share. */
      igniteRangeM: 100,
      hullIgniteShare: 0.3,
      /** Draft: give up an unreachable contact attack after this long. */
      giveUpSeconds: 150,
      /** Draft: the burning hulk falls from its speed to zero over this time. */
      speedFallRealSeconds: 20,
      /** Draft: an ignited fire ship burns at this strength, never fought. */
      burnStrength: 100,
      /** Draft: the hull is consumed over this long, so the hulk is visible. */
      burnSeconds: 200,
      /** Draft: tow cable reach, following distance and speed cost. */
      towRangeM: 300,
      towDistanceM: 120,
      towSpeedPenaltyKnots: 2,
      /** Draft: an armed enemy inside this range breaks the tow. */
      autoCastOffEnemyRangeKm: 3,
      /** Draft: lights-off ships are seen only this close at night. */
      nightLightsOffSpotRangeKm: 5,
    },

    /** Ship stores and the cost of sailing them. Draft values. */
    stores: {
      /** Tonnes of provisions one sailor eats in one game day. Draft: 0.0065. */
      provisionsTonnesPerCrewPerGameDay: 0.0065,
      /** A full cargo hold removes this share of a ship's speed. Draft: 10%. */
      fullCargoSpeedLoss: 0.1,
      /** Sailors lost each game day without provisions. Draft: 8%. */
      starvationCrewSharePerGameDay: 0.08,
      /** Rounds carried for each of the ship's broadsides. Draft: 60. */
      ammunitionBroadsides: 60,
      /** Pounds in a tonne. A definition, kept here for the ammunition formula. */
      poundsPerTonne: 2_000,
      /** Hull points per tonne of repair materials. Draft: 200. */
      repairHullPointsPerTonne: 200,
    },
  },

  /** Draft: square-rig manoeuvres, steering with way and anchoring (3H). */
  manoeuvres: {
    /** Rough length from bowsprit to taffrail, used for turning geometry. */
    shipLengthM: {
      flagship: 60,
      line: 55,
      frigate: 45,
      escort: 30,
      raider: 25,
      trade: 35,
      fireShip: 25,
    },
    /** A reference 45 m frigate for sternway distances. */
    referenceLengthM: 45,
    /** Below this speed the rudder loses bite in proportion to speed. */
    steerageSpeedKnots: 2,
    /** Draft: multiplies the historical 90-degree turn time so a frigate at
     *  cruise turns in about 5 ship lengths rather than 16. */
    cruiseTurnRateMultiplier: 3,
    /** A change larger than this is a manoeuvre, not an ordinary helm turn. */
    largeTurnDeg: 110,
    /** A tack needs at least this much way on. */
    minTackSpeed: 3.0,
    /** Speed share while the bow is in the wind during a tack. */
    tackSpeedShare: 0.4,
    /** Speed share while paying off after a tack. */
    tackPayOffSpeedShare: 0.65,
    /** Longest time to hold the bow into the wind before paying off, in game
     *  seconds. Draft: 45 real seconds. */
    tackPhaseSeconds: 12 * 144,
    /** Speed share through a wear's downwind loop. */
    wearSpeedShare: 0.8,
    /** Longest time for the downwind half of a wear, in game seconds.
     *  Draft: 60 real seconds. */
    wearPhaseSeconds: 15 * 144,
    /** Speed share while box-hauling. */
    boxHaulSpeedShare: 0.5,
    /** Longest time for the box-haul's backed-sail phase, in game seconds.
     *  Draft: 60 real seconds. */
    boxHaulSeconds: 60 * 144,
    /** Speed given by backing the sails for sternway. */
    backingSailsKnots: 1,
    /** Sternway gained while recovering from irons. */
    ironsSternwayLengths: 1,
    /** Recovery timer for in-irons backing and paying off, in game seconds.
     *  Draft: 60 real seconds. */
    ironsRecoverySeconds: 20 * 144,
    /** Speed share while paying off from irons. */
    ironsPayOffSpeedShare: 0.4,
    /** Warping speed in port waters, independent of the wind. */
    warpSpeedKnots: 1,
    /** Warping is allowed within this distance of a port anchorage. */
    warpRangeKm: 1.5,
    /** Within this distance of a coast the ship shortens sail. */
    shortenSailCoastKm: 1.5,
    /** A channel narrower than this is narrow water: shorten sail. */
    narrowChannelWidthKm: 2,
    /** How far downwind the helm looks for a lee shore. */
    leeShoreProbeKm: 5,
    /** Land inside this half-angle of downwind makes a lee shore. */
    leeShoreHalfAngleDeg: 60,
    /** Near a coast or in a narrow channel the ship keeps this speed share. */
    shortenSailSpeedShare: 0.5,
    /** Rig or rudder below this percent rules out a tack. */
    manoeuvreRigPercent: 60,
    /** Crew below this percent rules out a tack. */
    manoeuvreCrewPercent: 30,
    /** Draft chance a clean tack misses stays in a moderate wind. */
    missedStaysBaseChance: 0.1,
    /** Extra chance at zero sails, masts or rudder. */
    missedStaysDamageShare: 0.25,
    /** Wind above this strength adds to the miss-stays chance. */
    missedStaysCalmKnots: 15,
    /** Added miss-stays chance per knot above the calm value. */
    missedStaysPerKnot: 0.01,
    /** Never roll a miss-stays chance above this. */
    missedStaysMaxChance: 0.6,
    /** A phase counts as reached within this many degrees. */
    phaseArrivalDeg: 6,
    /** Anchors hold at or below this speed. */
    anchorMaxSpeedKnots: 3,
    /** Real seconds to weigh anchor and get under way. */
    weighAnchorRealSeconds: 20,
    /** An anchored hull swings toward the wind at this share of turn rate. */
    anchorSwingRateShare: 0.2,
    /** 3H-b2: a ship left with no order anchors after this many game minutes. */
    autoAnchorIdleGameMinutes: 20,
    /** After this long without closing the destination, warn the captain. */
    stuckWarnGameMinutes: 30,
    /** After this long without progress, clear the order and anchor. */
    stuckClearGameMinutes: 60,
    /** A change of this many metres counts as progress towards the goal. */
    stuckProgressM: 20,
  },

  /** Placeholder weather: one constant wind until the weather phase. */
  weather: {
    /** Direction the wind blows FROM, in compass degrees. Draft: north-west. */
    windFromDeg: 315,
    /** Constant placeholder strength in knots. Draft: 12. */
    windStrengthKnots: 12,
    /** Test-room wind controls use this range. */
    minStrengthKnots: 1,
    maxStrengthKnots: 60,
  },

  /** How a ship moves under sail. */
  sailing: {
    /** Speed as a share of cruise speed, by angle between heading and wind.
     *  Key values are joined with a smooth curve. Draft values. */
    speedCurve: [
      { angleOffWindDeg: 0, speedFactor: 0 },
      { angleOffWindDeg: 60, speedFactor: 0.55 },
      { angleOffWindDeg: 90, speedFactor: 0.9 },
      { angleOffWindDeg: 110, speedFactor: 1 },
      { angleOffWindDeg: 140, speedFactor: 0.93 },
      { angleOffWindDeg: 180, speedFactor: 0.78 },
    ],

    /** Distance in km at which a sail-to order counts as arrived. This is kept
     *  wider than the tacking zigzag so an upwind ship always reaches it.
     *  Draft: 4 km. */
    arrivalRadiusKm: 4,
    /** Short sea-point orders sail right up to the mark; long routes and ports keep 4 km. */
    closeApproachKm: 0.1,
    closeApproachOrderKm: 3,

    /** Half-width of the old fixed zigzag. Kept for coast probes and old
     *  saved routes; the tack corridor below is what a normal order uses. */
    tackHalfWidthKm: 2.5,

    /** How early a tack is started, as a share of the distance the ship will
     *  drift sideways while turning. Draft: 0.7. */
    tackTurnLeadFactor: 0.7,

    /** Tacking corridor around the straight line to the target. The ship may
     *  stray this share of the remaining distance either side. Draft: 8%. */
    tackCorridorShare: 0.08,
    /** Corridor half-width never drops below this, in km. Draft: 0.5 km. */
    tackCorridorMinKm: 0.8,
    /** Corridor half-width never grows above this, in km. Draft: 6 km. */
    tackCorridorMaxKm: 6,
    /** The other tack must make this much more progress to be worth an early
     *  change. Draft: 15%. */
    tackHysteresisProgress: 0.15,
    /** At most one tack in this many game seconds. Draft: 60. */
    tackCooldownGameSeconds: 60,
    /** Inside this range of the target, use one best tack and stop zig-zagging.
     *  Draft: 3 km. */
    finalApproachKm: 3,
    /** Within the final approach, sail straight when the bearing clears the
     *  no-go angle by this much. Draft: 5 degrees. */
    finalApproachNoGoMarginDeg: 5,
    /** A target this close to dead upwind still needs both tacks; do not
     *  commit to a single final tack. Draft: 15 degrees. */
    finalApproachMinOffWindDeg: 15,
    /** How quickly a ship's speed may change, in knots per real second.
     *  Starting, stopping and tacking all build or shed way over a few
     *  seconds. Draft: 2.5. */
    speedChangeKnotsPerRealSecond: 2.5,
    /** Draft: target time for a 90 degree turn at cruise, in REAL seconds.
     *  4C-fix-2: the helm answers more quickly; these are measured against the
     *  real 10 Hz loop in tests/route-line-4c2.test.ts. */
    turn90RealSeconds: {
      raider: 1.6,
      escort: 2,
      trade: 3.2,
      frigate: 2.4,
      line: 4,
      flagship: 4.4,
      fireShip: 3.2,
    } as Record<string, number>,
    /** The turn rate builds and brakes over this many REAL seconds. Draft: 0.8. */
    angularEaseRealSeconds: 0.8,
    /** A heading this close is treated as on target. Draft: 0.01 degrees. */
    turnArrivalDeg: 0.01,
    /** Time a tack is allowed to take. Draft: 20 game seconds. */
    tackManoeuvreGameSeconds: 20,
    /** Every ship's closest-to-wind angle is reduced by this much. Draft: 9
     *  degrees, within the requested 8-10 degree range. */
    closestAngleAdjustDeg: -9,
    /** A heading this close to the no-sail edge still draws sail. Draft: 0.05
     *  degrees; without it the close-hauled boundary flickers to zero speed. */
    noSailToleranceDeg: 0.05,

    /** Orders closer than this do nothing. Draft: 0.2 km. */
    minOrderDistanceKm: 0.2,

    /** Longest order the server will accept. Draft: 800 km. */
    maxOrderDistanceKm: 800,

    /** 4C-fix-2: a pure-pursuit look-ahead point is a steering mark, not the
     *  destination. At 14.4 game seconds a tick, a look-ahead inside the 4 km
     *  arrival radius froze the ship on the spot. Draft: 0.25 km. */
    helmTargetRadiusKm: 0.25,

    /** Small offset between ships ordered to the same sea point. Draft: 1.2 km. */
    groupSpreadKm: 1.2,
  },

  /** Fleets, formations and the first order rules. Draft values. */
  fleets: {
    /** A fleet never contains more than this many ships. */
    /** 3K: a fleet may hold every ship the player owns, still capped at 30. */
    maxShipsPerFleet: 30,
    /** Traditional line-of-battle gap between neighbouring ships. Draft: 185 m. */
    defaultGapM: 185,
    /** Never close up below this gap. Draft: 60 m. */
    minimumGapM: 60,
    /** A follower may change speed by this share of the fleet speed to close up. */
    stationSpeedShare: 0.15,
    /** How far ahead of its slot a follower steers, in metres. Draft: 120 m. */
    stationLookAheadM: 120,
    /** A station order stops this close to its aim point. Draft: 80 m. */
    stationArrivalRadiusKm: 0.08,
    /** Leader pace while followers are out of station. Draft: 80%. */
    formationPaceShare: 0.8,
    /** Ships steer away inside this range. Draft: 80 m. */
    separationAvoidM: 80,
    /** Ships also slow down inside this range. Draft: 60 m. */
    separationSlowM: 60,
    /** Hard minimum hull spacing, enforced even for stopped ships. 40 m. */
    separationMinM: 40,
    /** A hard push leaves this much clearance above the minimum. Draft: 1 m. */
    separationClearanceM: 1,
    /** Heading nudge away from a close neighbour, per game second. Draft: 0.35 deg. */
    separationTurnDegPerGameSecond: 0.35,
    /** Speed cap when another ship is inside the slow range. Draft: 4 kn. */
    separationSlowKnots: 4,
    /** A follower farther than this from its slot is out of station. Draft: 300 m. */
    outOfStationM: 300,
    /** A formation turns into line ahead this near the no-sail angle. Draft: 10 deg. */
    upwindFormationMarginDeg: 10,
    /** Follow keeps this distance behind its target. Draft: 1 km. */
    followDistanceKm: 1,
    /** Escort keeps this distance out alongside its target. Draft: 2 km. */
    escortDistanceKm: 2,
    /** A target unseen for this many game minutes ends a follow or escort. */
    targetLostGameMinutes: 10,
    /** A player may save this many numbered control groups. */
    maxControlGroups: 9,
    /** Breadcrumb spacing and history used by line ahead. */
    breadcrumbSpacingM: 25,
    maxBreadcrumbs: 160,
  },

  /** Guns, damage, repairs and battle timing. Draft unless marked AGREED. */
  combat: {
    /** AGREED: one game minute of battle lasts one real second. */
    battleSecondsPerGameMinute: 1,
    /** AGREED: a broadside bears within this angle of side-on. */
    broadsideArcDeg: 30,
    /** AGREED: bow and stern guns bear within this angle of the centreline. */
    bowSternArcDeg: 30,
    /** AGREED hit chances by range, checked in order. Nothing beyond 1 km. */
    hitChanceBands: [
      { maxKm: 0.3, chance: 0.5 },
      { maxKm: 0.6, chance: 0.3 },
      { maxKm: 1, chance: 0.12 },
    ],
    /** AGREED: the upwind ship multiplies its hit chance by this. */
    upwindHitMultiplier: 1.1,
    /** Draft damage split of one broadside across gun classes. */
    gunWeightLb: { heavy: 14, medium: 7, light: 3 },
    /** Draft light bow and stern guns. They are not part of the broadside. */
    bowSternGunsByClass: {
      flagship: { bow: 0, stern: 2 },
      line: { bow: 0, stern: 2 },
      frigate: { bow: 2, stern: 2 },
      escort: { bow: 2, stern: 2 },
      raider: { bow: 2, stern: 2 },
      trade: { bow: 0, stern: 0 },
      fireShip: { bow: 0, stern: 0 },
    },
    /** Draft size groups for the light- and heavy-gun damage rules. */
    smallClasses: ["raider", "escort", "fireShip"],
    bigClasses: ["flagship", "line"],
    /** Draft: light guns do this share of damage against BIG ships. */
    lightGunVsBigMultiplier: 0.5,
    /** Draft: heavy guns do this multiple against SMALL ships. */
    heavyGunVsSmallMultiplier: 1.5,
    /** Draft damage capacity shares of the hull points, by area. */
    damageAreaShareOfHull: { sails: 0.3, masts: 0.4, rudder: 0.2, guns: 0.3 },
    /** Draft share of a broadside's pounds that hits the hull. Area weights:
     *  hull, sails, masts, rudder, guns, crew. They must total 100. */
    objectiveAreaWeights: {
      sink: { hull: 70, sails: 5, masts: 5, rudder: 5, guns: 10, crew: 5 },
      capture: { hull: 10, sails: 3, masts: 5, rudder: 7, guns: 30, crew: 45 },
    },
    /** Draft: class durability against all damage. A raider is fragile, a
     *  flagship is deliberately hard to sink; this only tunes duel length. */
    classDamageTakenMultiplier: {
      raider: 1.75,
      escort: 1,
      frigate: 1,
      trade: 1,
      fireShip: 1,
      line: 1,
      flagship: 0.55,
    },
    /** Draft: one crewman is lost for this many pounds of damage. */
    crewKillPounds: 10,
    /** AGREED: grape at x2 only within this range; otherwise round at x1. */
    grapeRangeKm: 0.3,
    /** AGREED: chain does this multiple against sails and masts. */
    chainDamageMultiplier: 2,
    /** AGREED: grape does this multiple against crew. */
    grapeDamageMultiplier: 2,
    /** Draft reload time multiplier at full and minimum useful crew. The
     *  value moves in a straight line between them. */
    reloadMultiplierAtFullCrew: 1,
    reloadMultiplierAtMinimumCrew: 3,
    /** Draft: sailing with no effective sail drifts at this share of wind speed. */
    driftWindSpeedShare: 0.1,
    /** Draft: a ship with no rudder still turns at this share of normal rate. */
    zeroRudderTurnShare: 0.1,
    /** Draft: a repairing ship must be out of combat this many real seconds. */
    combatSeconds: 30,
    /** Draft: a full 0-to-100 repair of the five areas uses this share of the
     *  ship's repair-material capacity. */
    repairMaterialShareForFullRestore: 0.5,
    /** Draft repair rates at full crew, in percentage points per game hour. */
    repairRatePctPerGameHour: { hull: 1.5, sails: 4, masts: 2, rudder: 3, guns: 2.5 },
    /** Draft: a drifting ship with no repair materials loses this share of
     *  maximum hull per game hour. */
    driftHullDamageSharePerGameHour: 0.002,
    /** How many recent combat events are kept for the next updates. Draft. */
    maxCombatEvents: 500,
    /** Draft: at most one notification of each kind per ship per real minute. */
    noticeCooldownSeconds: 60,
    /** Draft: how many private battle-log lines are kept for one player. */
    maxBattleLogLines: 30,
    /** Draft: port repairs are this much faster than the same work at sea. */
    portRepairRateMultiplier: { stores: 4, pay: 6 },
    /** Draft: paying locals costs this multiple of the repair materials value. */
    portRepairPayMultiplier: 2,
    /** Draft: battle orders, running, surrender, stances and battle zones. */
    fireWhileRunning: true,
    /** Draft: a running ship re-steers away from enemies this often. */
    runRecomputeSeconds: 2,
    /** Draft: out of every enemy's sight this long and the run succeeds. */
    runEscapeSeconds: 60,
    /** Draft: a run keeps this much open water ahead when steering. */
    runOpenWaterKm: 8,
    /** Draft: stances look this far for a new fight. */
    stanceEngageRangeKm: 3,
    /** Draft: fight-if-attacked keeps its attacker inside this range. */
    stanceFightRangeKm: 1.5,
    /** Draft: a player with a ship this close may accept a surrender. */
    surrenderAcceptRangeM: 1_000,
    /** Draft: ships this close to an engaged enemy form a battle zone. */
    battleZoneKm: 1.5,
    /** Draft: battle-zone players receive world updates this many times a second. */
    battleSendRate: 10,
    /** Draft: merge visible fire effects to this many per ship per second. */
    maxFireEffectsPerShipPerSecond: 2,
    /** Draft: an engaged target unseen this many real seconds ends the chase (3E). */
    targetLostCombatSeconds: 30,
    /** Draft: stand-and-fire closes to this range, in metres. */
    engageRangeM: 250,
    /** Draft: hysteresis: close again only beyond this range, in metres. */
    engageHysteresisM: 450,
    /** Draft: pivoting at rest uses this share of the normal turn rate. */
    pivotRateAtRestShare: 0.15,
    /** Draft: hove-to sails stop over this many game seconds. */
    hoveToStopGameSeconds: 10,
    /** Draft: match the target about this far abeam, in metres. */
    alongsideAbeamM: 250,
    /** Draft: Alongside matches speed within this share. */
    alongsideSpeedToleranceShare: 0.15,
    /** Draft: a fleet leader's slow pass when the target is stopped, in knots. */
    fleetEngageSpeedKnots: 3,
    /** Neutral values for systems that arrive later. Keep at 1.0 for now. */
    seaStateHitMultiplier: 1,
    crewAccuracyMultiplier: 1,
    moraleHitMultiplier: 1,
    seaStateSpeedMultiplier: 1,
    crewSkillSpeedMultiplier: 1,
    moraleSpeedMultiplier: 1,
    crewSkillReloadMultiplier: 1,

    /** Draft: boarding, captured crews, fire and friendly fire (3D). */
    transferRangeM: 300,
    /** Draft: crew transfer is instant for now. */
    transferSeconds: 0,
    /** Draft: an abandoned hull loses this share of its hull each game hour. */
    abandonedDecayPerHour: 0.015,
    /** Draft: the Board order closes to this range. */
    boardingRangeM: 60,
    /** Draft: boarding approach phases and recovery (3E). */
    boardingInterceptSeconds: 2,
    boardingInterceptCapGameSeconds: 60,
    boardingClosingRangeM: 1000,
    boardingAlongsideRangeM: 100,
    boardingAbeamM: 45,
    boardingClosingSpeedBonusKnots: 1.5,
    boardingMaxHeadingDifferenceDeg: 30,
    boardingOvershootSeconds: 5,
    boardingOvershootRangeM: 600,
    boardingTurnBackAngleDeg: 100,
    boardingTurnBackRangeM: 300,
    boardingTurnBackSeconds: 12,
    boardingNoProgressSeconds: 90,
    boardingApproachTimeoutSeconds: 360,
    /** A hull alongside may pivot at this share of its turn rate while slow,
     *  so the eased helm can line up for a grapple. Draft: 0.35. */
    boardingPivotRateShare: 0.35,
    boardingIronsSeconds: 60,
    /** Draft: final approach speed against a stopped target, in knots. */
    boardingApproachSpeedKnots: 2,
    /** Draft: slow for the final approach inside this range. */
    boardingSlowRangeM: 150,
    /** Draft: no closing progress for this many real seconds cancels Board. */
    boardingIrretrievableSeconds: 60,
    /** Draft: re-plan the approach when the target moves this far, in metres. */
    boardingReplanDistanceM: 150,
    /** Draft: the attacker must match the target's speed this closely. */
    boardingSpeedMatchKnots: 3,
    /** Draft: attacker odds are A^exponent / (A^exponent + D^exponent). */
    boardingExponent: 2,
    /** Draft: a boarding fight lasts 60-120 real seconds, 90 by default. */
    boardingMinSeconds: 60,
    boardingMaxSeconds: 120,
    boardingDefaultSeconds: 90,
    /** Draft: this strength ratio ends the fight at once. */
    boardingOutnumberRatio: 3,
    /** Draft: the loser loses this share of its surviving crew. */
    boardingLoserCrewLossShare: 0.8,
    /** Draft: the winner loses at most this share, scaled by closeness. */
    boardingWinnerMaxLoss: 0.4,
    /** Draft: auto-boarding needs at least these odds. */
    boardingAutoOdds: 0.5,
    /** Draft: a weakened target has crew or sails and masts below these shares. */
    boardingWeakenedCrewShare: 0.5,
    boardingWeakenedRigShare: 0.2,
    /** Draft: at most this share of a prize's full crew may become prisoners. */
    capturedPrisonerMaxShare: 0.2,
    /** Draft: a captured crew choice defaults to Join after this long. */
    capturedChoiceSeconds: 120,
    /** Draft: a prisoner eats this share of a normal crewman's provisions. */
    prisonerProvisionShare: 0.5,
    /** AGREED: a port pays this bounty for each prisoner handed over. */
    prisonerBounty: 20,
    /** Draft: sea state multiplier hook until weather arrives. */
    boardingSeaStateModifier: 1,
    /** Draft: very rough seas make boarding impossible; not built yet. */
    boardingMaxSeaState: 6,
    /** Neutral crew quality, morale and health until later prompts. */
    boardingCrewQuality: 1,
    boardingMorale: 1,
    boardingCrewHealth: 1,

    /** Draft: each landed hit starts a fire in 1 hit in 40. */
    fireIgniteChance: 1 / 40,
    /** Draft: a hit on a burning ship adds this much fire strength. */
    fireAddStrength: 10,
    /** Draft fire strength runs 0-100, starting at 20 and growing 0.5/s. */
    fireMaxStrength: 100,
    fireStartStrength: 20,
    fireGrowthPerSecond: 0.5,
    /** Draft: strength x this share of hull per second, x this share of crew. */
    fireHullDamagePerStrengthSecond: 0.0000035,
    fireCrewDamagePerStrengthSecond: 0.0000025,
    /** AGREED: fire fighting costs repair materials and crew time. */
    fireFightStrengthPerSecond: 1.5,
    fireFightMaterialsPerSecond: 0.01,
    /** Draft: without repair materials fire fighting works at this share. */
    fireFightNoMaterialsShare: 0.3,
    /** AGREED: fire may spread about 100 m, modified by the wind. */
    fireSpreadRangeM: 100,
    fireSpreadChancePerStrengthSecond: 0.0001,
    fireSpreadDownwindMultiplier: 2.5,
    fireSpreadUpwindMultiplier: 0.3,
    fireSpreadConeDeg: 45,
    /** Draft: explosion chance below 15% hull, 4% per real minute. */
    explosionHullShare: 0.15,
    explosionChancePerMinute: 0.04,
    blastRangeM: 100,
    blastHullShare: 0.05,
    blastCrewShare: 0.05,

    /** Draft: a miss may land on a friendly ship in a 12 degree cone. */
    friendlyFireChance: 0.05,
    friendlyFireRangeM: 100,
    friendlyFireConeDeg: 12,
    /** Filled by Phase 4: allies list. Empty until then. */
    allies: [] as readonly string[],

    /** Draft: a sinking ship stays visible for this long before removal. */
    sinkSeconds: 20,
  },

  /** Automatic route planning around discovered land. Draft values. */
  flagshipMarker: {
    /** The 3E-c pennant is hidden on the map until the player opts in. */
    pennantDefaultVisible: false as boolean,
    pennantScale: 0.6,
  },
  journey: {
    /** A trail point every this many km, or after this many game seconds. */
    trailPointKm: 1,
    trailPointGameSeconds: 30,
    maxTrailPoints: 3000,
    maxSentPoints: 300,
    /** New points sent in one delta; a full state sends the simplified path. */
    maxTrailUpdatePoints: 20,
    maxLostMarks: 200,
    defaultChartTrail: "selected" as "selected" | "all" | "none",
  },
  route: {
    /** Search grid around the ship and destination. */
    gridKm: 2,
    /** Fallback and long-route grid. Four kilometres keeps a long coastal
     *  search inside the two-millisecond budget while preserving terminal
     *  clearance at ports. */
    coarseGridKm: 4,
    /** Routes this long use the coarse grid; shorter ones get the fine 2 km
     *  grid so local corners and harbour approaches stay precise. */
    kinematicFineKm: 30,
    /** Budget for one kinematic route search, in milliseconds. */
    kinematicBudgetMs: 2,
    /** Smoothed route corners may stray this far from the raw plan. */
    kinematicCorridorKm: 5,
    /** Preferred clearance from known land. */
    clearanceKm: 8,
    /** Hard fallback where the eight-kilometre channel is too narrow. */
    minimumClearanceKm: 4,
    /** Routes pay a soft cost in this band, preferring open water. */
    softClearanceKm: 20,
    /** Weight of the soft clearance cost relative to distance. */
    softClearanceWeight: 0.8,
    /** Start and destination may be this close to land. */
    terminalClearanceKm: 5,
    /** How far ahead to look for newly discovered land across the route. */
    lookAheadKm: 40,
    /** Minimum curve radius as a multiple of the ship's turning radius. */
    curveRadiusFactor: 1.5,
    /** Look-ahead distance when steering along a smooth route curve. */
    steerLookAheadKm: 6,
    /** 4C-fix-2: a ship off the line aims this close ahead until it is back on
     *  the track, so a sideways push is corrected instead of carried along. */
    steerOffTrackLookAheadKm: 2.5,
    /** Draft: a settled ship is considered on the route line inside this. */
    routeLineToleranceMetres: 100,
    /** Predicted path is sampled in this many game seconds. Draft: 2. */
    predictionStepGameSeconds: 3,
    /** Fine two-second steps cover this many game minutes. Draft: 60. */
    predictionFineGameMinutes: 60,
    /** After the fine window, use this coarser game-second step. Draft: 10. */
    predictionCoarseStepGameSeconds: 10,
    /** Safety horizon for a route that never makes progress. Draft: 48 hours. */
    predictionMaxGameHours: 48,
    /** Simplify a predicted path to this tolerance, in metres. Draft: 15 m. */
    predictionToleranceM: 15,
    /** Hard ceiling on points in one predicted path. Draft: 400. */
    predictionMaxPoints: 400,
    /** Refresh a prediction at least this often, in game seconds. Draft: 15. */
    predictionRefreshGameSeconds: 15,
    /** Recompute when the wind moves by more than this. Draft: 5 degrees. */
    predictionWindChangeDeg: 5,
    /** Recompute when wind strength changes by this share. Draft: 15%. */
    predictionWindSpeedChangeShare: 0.15,
    /** Recompute when damage changes speed or turn rate by this share. Draft: 10%. */
    predictionPerformanceChangeShare: 0.10,
    /** Recompute when the ship is this far from the drawn line. Draft: 150 m. */
    predictionOffLineKm: 0.15,
    /** At most this many ships per player are refreshed in one pass. */
    predictionShipsPerRefresh: 6,
    /** Draft budget for the prediction job per server tick, in milliseconds. */
    predictionBudgetMs: 2,
    /** Server route curve spacing sent to the client. */
    curveSampleKm: 1.5,
    /** Hard ceiling on points in one route curve. */
    maxCurvePoints: 200,
    /** Search boxes grow by this much when no route is found. */
    searchMarginKm: 80,
    /** Never grow a single search beyond this margin. */
    maxSearchMarginKm: 480,
    /** Hard limit on expanded grid nodes per search. */
    maxNodes: 20_000,
    /** Shortest representation the planner may produce. */
    maxWaypoints: 50,
    /** Plans allowed per player per real second. */
    maxPlansPerSecond: 4,
    /** Do not re-plan the same ship more often than this many server ticks. */
    minReplanTicks: 5,
  },

  /** Flagship loss, inheritance and victory. Draft unless marked AGREED. */
  elimination: {
    /** Draft: only damage in the last 600 real seconds is credited. */
    creditSeconds: 600,
    /** Draft: an abandoned flagship counts as lost below this crew share. */
    flagshipAbandonCrewShare: 0.1,
    /** AGREED: money is part of "everything they own". */
    inheritMoney: true,
    /** Draft: at most this many humans may share one navy in a test room. */
    maxTeamPlayers: 2,
    /** Draft: flagship danger warning at or below this hull share. */
    flagshipDangerHullShare: 0.3,
    /** Draft: at most one flagship danger notice per player per minute. */
    dangerNoticeSeconds: 60,
  },

  /** Player identity and rooms. */
  players: {
    /** In test and dev rooms only, remove a disconnected player after this
     *  many seconds. Normal rooms never remove one. Draft: 1,800 seconds. */
    ghostRemoveAfterSeconds: 1_800,
  },

  /** Port sizes and the port rules shared by the server and the chart. */
  ports: {
    /** Open-water distance from the real coast for a port's anchorage. */
    anchorageOffshoreKm: 3,
    /** A test or dev room starts this far from its chosen port. */
    startDistanceKm: 40,
    /** Real seconds between a waiting ship's attempts for a free place. */
    dockingRetrySeconds: 5,
    /** 3L-e Draft: one payment cycle is three game days (30 real minutes). */
    incomeCycleGameDays: 3,
    /** AGREED: each counted route adds 15% of base income. */
    incomeRouteShare: 0.15,
    /** AGREED: at most four routes count at one port. */
    incomeRouteCap: 4,
    /** Draft port values, by size. Only docking capacity is used yet. */
    battle: {
      /** AGREED guns by class: heavy/medium/light. */
      guns: {
        S: { heavy: 0, medium: 10, light: 10 },
        M: { heavy: 10, medium: 12, light: 8 },
        L: { heavy: 40, medium: 20, light: 10 },
      },
      /** Pounds per gun class, as for ships. */
      gunPounds: { heavy: 14, medium: 7, light: 3 },
      /** AGREED base health. */
      health: { S: 2_000, M: 5_000, L: 12_000 },
      /** AGREED battery range in km. */
      rangeKm: 1.2,
      /** Draft reload on the battle clock; tuned down from 3.0 so one line
       *  ship loses to a large port and three ships win with real damage. */
      reloadGameMinutes: 1,
      /** Ship hit bands plus the Draft 1.0 km to battery-range band. */
      hitBands: [
        { maxKm: 0.3, chance: 0.5 },
        { maxKm: 0.6, chance: 0.3 },
        { maxKm: 1.0, chance: 0.12 },
        { maxKm: 1.2, chance: 0.06 },
      ],
      /** AGREED tier bonuses. */
      tierGunBonus: 0.2,
      tierHealthBonus: 0.3,
      tierRangeBonusKm: 0.1,
      /** AGREED build times, in game days, for tiers 1, 2 and 3. */
      buildGameDays: [1, 2, 3],
      /** Draft resource cost by target tier, before the size multiplier. */
      buildCost: {
        1: { timber: 60, repairMaterials: 20 },
        2: { timber: 150, repairMaterials: 50 },
        3: { timber: 300, repairMaterials: 100 },
      },
      sizeBuildMultiplier: { S: 0.5, M: 1, L: 2 },
      /** AGREED aggressor memory after the last shot, in real seconds. */
      aggressorRealSeconds: 120,
      /** Draft attack range for a stand-and-fire port attack. */
      engageRangeKm: 0.6,
      /** Draft repair rules. */
      repairBlockRealSeconds: 120,
      unownedRepairSharePerGameHour: 0.005,
      ownedRepairSharePerGameHour: 0.02,
      repairMaterialTonnesPerFivePercent: 1,
      /** AGREED capture ranges, in km, before weather and night. */
      captureRangeKm: { S: 15, M: 20, L: 30 },
      captureHoldRealSeconds: 300,
      captureHealthShare: 0.25,
      nightStartGameHour: 6,
      nightEndGameHour: 18,
      /** Draft docked-ship push distance after a capture. */
      dockedPushKm: 3,
      /** Draft port values for elimination, plus 25% per tier. */
      value: { S: 3_000, M: 8_000, L: 20_000 },
      valueTierBonus: 0.25,
    },
    sizes: {
      S: {
        dockingCapacity: 4,
        incomePer30Minutes: 400,
        storageTonnes: 1_000,
        crewPool: 200,
        lookoutRangeKm: 15,
      },
      M: {
        dockingCapacity: 8,
        incomePer30Minutes: 800,
        storageTonnes: 2_000,
        crewPool: 400,
        lookoutRangeKm: 20,
      },
      L: {
        dockingCapacity: 16,
        incomePer30Minutes: 1_200,
        storageTonnes: 3_000,
        crewPool: 900,
        lookoutRangeKm: 30,
      },
    },
  },

  /**
   * 3I research. AGREED costs and sources are marked; effect numbers are
   * Draft. One unit is this many points. Every upgrade is bought with units.
   */
  research: {
    /** Draft: one research unit costs this many points. */
    pointsPerUnit: 100,
    /** AGREED level costs in units, except the cold items and Fortification. */
    levelCostUnits: [1, 2, 4] as const,
    /** AGREED: each cold-weather item has one level and costs two units. */
    coldCostUnits: 2,
    /** AGREED: Fortification tiers cost 3, 6 and 12 units. */
    fortificationCostUnits: [3, 6, 12] as const,
    /** AGREED first-discovery points by port size. */
    foundPortPoints: { S: 15, M: 25, L: 40 },
    /** AGREED capture points by port size. */
    capturedPortPoints: { S: 120, M: 250, L: 500 },
    /** AGREED: each newly discovered 25 km block gives this many points. */
    blockPoints: 0.5,
    /** Draft: a ship fitting costs this share of its price per missing level. */
    fittingPriceSharePerLevel: 0.05,
    /** AGREED: fitting keeps the ship docked for one game day. */
    fittingDockGameDays: 1,
    /** AGREED: total price discounts never exceed 60% (multiplier floor 0.4). */
    minimumPriceMultiplier: 0.4,
    /** Draft: the share of a prize's surviving crew that joins by default. */
    prizeJoinBase: 0.7,
    /** AGREED: three capture points unlock the next level. */
    capturePointsPerLevel: 3,
    /** Draft first-hour simulation: three ports found, blocks and one small port. */
    firstHour: {
      foundPortSizes: ["S", "M", "L"] as const,
      discoveredBlocks: 100,
      capturedPortSize: "S" as const,
    },

    /** Draft: every numeric effect, indexed by level (L1, L2, L3). */
    effects: {
      copperSpeed: [0.03, 0.05, 0.08],
      improvedRiggingDeg: [2, 4, 6],
      chronometerSight: [0.05, 0.10, 0.15],
      nightWatchSight: [0.10, 0.20, 0.30],
      masterPilotsDamage: [0.25, 0.50, 0.75],
      masterPilotsFreeSeconds: [0.1, 0.2, 0.3],
      gunCarriagesReload: [0.05, 0.10, 0.15],
      gunneryHit: [1.03, 1.06, 1.10],
      specialistChainGrape: [2.2, 2.4, 2.6],
      specialistGrapeRangeM: [350, 400, 450],
      fireShipIgnitionBonusM: [25, 25, 25],
      fireShipSpot: [1, 0.8, 0.8],
      fireShipPrice: [1, 1, 0.7],
      hotShotChance: [1 / 20, 1 / 15, 1 / 10],
      coldSuppliesDays: [10, 10, 10],
      lightningReduction: [0.33, 0.66, 0.90],
      stormDamageReduction: [0.10, 0.20, 0.30],
      shipyardDiscount: [0.10, 0.20, 0.30],
      warehouseStorage: [0.25, 0.50, 0.75],
      harbourSpeed: [0.20, 0.40, 0.60],
      marketIncome: [0.10, 0.20, 0.30],
      hospitalCost: [0.25, 0.50, 0.75],
      lookoutRange: [0.20, 0.40, 0.60],
      signalRotation: [0.20, 0.35, 0.50],
      boardingStrength: [1.05, 1.10, 1.15],
      prizeCrewBonus: [0.10, 0.20, 0.30],
      blockadeSupplies: [0.05, 0.10, 0.15],
      dockyardSeaRepair: [0.10, 0.20, 0.30],
      weatherlyStorm: [0.10, 0.15, 0.20],
      jamaicaIncome: [0.10, 0.20, 0.30],
      hondurasTimber: [0.25, 0.50, 0.75],
      navigationActs: [0.18, 0.21, 0.25],
      saneHullSpeed: [0.03, 0.05, 0.08],
      raidingSpeed: [0.05, 0.10, 0.15],
      biscuitSupplies: [0.05, 0.10, 0.15],
      caribbeanPlanters: [0.25, 0.50, 0.75],
      pacificIncome: [0.10, 0.20, 0.30],
      francoDutchDiscount: [0.25, 0.50, 0.75],
      heavyTimbersHull: [0.02, 0.04, 0.06],
      havanaRepairMaterial: [0.10, 0.20, 0.30],
      stoutBatteriesHealth: [0.10, 0.20, 0.30],
      silverOutput: [0.25, 0.50, 0.75],
      riverPlateHides: [0.25, 0.50, 0.75],
      riverPlateIncome: [0.10, 0.20, 0.30],
      treasureCargo: [0.04, 0.08, 0.12],
      treasureSilverShare: [0.06, 0.07, 0.08],
      shallowDraughtM: [0.1, 0.2, 0.3],
      roomyHolds: [0.04, 0.08, 0.12],
      dykeFortCost: [0.10, 0.20, 0.30],
      guianasOutput: [0.10, 0.20, 0.30],
      guianasIncome: [0.10, 0.20, 0.30],
      caribbeanFreePortsIncome: [0.10, 0.20, 0.30],
      bankingPurchase: [0.03, 0.06, 0.09],
      /** Base per-ship sight radii, AGREED 25 km and 15 km for a fire ship. */
      shipSightKm: 25,
      fireShipSightKm: 15,
    },
  },

  /** Goods, port production, prices and trading. Draft values. */
  trade: {
    /** Posted base prices in pieces of eight per tonne. */
    prices: {
      hides: 10,
      sugar: 15,
      tobacco: 20,
      coffee: 25,
      rum: 30,
      silver: 100,
      whaleOil: 20,
      provisions: 5,
      timber: 8,
      cloth: 10,
      repairMaterials: 12,
      ammunition: 15,
    },

    /** Port production and NPC stock, all on game time. Draft values. */
    production: {
      /** One production cycle lasts this many game days. Draft: 3. */
      cycleGameDays: 3,
      /** The port's regional good produced each cycle. Draft: 20 t. */
      regionalGoodTonnes: 20,
      /** Each of the two basic resources produced each cycle. Draft: 30 t. */
      basicResourceTonnes: 30,
      /** Repair materials a usable port produces each cycle. Draft: 10 t. */
      repairMaterialsTonnes: 10,
      /** Ammunition a usable port produces each cycle. Draft: 10 t. */
      ammunitionTonnes: 10,
      /** NPC stock cap per resource, by port size. Draft values. */
      npcStockCapTonnes: { S: 150, M: 300, L: 450 },
      /** NPC stock starts at this share of each resource cap. Draft: full. */
      npcStartStockShare: 1,
      /** NPC repair materials added each cycle. Draft: 30 t. */
      npcRefillRepairMaterialsTonnes: 30,
      /** NPC ammunition added each cycle. Draft: 30 t. */
      npcRefillAmmunitionTonnes: 30,
      /** Port storage starts at this share of its limit. Draft: half. */
      storageStartShare: 0.5,
    },

    /** Price movement. Draft values. */
    pricesCycle: {
      /** Prices change this often in game days. Draft: 60. */
      shiftGameDays: 60,
      /** Each region's new trend is within this share, up or down. Draft: 30%. */
      regionalTrendMax: 0.3,
      /** Each port's new random factor is within this share. Draft: 10%. */
      portRandomMax: 0.1,
      /** A port sells its own regional good for this share of its price. Draft: 75%. */
      producerFactor: 0.75,
      /** Posted prices never fall below this many pieces. */
      minimumPrice: 1,
    },

    /** Test and dev rooms consume provisions faster. Draft: ten times. */
    testHungerMultiplier: 10,
    /** Normal rooms consume provisions at the ordinary rate. */
    normalHungerMultiplier: 1,
    /** 3L-d Draft: a trade route may never hold more than this share in silver. */
    routeSilverShare: 0.05,
    /** 3L-d Draft: default and maximum round-trip time limit in real minutes. */
    routeDefaultLimitMinutes: 30,
    routeMaxLimitMinutes: 180,
    /** 3L-d test/dev: how many route trips the developer shortcut settles. */
    routeFastTrips: 3,
    /** The largest &hunger= multiplier a test/dev room accepts. */
    maxTestHungerMultiplier: 1_000,
  },

  /** The four navies, their real starts and their draft hull colours. */
  navies: {
    British: {
      start: { lonDeg: -79.5, latDeg: 13 },
      flagshipCruiseKnots: 6,
      hullColor: "#9b2d2d",
      firstNpcPort: "Montego Bay",
    },
    Dutch: {
      start: { lonDeg: -45, latDeg: 3 },
      flagshipCruiseKnots: 5.5,
      hullColor: "#d9822b",
      firstNpcPort: "Belem",
    },
    Spanish: {
      start: { lonDeg: -50, latDeg: -37.5 },
      flagshipCruiseKnots: 5.5,
      hullColor: "#c9a227",
      firstNpcPort: "Maldonado",
    },
    French: {
      start: { lonDeg: -84, latDeg: -10 },
      flagshipCruiseKnots: 6.5,
      hullColor: "#2f4f8f",
      firstNpcPort: "Paita",
    },
  },

  /** The placeholder starting area for new players. */
  world: {
    /** New ships spawn this far from the start centre. */
    startRadiusKm: 6,
    /** New ships are never placed closer than this to each other. */
    minimumSeparationKm: 1.5,
    /** Draft: a second test-room player starts this far from the first. */
    testNeighbourMinKm: 2,
    testNeighbourMaxKm: 4,
  },

  /**
   * 3H-c Draft: neutral traffic, privateers and escort work. The counts keep a
   * normal room alive without turning it into a fleet battle; every number is
   * a playtest value in one place.
   */
  npcs: {
    /** Neutral merchant hulls in a full room. */
    merchantCount: 12,
    /** Independent whaling groups, and the hulls in each group. */
    whalerGroups: 2,
    whalerGroupSizes: [2, 3] as const,
    /** Privateers available in a full room. */
    privateerCount: 3,
    /** The NPC brain runs at this frequency; the world still steps every tick. */
    brainHz: 2,
    /** How far a privateer looks for neutral trade to raid. */
    raidRangeKm: 18,
    /** Neutral merchants and whalers pick a next port inside this range. */
    voyageRangeKm: 60,
    /** Spread long route plans so the first neutral brain tick is not a spike. */
    routePlansPerBrain: 1,
    /** A neutral hull stopped this long tries a seaward recovery course. */
    stuckRecoverGameMinutes: 8,
    /** Neutral routes get a bounded coarse search; a partial local course is enough. */
    maxRouteNodes: 60,
    routeMarginKm: 10,
    routeGridKm: 16,
    /** A hired escort follows its protected ship at this distance. */
    escortOffsetKm: 1.1,
    /** Re-plan an escort or group follower only after the target has moved this far. */
    followReplanKm: 3.5,
    /** A privateer on patrol wanders inside this radius of its home port. */
    patrolRadiusKm: 9,
    /** One contract lasts this many game days. */
    contractGameDays: 6,
    /** A privateer contract fee, and the separate escort fee. */
    privateerFee: 1_200,
    escortFee: 900,
    /** Neutral cargo is generated inside these tonne bands. */
    merchantCargoMinTonnes: 42,
    merchantCargoMaxTonnes: 180,
    whalerCargoMinTonnes: 24,
    whalerCargoMaxTonnes: 72,
    /** A lost or claimed NPC hull returns after this many real minutes. */
    replacementRealMinutes: 30,
    /** NPCs see this far for their own simple decisions. */
    sightKm: 14,
  },

  /** Draft: test-room helpers. The whole panel is removed before release. */
  /** Online lobbies, join codes and the lobby screen. Draft values. */
  lobby: {
    /** A join code is this many characters. */
    codeLength: 5,
    /** At most this many players may share one navy and be teammates. */
    maxPlayersPerNavy: 2,
    /** A lobby holds at most this many captains. */
    maxPlayers: 8,
    /** A navy must have a player before the host may start. Set to 1 for
     *  solo testing; the design value is 2. */
    minNavies: 2,
    /** Flagship names stay inside these lengths until the game starts. */
    flagshipNameMin: 2,
    flagshipNameMax: 24,
    /** An empty lobby is discarded after this many real minutes. */
    emptyDiscardMinutes: 30,
    /** A join code is not reused for this many real hours. */
    codeActiveHours: 24,
    /** A directory reservation retries this many codes before giving up. */
    codeAttempts: 100,
    /** Draft: a return-to-lobby request lasts this many real seconds. */
    returnToLobbyRequestSeconds: 60,
    /** Draft: after a failed request, its author waits this long to ask
     *  again. */
    returnToLobbyCooldownSeconds: 120,
    /** Draft: a running lobby game is saved this often, in real seconds. */
    autosaveSeconds: 60,
    /** Draft: a saved game with no activity for this many days is removed. */
    savedGameDays: 30,
  },

  /** Username/password accounts. Supabase Auth receives a made-up email. */
  accounts: {
    usernameMin: 3,
    usernameMax: 20,
    passwordMin: 8,
    displayNameMin: 2,
    displayNameMax: 24,
    emailDomain: "armadas-1805.carltonjamie714.workers.dev",
    /** Cache the project's public signing keys for one hour. */
    jwksCacheSeconds: 3_600,
  },

  testing: {
    /** Enemy dummies appear this far from the spawning player. Draft: 3 km. */
    enemySpawnDistanceKm: 3,
    /** The test tools panel can spawn at most this many at once. Draft: 6. */
    maxEnemySpawn: 6,
    /** A dummy with `runs` runs below this hull share. Draft: 50%. */
    dummyRunHullShare: 0.5,
    /** A dummy with `surrenders` strikes below this hull share. Draft: 30%. */
    dummySurrenderHullShare: 0.3,
    /** 3J-a: structured events kept for the on-demand session report. */
    recorderLimit: 3_000,
    /** 3J-a: real seconds between performance samples. */
    perfSampleRealSeconds: 5,
    /** 3J-a: most recent errors and rejected orders listed in a report. */
    reportErrorLimit: 30,
  },

  /** 3H-b2: look ahead on a fixed cadence and stand off a closing coast. */
  coastSafety: {
    /** Real seconds between safety probes. */
    intervalRealSeconds: 2,
    /** Normal forward probe distance in km. */
    probeKm: 3,
    /** A lee shore is probed this much further ahead. */
    leeShoreMultiplier: 2.5,
    /** Half-angle of the forward probe, in degrees. */
    halfAngleDeg: 35,
    /** An approach inside this range of any port anchorage is already safe. */
    portRelaxKm: 1.5,
  },

  /** What happens when a ship meets land or the chart edge. */
  coast: {
    /** How far apart the path is sampled, in km, so thin land is not skipped. */
    pathSampleKm: 0.25,
    /** How far short of a chart edge a ship stops, in km. */
    stopMarginKm: 0.1,
    /** Open-water clearance a stopped ship keeps from land, in km. */
    offshoreClearanceKm: 1,
    /** How far from land a ship starts looking for a seaward tack, in km. */
    tackAwarenessKm: 5,
    /** How far a seaward probe looks for open water, in km. */
    offshoreProbeKm: 12,
    /** Ray directions used to find the seaward side of a coast. */
    offshoreProbeRays: 16,
  },

  /** TEMP-DEBUG: built-in dev-room load test. Remove with the bot code. */
  loadTest: {
    minBots: 0,
    maxBots: 300,
    fakePlayers: 8,
    /** Share of bots that start near the first human, within these distances. */
    nearHumanShare: 0.1,
    nearHumanMinKm: 3,
    nearHumanMaxKm: 40,
    /** Bots sail to nearby sea points so every order is a normal order. */
    destinationMinKm: 40,
    destinationMaxKm: 250,
    /** Search boxes for the rest of the fleet. */
    caribbean: {
      lonMinDeg: -88,
      lonMaxDeg: -60,
      latMinDeg: 10,
      latMaxDeg: 22,
    },
    northernSouthAmerica: {
      lonMinDeg: -82,
      lonMaxDeg: -50,
      latMinDeg: 0,
      latMaxDeg: 12,
    },
  },

  /** Server loop values. */
  server: {
    /** World updates per real second. Draft: 10. */
    tickHz: 10,
    /** Draft: a 100-ship world step must stay under this many milliseconds. */
    maxWorldStepMs: 16,
    /** Updates sent to each player per real second. Draft: 5. */
    broadcastHz: 5,
    /** Longest room code accepted from the web address. Draft: 24. */
    maxRoomCodeLength: 24,
  },

  /** Network budget and stream timing. Draft values. */
  network: {
    /** A socket above this send buffer is skipped until it drains. Draft: 64 KB. */
    slowClientBufferBytes: 64 * 1024,
    /** Re-send a full state after this long as a safety net. Draft: 10 s. */
    fullStateEverySeconds: 10,
    /** Round-trip ping period. Draft: 2 s. */
    pingIntervalSeconds: 2,
    /** 4C-fix-2: a hidden tab sends one of these, in REAL seconds. A hidden
     *  tab throttles timers, so it is deliberately short. Draft: 2 s. */
    heartbeatSeconds: 2,
    /** 4C-fix-2: the server keeps a silent but open connection for this long
     *  before treating it as disconnected. Draft: 120 s. */
    hiddenTabGraceSeconds: 120,
    /** Own-fleet detail (ship panel) is sent at this period. Draft: 0.5 s. */
    fleetDetailSeconds: 0.5,
    /** A battle-zone player gets the fast rate within this radius. Draft: 3 km. */
    battleZoneRadiusKm: 3,
    /** Receive samples used by the performance panel. Draft: 5 s. */
    performanceWindowSeconds: 5,
    /** Ships farther than this from the camera may update slowly. Draft: 5 km. */
    farEntityKm: 5,
    /** Far ships update at this many updates a second. Draft: 2. */
    farEntityHz: 2,
    /** Data saver sends far ships once a second. Draft: 1. */
    farEntitySaverHz: 1,
    /** Data saver battle-zone rate. Draft: 7 Hz. */
    dataSaverBattleHz: 7,
    /** A laggy link for this long switches data saver on. Draft: 5 s. */
    poorForSeconds: 5,
    /** A good link for this long switches it off. Draft: 15 s. */
    recoverAfterSeconds: 15,
    /** Poor-connection thresholds. Draft: 250 ms ping, 400 ms snapshot age. */
    poorPingMs: 250,
    poorSnapshotAgeMs: 400,
    /** Battle-log text only needs to refresh this often. Draft: 1 s. */
    battleLogSeconds: 1,
    /** Own-ship route/path detail refreshes less often than damage. Draft: 1 s. */
    fleetRouteSeconds: 1,
    /** Keep each update's combat event list bounded. Draft: 24 newest. */
    maxCombatEventsPerMessage: 24,
    /** Data saver keeps fewer combat effects. Draft: 8 newest. */
    dataSaverEffectEvents: 8,
  },

  /** Fog of war and the chart's private map blocks. */
  fog: {
    /** How far every ship can see in daylight, in km. */
    sightRangeKm: 25,
    /** 3K Draft: the moon and lights change sight. The Developer sheet can turn it off. */
    nightSightEnabled: true,
    /** Width of the soft edge of the live sight circle, in km. */
    sightFeatherKm: 2,
    /** Discovery grid cell, and the map block sent for chart painting, in km. */
    discoveryCellKm: 5,
    chartBlockKm: 25,
    /** Keep each websocket state message small by batching block geometry. */
    maxBlocksPerMessage: 8,
    /** Dev rooms send no more than this many blocks in any one second. */
    blockBatchPerSecond: 40,
  },

  /** Camera limits and chart drawing for the client. */
  view: {
    minKmAcross: 5,
    maxKmAcross: 300,
    startKmAcross: 60,
    /** Ship-view zoom range, measured across the shorter screen side. */
    shipMinKmAcross: 4,
    shipMaxKmAcross: 30,
    /** Chart-screen zoom range. */
    chartMinKmAcross: 25,
    /** Below this view width the chart draws vector blocks, not its texture. */
    chartDetailThresholdKm: 300,
    /** Distance over which the texture and vector layers cross-fade. */
    chartDetailFadeKm: 40,
    /** How dark remembered land and sea are outside a live sight circle. */
    fogDimAlpha: 0.52,
    /** Mix of the remembered sea colour into paper. */
    dimSeaBlend: 0.74,
    /** Mix of the lighter water line into remembered land. */
    dimWaterBlend: 0.55,
    /** Mix of the ink coast into remembered land. */
    dimInkBlend: 0.62,
    /** Extra screen widths of nearby chart blocks kept ready while panning. */
    blockMarginScreens: 0.5,
    /** Hard ceiling on live block graphics; nearest blocks win. */
    maxLiveBlockGraphics: 300,
    /** Maximum side of the cached chart texture, in pixels. */
    chartCacheMaxPx: 2_048,
    /** The chart cache redraws no more often than this. */
    chartCacheRebuildMs: 1_000,
    /** Concentric soft rings outside each live sight circle. */
    sightFeatherRings: 3,
    /** Opacity of the innermost soft sight ring. */
    sightFeatherAlpha: 0.38,
    /** How quickly each outward sight ring fades. */
    sightFeatherFade: 0.7,
    /** Night wash over the ship view; the paper HUD and chart stay clear. */
    nightTintStrength: 0.32,
    /** Live wind streaks in the ship and chart views. */
    windStreakCount: 24,
    windStreakMinPx: 22,
    windStreakMaxPx: 88,
    windStreakAlpha: 0.22,
    windStreakWidthPx: 1.2,
    windStreakSpeedPxPerSec: 18,
    /** Port markers, label zoom rules and hit padding. */
    portMarkerRadiusPx: { S: 5, M: 6.5, L: 8 },
    portMarkerHitPadPx: 10,
    portLabelFontPx: 12,
    /** Route dots stay ten screen pixels apart at every zoom. */
    routeDotSpacingPx: 10,
    routeDotRadiusPx: 1.5,
    /** Remembered ports outside a sight circle are faded to this opacity. */
    portDimAlpha: 0.45,
    /** Medium labels appear at this zoom or closer, small only much closer. */
    mediumPortLabelMaxKm: 150,
    smallPortLabelMaxKm: 40,
    /** Chart scale ruler: a readable bar and the distances it can show. */
    chartRulerMinPx: 64,
    chartRulerMaxPx: 150,
    chartRulerStepsKm: [25, 50, 100, 250, 500, 1_000, 2_000, 4_000],
    /** Pick a tile level whose tiles are no larger than this share of the
     *  view. Two means a view spans at least two tiles. */
    tileLevelPickFactor: 2,
    /** Hard ceiling on chart points drawn in one frame. */
    maxDrawnPoints: 30_000,
    /** Ink coast line and the lighter water line outside it, in screen px. */
    coastLinePx: 1.5,
    waterLinePx: 7,
    /** TEMP-DEBUG: 5 km grid is hidden when a cell is smaller than this. */
    borderGridMinPx: 12,
    borderLineAlpha: 0.5,
  },
} as const;

/** The shape of the whole settings file, for code that wants to pass it around. */
export type Settings = typeof settings;
