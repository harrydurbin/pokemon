// =========================================================================
// engine.js: move indexing, moveset builder, type math, damage & tactical ai
// =========================================================================

// picks a random element from a non-empty array
function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// translates pokeapi numeric effect_id + effect_chance into battle engine status/heal/boost metadata
function decodeMoveEffect(category, effectId, effectChance) {
  // secondary status inflictions on damaging physical/special moves
  if (category !== "Status") {
    const chance = effectChance > 0 ? effectChance : 10;
    if (effectId === 5) return { effect: null, statusInflict: "burn", statusChance: chance };
    if (effectId === 7) return { effect: null, statusInflict: "paralysis", statusChance: chance };
    if (effectId === 3) return { effect: null, statusInflict: "poison", statusChance: chance };
    return { effect: null, statusInflict: null, statusChance: 0 };
  }

  // dedicated status moves (healing, status ailments, and stat boosts)
  if (effectId === 33 || effectId === 133 || effectId === 215) {
    return { effect: { kind: "heal", ratio: 0.5 }, statusInflict: null, statusChance: 0 };
  }
  if (effectId === 168) {
    return { effect: { kind: "inflict", status: "burn" }, statusInflict: null, statusChance: 0 };
  }
  if (effectId === 68) {
    return { effect: { kind: "inflict", status: "paralysis" }, statusInflict: null, statusChance: 0 };
  }
  if (effectId === 34 || effectId === 67) {
    return { effect: { kind: "inflict", status: "poison" }, statusInflict: null, statusChance: 0 };
  }
  if (effectId === 51) return { effect: { kind: "boost", stats: { atk: 2 } }, statusInflict: null, statusChance: 0 };
  if (effectId === 11) return { effect: { kind: "boost", stats: { atk: 1 } }, statusInflict: null, statusChance: 0 };
  if (effectId === 54) return { effect: { kind: "boost", stats: { spa: 2 } }, statusInflict: null, statusChance: 0 };
  if (effectId === 52) return { effect: { kind: "boost", stats: { def: 2 } }, statusInflict: null, statusChance: 0 };
  if (effectId === 55) return { effect: { kind: "boost", stats: { spd: 2 } }, statusInflict: null, statusChance: 0 };
  if (effectId === 53) return { effect: { kind: "boost", stats: { spe: 2 } }, statusInflict: null, statusChance: 0 };
  if (effectId === 209 || effectId === 323) {
    return { effect: { kind: "boost", stats: { atk: 1, def: 1 } }, statusInflict: null, statusChance: 0 };
  }
  if (effectId === 212) {
    return { effect: { kind: "boost", stats: { spa: 1, spd: 1 } }, statusInflict: null, statusChance: 0 };
  }
  if (effectId === 213) {
    return { effect: { kind: "boost", stats: { atk: 1, spe: 1 } }, statusInflict: null, statusChance: 0 };
  }
  if (effectId === 291) {
    return { effect: { kind: "boost", stats: { spa: 1, spd: 1, spe: 1 } }, statusInflict: null, statusChance: 0 };
  }
  return { effect: null, statusInflict: null, statusChance: 0 };
}

// builds movesById and movesByType lookup indexes from compact move tuples
function buildMoveIndexesFromTuples(tuples) {
  const byId = {};
  const byType = {};
  Object.keys(TYPE_CHART).forEach(t => { byType[t] = []; });

  tuples.forEach(row => {
    const [id, name, type, catCode, power, accuracy, pp, priority, effId, effChance] = row;
    if (!byType[type]) return;
    const category = catCode === "P" ? "Physical" : (catCode === "S" ? "Special" : "Status");
    const decoded = decodeMoveEffect(category, effId || 0, effChance || 0);
    const moveObj = {
      id,
      name,
      type,
      category,
      power: category === "Status" ? 0 : power,
      accuracy: accuracy || 100,
      pp: pp || 15,
      maxPp: pp || 15,
      priority: priority || 0,
      effect: decoded.effect,
      statusInflict: decoded.statusInflict,
      statusChance: decoded.statusChance
    };
    byId[id] = moveObj;
    byType[type].push(moveObj);
  });

  return { byId, byType };
}

// returns the candidate pool of moves available for a given pokemon
function getAvailableMovesForPokemon(poke) {
  const t1 = poke.type1 || "normal";
  const t2 = poke.type2 || "";
  const isPhysical = poke.atk >= poke.spa;
  const prefCat = isPhysical ? "Physical" : "Special";

  const covType = t2 ? t2 : (COVERAGE_MAP[t1] || "ground");
  const combined = [
    ...(moveIndexes.byType[t1] || []),
    ...(t2 ? (moveIndexes.byType[t2] || []) : (moveIndexes.byType[covType] || [])),
    ...(moveIndexes.byType.normal || []).filter(m => m.priority > 0 || m.category === "Status"),
    ...(moveIndexes.byType.fire || []).filter(m => m.category === "Status"),
    ...(moveIndexes.byType.electric || []).filter(m => m.category === "Status"),
    ...(moveIndexes.byType.poison || []).filter(m => m.category === "Status"),
    ...(moveIndexes.byType.psychic || []).filter(m => m.category === "Status"),
    ...(moveIndexes.byType.fighting || []).filter(m => m.category === "Status"),
    ...(moveIndexes.byType.dark || []).filter(m => m.category === "Status")
  ];

  // deduplicate by move id and sort by relevance to the pokemon's stats and types
  const seen = new Set();
  const unique = [];
  for (const m of combined) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      unique.push(m);
    }
  }
  return unique.sort((a, b) => {
    const aStab = (a.type === t1 || a.type === t2) ? 1.35 : 1.0;
    const bStab = (b.type === t1 || b.type === t2) ? 1.35 : 1.0;
    const aCat = a.category === prefCat ? 1.15 : 1.0;
    const bCat = b.category === prefCat ? 1.15 : 1.0;
    const aScore = a.category === "Status" ? 65 : (a.power * aStab * aCat);
    const bScore = b.category === "Status" ? 65 : (b.power * bStab * bCat);
    return bScore - aScore;
  });
}

// builds a balanced 4-move kit (2 primary/coverage attacks + 1 priority + 1 tactical status move)
function generateMoveset(poke) {
  const isPhysical = poke.atk >= poke.spa;
  const prefCat = isPhysical ? "Physical" : "Special";
  const t1 = poke.type1 || "normal";
  const t2 = poke.type2 || "";
  const pool = getAvailableMovesForPokemon(poke);

  const chosen = [];
  const usedNames = new Set();
  const addMove = (m) => {
    if (!m || usedNames.has(m.name)) return false;
    usedNames.add(m.name);
    chosen.push({ ...m, pp: m.maxPp });
    return true;
  };

  // slot 1: strong primary stab attack matching preferred category
  const stabCandidates = pool.filter(m =>
    m.category === prefCat && m.power >= 55 && (m.type === t1 || m.type === t2)
  );
  const anyDamaging = pool.filter(m => m.category !== "Status" && m.power >= 45);
  const slot1Pool = stabCandidates.length ? stabCandidates.slice(0, 4) : anyDamaging.slice(0, 4);
  if (slot1Pool.length) addMove(pickRandom(slot1Pool));

  // slot 2: secondary stab or coverage attack distinct from slot 1
  const covType = t2 ? t2 : (COVERAGE_MAP[t1] || "ground");
  const slot2Candidates = pool.filter(m =>
    !usedNames.has(m.name) &&
    m.category === prefCat &&
    m.power >= 55 &&
    (m.type === covType || (t2 && m.type === t2) || m.type !== t1)
  );
  const slot2Fallback = anyDamaging.filter(m => !usedNames.has(m.name));
  const slot2Pool = slot2Candidates.length ? slot2Candidates.slice(0, 5) : slot2Fallback.slice(0, 5);
  if (slot2Pool.length) addMove(pickRandom(slot2Pool));

  // slot 3: priority attack (priority > 0), or next strongest damaging move
  const prioCandidates = pool.filter(m =>
    !usedNames.has(m.name) && m.category !== "Status" && m.power > 0 && m.priority > 0
  );
  if (prioCandidates.length) {
    addMove(pickRandom(prioCandidates));
  } else if (slot2Fallback.length) {
    const rem = slot2Fallback.filter(m => !usedNames.has(m.name));
    if (rem.length) addMove(pickRandom(rem.slice(0, 4)));
  }

  // slot 4: tactical status move (heal, status ailment, or stat boost)
  addMove(buildTacticalStatusMove(poke, t1, isPhysical));

  for (const m of pool) {
    if (chosen.length >= 4) break;
    addMove(m);
  }

  return chosen.slice(0, 4);
}

// selects a tactical support move tailored to the pokemon's stats and elemental typing
function buildTacticalStatusMove(poke, t1, isPhysical) {
  const bulkScore = poke.hp + poke.def + poke.spd;
  if (bulkScore >= 285) {
    const healId = t1 === "flying" ? 355 : (t1 === "fairy" ? 236 : 105);
    if (moveIndexes.byId[healId]) return { ...moveIndexes.byId[healId], pp: moveIndexes.byId[healId].maxPp };
  }
  if (t1 === "fire" || t1 === "ghost") {
    if (moveIndexes.byId[261]) return { ...moveIndexes.byId[261], pp: moveIndexes.byId[261].maxPp }; // will-o-wisp
  }
  if (t1 === "electric") {
    if (moveIndexes.byId[86]) return { ...moveIndexes.byId[86], pp: moveIndexes.byId[86].maxPp }; // thunder wave
  }
  if (t1 === "poison" || t1 === "grass") {
    if (moveIndexes.byId[92]) return { ...moveIndexes.byId[92], pp: moveIndexes.byId[92].maxPp }; // toxic
  }
  if (poke.atk >= poke.spa + 15 && moveIndexes.byId[14]) {
    return { ...moveIndexes.byId[14], pp: moveIndexes.byId[14].maxPp }; // swords dance
  }
  if (poke.spa >= poke.atk + 15 && moveIndexes.byId[417]) {
    return { ...moveIndexes.byId[417], pp: moveIndexes.byId[417].maxPp }; // nasty plot
  }
  const balId = isPhysical ? 339 : 347; // bulk up or calm mind
  if (moveIndexes.byId[balId]) return { ...moveIndexes.byId[balId], pp: moveIndexes.byId[balId].maxPp };

  return {
    id: 14, name: "Swords Dance", type: "normal", category: "Status",
    power: 0, accuracy: 100, pp: 20, maxPp: 20, priority: 0,
    effect: { kind: "boost", stats: { atk: 2 } }, statusInflict: null, statusChance: 0
  };
}

// computes combined type effectiveness multiplier (0x, 0.25x, 0.5x, 1x, 2x, or 4x)
function getTypeMultiplier(moveType, defType1, defType2) {
  const chart = TYPE_CHART[moveType];
  if (!chart) return 1;
  const multFor = (defType) => {
    if (!defType) return 1;
    if (chart["0x"].includes(defType)) return 0;
    if (chart["2x"].includes(defType)) return 2;
    if (chart["0.5x"].includes(defType)) return 0.5;
    return 1;
  };
  return multFor(defType1) * multFor(defType2);
}

// standard pokemon hp formula (handles shedinja 1 hp special rule)
function calcMaxHp(baseHp, level) {
  if (baseHp === 1) return 1;
  return Math.floor((2 * baseHp * level) / 100) + level + 10;
}

// standard pokemon non-hp stat formula (attack, defense, sp. atk, sp. def, speed)
function calcStat(baseStat, level) {
  return Math.floor((2 * baseStat * level) / 100) + 5;
}

// converts a stat stage (-6 to +6) into its battle multiplier (0.25x to 4.0x)
function stageMultiplier(stage) {
  const clamped = Math.max(-6, Math.min(6, stage));
  return clamped >= 0 ? (2 + clamped) / 2 : 2 / (2 - clamped);
}

// constructs a fresh battle-ready fighter object with calculated stats, status=null, and moves
function createFighter(poke, level, customMoves = null) {
  const maxHp = calcMaxHp(poke.hp, level);
  const moves = (customMoves || generateMoveset(poke)).map(m => ({ ...m, pp: m.maxPp }));
  return {
    ...poke,
    level,
    maxHp,
    currentHp: maxHp,
    status: null, // null | "burn" | "paralysis" | "poison"
    stats: {
      atk: calcStat(poke.atk, level),
      def: calcStat(poke.def, level),
      spa: calcStat(poke.spa, level),
      spd: calcStat(poke.spd, level),
      spe: calcStat(poke.spe, level)
    },
    stages: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moves
  };
}

// returns a fighter's stat value after applying stage boosts and paralysis speed penalty (0.5x)
function getEffectiveStat(fighter, statKey) {
  let val = fighter.stats[statKey] * stageMultiplier(fighter.stages[statKey]);
  if (statKey === "spe" && fighter.status === "paralysis") {
    val *= 0.5;
  }
  return Math.floor(val);
}

// checks whether a fighter can receive a major status ailment given existing status and type immunities
function canReceiveStatus(defender, statusName) {
  if (defender.status !== null) return false;
  const immuneTypes = STATUS_IMMUNITIES[statusName] || [];
  return !immuneTypes.includes(defender.type1) && !immuneTypes.includes(defender.type2);
}

// computes move damage (includes burn 0.5x physical attack penalty, stab, crits, and type chart)
function computeDamage(attacker, defender, move, allowRandom = true) {
  const typeMult = getTypeMultiplier(move.type, defender.type1, defender.type2);
  if (typeMult === 0) {
    return { damage: 0, typeMult: 0, isCrit: false };
  }

  const isPhys = move.category === "Physical";
  let atkStat = getEffectiveStat(attacker, isPhys ? "atk" : "spa");
  if (isPhys && attacker.status === "burn") {
    atkStat = Math.max(1, Math.floor(atkStat * 0.5));
  }
  const defStat = getEffectiveStat(defender, isPhys ? "def" : "spd");
  const stab = (move.type === attacker.type1 || move.type === attacker.type2) ? 1.5 : 1.0;
  const isCrit = allowRandom ? (Math.random() < 0.0625) : false;
  const crit = isCrit ? 1.5 : 1.0;
  const rand = allowRandom ? (0.85 + Math.random() * 0.15) : 0.925;

  const baseDmg = ((((2 * attacker.level) / 5 + 2) * move.power * (atkStat / defStat)) / 50) + 2;
  const damage = Math.max(1, Math.floor(baseDmg * stab * typeMult * crit * rand));

  return { damage, typeMult, isCrit };
}

// status-aware tactical ai move selector used by both cpu opponent and monte carlo simulations
function chooseAIMove(ai, opponent, turn) {
  const available = ai.moves.filter(m => m.pp > 0);
  if (available.length === 0) return ai.moves[0];

  const hpRatio = ai.currentHp / ai.maxHp;

  // score damaging attacks first so ai knows whether it already has a ko
  const attacks = available.filter(m => m.category !== "Status");
  const scored = attacks.map(m => {
    const accFactor = (m.accuracy || 100) / 100;
    const est = computeDamage(ai, opponent, m, false).damage * accFactor;
    const koBonus = est >= opponent.currentHp ? (m.priority > 0 ? 500 : 250) : 0;
    const noise = 0.88 + Math.random() * 0.24;
    return { move: m, est, score: (est + koBonus) * noise };
  }).sort((a, b) => b.score - a.score);

  const bestEst = scored.length ? scored[0].est : 0;

  // 1. take guaranteed/likely ko immediately
  if (scored.length && bestEst >= opponent.currentHp * 0.98) {
    return scored[0].move;
  }

  // 2. heal when below 45% hp
  const healMove = available.find(m => m.effect && m.effect.kind === "heal");
  if (healMove && hpRatio < 0.45 && Math.random() < 0.78) {
    return healMove;
  }

  // 3. inflict major status condition if opponent has no status and isn't already near ko
  const inflictMove = available.find(m => m.effect && m.effect.kind === "inflict");
  if (inflictMove && opponent.status === null && opponent.currentHp > opponent.maxHp * 0.55) {
    const st = inflictMove.effect.status;
    const groundBlocked = inflictMove.type === "electric" && (opponent.type1 === "ground" || opponent.type2 === "ground");
    if (!groundBlocked && canReceiveStatus(opponent, st) && Math.random() < 0.58) {
      return inflictMove;
    }
  }

  // 4. boost stats early when healthy
  const boostMove = available.find(m => m.effect && m.effect.kind === "boost");
  if (boostMove && turn <= 2 && hpRatio > 0.65 && Math.random() < 0.45) {
    const statKey = Object.keys(boostMove.effect.stats)[0];
    if (ai.stages[statKey] < 2) return boostMove;
  }

  if (scored.length === 0) return available[0];
  return scored[0].move;
}
