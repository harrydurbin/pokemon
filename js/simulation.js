// =========================================================================
// simulation.js: 1,000-trial monte carlo web worker engine & svg sparkline
// =========================================================================

const MONTE_CARLO_TRIALS = 1000;

// builds a background web worker from an inline blob so 1,000-trial simulations never block ui rendering
function createMonteCarloWorker() {
  const workerSource = `
    const TYPE_CHART = ${JSON.stringify(TYPE_CHART)};
    const STATUS_IMMUNITIES = ${JSON.stringify(STATUS_IMMUNITIES)};

    function getTypeMultiplier(moveType, defType1, defType2) {
      const chart = TYPE_CHART[moveType];
      if (!chart) return 1;
      const multFor = (dt) => {
        if (!dt) return 1;
        if (chart["0x"].includes(dt)) return 0;
        if (chart["2x"].includes(dt)) return 2;
        if (chart["0.5x"].includes(dt)) return 0.5;
        return 1;
      };
      return multFor(defType1) * multFor(defType2);
    }

    function stageMultiplier(stage) {
      const clamped = Math.max(-6, Math.min(6, stage));
      return clamped >= 0 ? (2 + clamped) / 2 : 2 / (2 - clamped);
    }

    function getEffectiveStat(fighter, statKey) {
      let val = fighter.stats[statKey] * stageMultiplier(fighter.stages[statKey]);
      if (statKey === "spe" && fighter.status === "paralysis") val *= 0.5;
      return Math.floor(val);
    }

    function canReceiveStatus(defender, statusName) {
      if (defender.status !== null) return false;
      const imm = STATUS_IMMUNITIES[statusName] || [];
      return !imm.includes(defender.type1) && !imm.includes(defender.type2);
    }

    function computeDamage(attacker, defender, move, allowRandom) {
      const typeMult = getTypeMultiplier(move.type, defender.type1, defender.type2);
      if (typeMult === 0) return { damage: 0, typeMult: 0 };
      const isPhys = move.category === "Physical";
      let atkStat = getEffectiveStat(attacker, isPhys ? "atk" : "spa");
      if (isPhys && attacker.status === "burn") atkStat = Math.max(1, Math.floor(atkStat * 0.5));
      const defStat = getEffectiveStat(defender, isPhys ? "def" : "spd");
      const stab = (move.type === attacker.type1 || move.type === attacker.type2) ? 1.5 : 1.0;
      const isCrit = allowRandom ? (Math.random() < 0.0625) : false;
      const crit = isCrit ? 1.5 : 1.0;
      const rand = allowRandom ? (0.85 + Math.random() * 0.15) : 0.925;
      const baseDmg = ((((2 * attacker.level) / 5 + 2) * move.power * (atkStat / defStat)) / 50) + 2;
      return { damage: Math.max(1, Math.floor(baseDmg * stab * typeMult * crit * rand)), typeMult };
    }

    function chooseAIMove(ai, opponent, turn) {
      const available = ai.moves.filter(m => m.pp > 0);
      if (available.length === 0) return ai.moves[0];
      const hpRatio = ai.currentHp / ai.maxHp;

      const attacks = available.filter(m => m.category !== "Status");
      const scored = attacks.map(m => {
        const accFactor = (m.accuracy || 100) / 100;
        const est = computeDamage(ai, opponent, m, false).damage * accFactor;
        const koBonus = est >= opponent.currentHp ? (m.priority > 0 ? 500 : 250) : 0;
        const noise = 0.88 + Math.random() * 0.24;
        return { move: m, est, score: (est + koBonus) * noise };
      }).sort((a, b) => b.score - a.score);

      const bestEst = scored.length ? scored[0].est : 0;
      if (scored.length && bestEst >= opponent.currentHp * 0.98) return scored[0].move;

      const healMove = available.find(m => m.effect && m.effect.kind === "heal");
      if (healMove && hpRatio < 0.45 && Math.random() < 0.78) return healMove;

      const inflictMove = available.find(m => m.effect && m.effect.kind === "inflict");
      if (inflictMove && opponent.status === null && opponent.currentHp > opponent.maxHp * 0.55) {
        const st = inflictMove.effect.status;
        const groundBlocked = inflictMove.type === "electric" && (opponent.type1 === "ground" || opponent.type2 === "ground");
        if (!groundBlocked && canReceiveStatus(opponent, st) && Math.random() < 0.58) return inflictMove;
      }

      const boostMove = available.find(m => m.effect && m.effect.kind === "boost");
      if (boostMove && turn <= 2 && hpRatio > 0.65 && Math.random() < 0.45) {
        const statKey = Object.keys(boostMove.effect.stats)[0];
        if (ai.stages[statKey] < 2) return boostMove;
      }

      return scored.length ? scored[0].move : available[0];
    }

    function cloneFighter(f) {
      return {
        ...f,
        stats: { ...f.stats },
        stages: { ...f.stages },
        moves: f.moves.map(m => ({ ...m }))
      };
    }

    function simulateSingleBattle(f1Template, f2Template) {
      const f1 = cloneFighter(f1Template);
      const f2 = cloneFighter(f2Template);
      let turns = 0;

      while (f1.currentHp > 0 && f2.currentHp > 0 && turns < 60) {
        turns++;
        const m1 = chooseAIMove(f1, f2, turns);
        const m2 = chooseAIMove(f2, f1, turns);

        let firstFirst = true;
        if (m1.priority !== m2.priority) {
          firstFirst = m1.priority > m2.priority;
        } else {
          const s1 = getEffectiveStat(f1, "spe");
          const s2 = getEffectiveStat(f2, "spe");
          if (s1 !== s2) firstFirst = s1 > s2;
          else firstFirst = Math.random() < 0.5;
        }

        const actions = firstFirst
          ? [{ atk: f1, def: f2, move: m1 }, { atk: f2, def: f1, move: m2 }]
          : [{ atk: f2, def: f1, move: m2 }, { atk: f1, def: f2, move: m1 }];

        for (const act of actions) {
          if (f1.currentHp <= 0 || f2.currentHp <= 0) break;
          act.move.pp = Math.max(0, act.move.pp - 1);

          // 25% full paralysis skip check
          if (act.atk.status === "paralysis" && Math.random() < 0.25) continue;

          const acc = act.move.accuracy || 100;
          if (Math.random() * 100 > acc) continue;

          if (act.move.category === "Status" && act.move.effect) {
            if (act.move.effect.kind === "heal") {
              const healAmt = Math.max(1, Math.floor(act.atk.maxHp * act.move.effect.ratio));
              act.atk.currentHp = Math.min(act.atk.maxHp, act.atk.currentHp + healAmt);
            } else if (act.move.effect.kind === "boost") {
              for (const [k, delta] of Object.entries(act.move.effect.stats)) {
                act.atk.stages[k] = Math.max(-6, Math.min(6, act.atk.stages[k] + delta));
              }
            } else if (act.move.effect.kind === "inflict") {
              const st = act.move.effect.status;
              const groundBlocked = act.move.type === "electric" && (act.def.type1 === "ground" || act.def.type2 === "ground");
              if (!groundBlocked && canReceiveStatus(act.def, st)) {
                act.def.status = st;
              }
            }
            continue;
          }

          const { damage, typeMult } = computeDamage(act.atk, act.def, act.move, true);
          if (typeMult > 0) {
            act.def.currentHp = Math.max(0, act.def.currentHp - damage);
            if (act.def.currentHp > 0 && act.move.statusInflict && act.move.statusChance > 0) {
              if (canReceiveStatus(act.def, act.move.statusInflict) && Math.random() * 100 < act.move.statusChance) {
                act.def.status = act.move.statusInflict;
              }
            }
          }
        }

        // end-of-turn burn (1/16) and poison (1/8) chip damage
        for (const fighter of [f1, f2]) {
          if (fighter.currentHp <= 0) continue;
          if (fighter.status === "burn") {
            fighter.currentHp = Math.max(0, fighter.currentHp - Math.max(1, Math.floor(fighter.maxHp / 16)));
          } else if (fighter.status === "poison") {
            fighter.currentHp = Math.max(0, fighter.currentHp - Math.max(1, Math.floor(fighter.maxHp / 8)));
          }
        }
      }

      if (f1.currentHp > 0 && f2.currentHp <= 0) return { winner: 1, turns };
      if (f2.currentHp > 0 && f1.currentHp <= 0) return { winner: 2, turns };
      return { winner: 0, turns };
    }

    self.onmessage = function(e) {
      const { reqId, f1, f2, nTrials } = e.data;
      let p1Wins = 0;
      let p2Wins = 0;
      let draws = 0;
      let totalTurns = 0;

      for (let i = 0; i < nTrials; i++) {
        const res = simulateSingleBattle(f1, f2);
        totalTurns += res.turns;
        if (res.winner === 1) p1Wins++;
        else if (res.winner === 2) p2Wins++;
        else draws++;
      }

      const p1Rate = (p1Wins + 0.5 * draws) / nTrials;
      const p2Rate = 1 - p1Rate;
      const ci95 = 1.96 * Math.sqrt((p1Rate * (1 - p1Rate)) / nTrials) * 100;

      self.postMessage({
        reqId,
        nTrials,
        p1WinPct: p1Rate * 100,
        p2WinPct: p2Rate * 100,
        ci95,
        avgTurns: totalTurns / nTrials
      });
    };
  `;

  try {
    const blob = new Blob([workerSource], { type: "application/javascript" });
    const url = URL.createObjectURL(blob);
    return new Worker(url);
  } catch (err) {
    return null;
  }
}

const mcWorker = createMonteCarloWorker();
let mcReqCounter = 0;
const mcPendingCallbacks = {};

if (mcWorker) {
  mcWorker.onmessage = function (e) {
    const data = e.data;
    const cb = mcPendingCallbacks[data.reqId];
    if (cb) {
      delete mcPendingCallbacks[data.reqId];
      cb(data);
    }
  };
}

// dispatches a 1,000-trial monte carlo simulation to the web worker (with synchronous fallback)
function runMonteCarloAsync(f1, f2, nTrials = MONTE_CARLO_TRIALS, onComplete) {
  const reqId = ++mcReqCounter;
  if (mcWorker) {
    mcPendingCallbacks[reqId] = (result) => {
      if (reqId === mcReqCounter) onComplete(result);
    };
    mcWorker.postMessage({ reqId, f1, f2, nTrials });
  } else {
    const result = simulateMatchupSync(f1, f2, nTrials);
    onComplete(result);
  }
}

// synchronous fallback simulation if web workers are unavailable
function simulateMatchupSync(f1, f2, nTrials = MONTE_CARLO_TRIALS) {
  let p1Wins = 0;
  let draws = 0;
  let totalTurns = 0;
  for (let i = 0; i < nTrials; i++) {
    const a = { ...f1, stats: { ...f1.stats }, stages: { ...f1.stages }, moves: f1.moves.map(m => ({ ...m })) };
    const b = { ...f2, stats: { ...f2.stats }, stages: { ...f2.stages }, moves: f2.moves.map(m => ({ ...m })) };
    let turns = 0;
    while (a.currentHp > 0 && b.currentHp > 0 && turns < 60) {
      turns++;
      const m1 = chooseAIMove(a, b, turns);
      const m2 = chooseAIMove(b, a, turns);
      const order = (m1.priority !== m2.priority ? m1.priority > m2.priority : getEffectiveStat(a, "spe") >= getEffectiveStat(b, "spe"))
        ? [{ atk: a, def: b, move: m1 }, { atk: b, def: a, move: m2 }]
        : [{ atk: b, def: a, move: m2 }, { atk: a, def: b, move: m1 }];
      for (const act of order) {
        if (a.currentHp <= 0 || b.currentHp <= 0) break;
        if (act.atk.status === "paralysis" && Math.random() < 0.25) continue;
        if (Math.random() * 100 > (act.move.accuracy || 100)) continue;
        if (act.move.category === "Status" && act.move.effect) {
          if (act.move.effect.kind === "heal") {
            act.atk.currentHp = Math.min(act.atk.maxHp, act.atk.currentHp + Math.floor(act.atk.maxHp * 0.5));
          } else if (act.move.effect.kind === "boost") {
            for (const [k, d] of Object.entries(act.move.effect.stats)) {
              act.atk.stages[k] = Math.max(-6, Math.min(6, act.atk.stages[k] + d));
            }
          } else if (act.move.effect.kind === "inflict" && canReceiveStatus(act.def, act.move.effect.status)) {
            act.def.status = act.move.effect.status;
          }
          continue;
        }
        const { damage, typeMult } = computeDamage(act.atk, act.def, act.move, true);
        if (typeMult > 0) {
          act.def.currentHp = Math.max(0, act.def.currentHp - damage);
          if (act.def.currentHp > 0 && act.move.statusInflict && act.move.statusChance > 0) {
            if (canReceiveStatus(act.def, act.move.statusInflict) && Math.random() * 100 < act.move.statusChance) {
              act.def.status = act.move.statusInflict;
            }
          }
        }
      }
      for (const fg of [a, b]) {
        if (fg.currentHp <= 0) continue;
        if (fg.status === "burn") fg.currentHp = Math.max(0, fg.currentHp - Math.max(1, Math.floor(fg.maxHp / 16)));
        if (fg.status === "poison") fg.currentHp = Math.max(0, fg.currentHp - Math.max(1, Math.floor(fg.maxHp / 8)));
      }
    }
    totalTurns += turns;
    if (a.currentHp > 0 && b.currentHp <= 0) p1Wins++;
    else if (a.currentHp > 0 && b.currentHp > 0) draws++;
  }
  const p1Rate = (p1Wins + 0.5 * draws) / nTrials;
  return {
    nTrials,
    p1WinPct: p1Rate * 100,
    p2WinPct: (1 - p1Rate) * 100,
    ci95: 1.96 * Math.sqrt((p1Rate * (1 - p1Rate)) / nTrials) * 100,
    avgTurns: totalTurns / nTrials
  };
}

// updates the pre-battle win probability bar on the fighter selection screen (1,000 trials)
function updatePreBattleOdds(nTrials = MONTE_CARLO_TRIALS) {
  const f1 = createFighter(selectedPlayer, battleLevel, previewMovesPlayer);
  const f2 = createFighter(selectedEnemy, battleLevel, previewMovesEnemy);

  document.getElementById("pre-odds-meta").textContent = `(Simulating ${nTrials.toLocaleString()} battles...)`;

  runMonteCarloAsync(f1, f2, nTrials, (odds) => {
    document.getElementById("pre-odds-meta").textContent =
      `(${nTrials.toLocaleString()} simulated battles, +/-${odds.ci95.toFixed(1)}% 95% CI)`;
    document.getElementById("pre-p1-label").textContent =
      `${selectedPlayer.name}: ${odds.p1WinPct.toFixed(1)}%`;
    document.getElementById("pre-p2-label").textContent =
      `${selectedEnemy.name}: ${odds.p2WinPct.toFixed(1)}%`;
    document.getElementById("pre-turns-label").textContent =
      `Avg ${odds.avgTurns.toFixed(1)} turns`;

    document.getElementById("pre-p1-bar").style.width = `${odds.p1WinPct.toFixed(1)}%`;
    document.getElementById("pre-p2-bar").style.width = `${odds.p2WinPct.toFixed(1)}%`;
  });
}

// updates the live in-battle 1,000-trial probability bar and appends the new point to the svg sparkline
function updateLiveBattleOdds(overrideP1Pct = null) {
  const applyOdds = (p1Pct) => {
    if (!battle) return;
    const p2Pct = 100 - p1Pct;
    battle.oddsHistory.push(p1Pct);

    document.getElementById("live-p1-prob").textContent =
      `${battle.player.name} Win Odds: ${p1Pct.toFixed(1)}%`;
    document.getElementById("live-p2-prob").textContent =
      `${battle.enemy.name} Win Odds: ${p2Pct.toFixed(1)}%`;
    document.getElementById("live-p1-bar").style.width = `${p1Pct.toFixed(1)}%`;
    document.getElementById("live-p2-bar").style.width = `${p2Pct.toFixed(1)}%`;

    renderOddsSparkline(battle.oddsHistory);
  };

  if (overrideP1Pct !== null) {
    applyOdds(overrideP1Pct);
  } else {
    runMonteCarloAsync(battle.player, battle.enemy, MONTE_CARLO_TRIALS, (odds) => {
      applyOdds(odds.p1WinPct);
    });
  }
}

// draws an inline svg polyline showing how player 1's win probability shifted each turn
function renderOddsSparkline(history) {
  const svg = document.getElementById("odds-sparkline");
  const w = 180;
  const h = 38;
  const pad = 4;

  const midY = h / 2;
  let inner = `<line x1="0" y1="${midY}" x2="${w}" y2="${midY}" stroke="#334155" stroke-width="1" stroke-dasharray="3,3" />`;

  if (history.length === 1) {
    const y = h - pad - (history[0] / 100) * (h - pad * 2);
    inner += `<circle cx="${w / 2}" cy="${y.toFixed(1)}" r="3.5" fill="#38bdf8" />`;
  } else {
    const pts = history.map((val, idx) => {
      const x = pad + (idx / (history.length - 1)) * (w - pad * 2);
      const y = h - pad - (val / 100) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const lastPt = pts[pts.length - 1].split(",");
    inner += `<polyline fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${pts.join(" ")}" />`;
    inner += `<circle cx="${lastPt[0]}" cy="${lastPt[1]}" r="3.2" fill="#f8fafc" stroke="#38bdf8" stroke-width="2" />`;
  }

  svg.innerHTML = inner;
}
