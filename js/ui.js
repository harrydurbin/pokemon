// =========================================================================
// ui.js: roster grid, fighter previews, move dropdowns, battle hud & turn loop
// =========================================================================

// returns an html pill badge colored according to the elemental type
function typeBadgeHTML(type, small = false) {
  if (!type) return "";
  const bg = TYPE_COLORS[type] || "#64748b";
  const sizeCls = small ? "text-[10px] px-2 py-0.5" : "text-[11px] px-2.5 py-0.5";
  return `<span class="inline-block font-bold uppercase tracking-wider rounded-full text-slate-950 shadow-sm ${sizeCls}" style="background-color:${bg}">${type}</span>`;
}

// switches between level 50 and level 100 and recalculates preview odds
function setBattleLevel(lv) {
  battleLevel = lv;
  SFX.click();
  const b50 = document.getElementById("btn-lv50");
  const b100 = document.getElementById("btn-lv100");
  if (lv === 50) {
    b50.className = "px-2.5 py-1 text-xs font-bold rounded-lg transition bg-sky-500 text-slate-950 shadow cursor-pointer";
    b100.className = "px-2.5 py-1 text-xs font-bold rounded-lg transition text-slate-400 hover:text-white cursor-pointer";
  } else {
    b100.className = "px-2.5 py-1 text-xs font-bold rounded-lg transition bg-sky-500 text-slate-950 shadow cursor-pointer";
    b50.className = "px-2.5 py-1 text-xs font-bold rounded-lg transition text-slate-400 hover:text-white cursor-pointer";
  }
  if (!document.getElementById("battle-screen").classList.contains("hidden")) {
    rematch();
  } else {
    updatePreBattleOdds(MONTE_CARLO_TRIALS);
  }
}

// highlights either the player 1 card or cpu card as the active roster target
function setSelectingTarget(target) {
  selectingTarget = target;
  SFX.click();
  const sp = document.getElementById("slot-player");
  const se = document.getElementById("slot-enemy");
  const tp = document.getElementById("tag-selecting-player");
  const te = document.getElementById("tag-selecting-enemy");

  if (target === "player") {
    sp.classList.add("border-sky-400", "active-slot-ring");
    sp.classList.remove("border-slate-800");
    se.classList.remove("border-rose-400", "active-slot-ring");
    se.classList.add("border-slate-800");
    tp.classList.remove("hidden");
    te.classList.add("hidden");
  } else {
    se.classList.add("border-rose-400", "active-slot-ring");
    se.classList.remove("border-slate-800");
    sp.classList.remove("border-sky-400", "active-slot-ring");
    sp.classList.add("border-slate-800");
    te.classList.remove("hidden");
    tp.classList.add("hidden");
  }
}

// renders horizontal stat bars for hp, atk, def, spa, spd, and spe
function renderStatBarsHTML(poke) {
  const stats = [
    { label: "HP",  val: poke.hp,  color: "bg-emerald-400" },
    { label: "ATK", val: poke.atk, color: "bg-rose-400" },
    { label: "DEF", val: poke.def, color: "bg-amber-400" },
    { label: "SPA", val: poke.spa, color: "bg-sky-400" },
    { label: "SPD", val: poke.spd, color: "bg-indigo-400" },
    { label: "SPE", val: poke.spe, color: "bg-pink-400" }
  ];
  return stats.map(s => {
    const pct = Math.min(100, Math.round((s.val / 180) * 100));
    return `
      <div class="flex items-center gap-2 text-[11px]">
        <span class="w-7 font-bold text-slate-400">${s.label}</span>
        <span class="w-7 text-right font-mono font-bold text-slate-200">${s.val}</span>
        <div class="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div class="h-full ${s.color} rounded-full" style="width:${pct}%"></div>
        </div>
      </div>
    `;
  }).join("");
}

// handles user selection from any of the 4 move dropdowns on a fighter preview card
function handleMoveDropdownChange(side, slotIndex, moveIdStr) {
  const moveId = parseInt(moveIdStr, 10);
  const srcMove = moveIndexes.byId[moveId];
  if (!srcMove) return;

  SFX.click();
  const copy = { ...srcMove, pp: srcMove.maxPp };
  if (side === "player") {
    previewMovesPlayer[slotIndex] = copy;
  } else {
    previewMovesEnemy[slotIndex] = copy;
  }
  renderPreviews();
  updatePreBattleOdds(MONTE_CARLO_TRIALS);
}

// renders a 2x2 grid of interactive move <select> dropdowns for customizing a fighter's 4 moves
function renderMovesetPreviewHTML(side, poke, moves) {
  const availablePool = getAvailableMovesForPokemon(poke);

  return `
    <div class="mt-3 pt-2.5 border-t border-slate-800/90" onclick="event.stopPropagation()">
      <div class="flex items-center justify-between mb-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Moveset</span>
        <span class="text-[10px] font-mono text-slate-500">customize moves</span>
      </div>
      <div class="grid grid-cols-2 gap-1.5">
        ${moves.map((currentMove, slotIdx) => {
          const borderCol = TYPE_COLORS[currentMove.type] || "#64748b";
          const optionsList = availablePool.some(m => m.id === currentMove.id)
            ? availablePool
            : [currentMove, ...availablePool];

          const optionsHTML = optionsList.map(opt => {
            const catShort = opt.category === "Physical" ? "PHY" : (opt.category === "Special" ? "SPC" : "STA");
            const pwrLabel = opt.power > 0 ? `${opt.power}P` : "STA";
            const prioLabel = opt.priority > 0 ? ` +${opt.priority}` : "";
            const selectedAttr = opt.id === currentMove.id ? "selected" : "";
            return `<option value="${opt.id}" ${selectedAttr}>${opt.name} (${opt.type.toUpperCase()} ${catShort} ${pwrLabel}${prioLabel})</option>`;
          }).join("");

          return `
            <div class="rounded-lg bg-slate-900/95 border border-slate-800 overflow-hidden" style="border-left: 3px solid ${borderCol}">
              <select
                aria-label="Move slot ${slotIdx + 1}"
                onchange="handleMoveDropdownChange('${side}', ${slotIdx}, this.value)"
                class="w-full bg-transparent text-[10px] font-bold text-slate-200 px-1.5 py-1.5 focus:outline-none focus:bg-slate-800 cursor-pointer truncate"
              >
                ${optionsHTML}
              </select>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

// updates a fighter preview slot (player or enemy) with sprite, types, stats, and interactive moveset
function renderPreviewCard(side, containerId, poke, moves) {
  const el = document.getElementById(containerId);
  el.innerHTML = `
    <div class="flex items-center gap-3 mb-2.5">
      <div class="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl bg-slate-900/90 border border-slate-800 flex items-center justify-center shrink-0">
        <img src="${poke.spriteUrl}" alt="${poke.name}" onerror="this.src='${FALLBACK_SPRITE}'" class="poke-sprite w-16 h-16 object-contain" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <h3 class="font-arcade text-lg font-bold text-white truncate">${poke.name}</h3>
          ${poke.isLegendary ? '<span title="Legendary or Mythical" class="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 border border-amber-400/40">LEG</span>' : ''}
        </div>
        <div class="flex flex-wrap gap-1 mt-1">
          ${typeBadgeHTML(poke.type1, true)}
          ${typeBadgeHTML(poke.type2, true)}
        </div>
        <div class="text-[11px] font-semibold text-slate-400 mt-1">
          BST: <span class="text-white font-mono font-bold">${poke.bst}</span>
        </div>
      </div>
    </div>
    <div class="space-y-1">
      ${renderStatBarsHTML(poke)}
    </div>
    ${renderMovesetPreviewHTML(side, poke, moves)}
  `;
}

// refreshes both player and enemy preview cards
function renderPreviews() {
  renderPreviewCard("player", "preview-player", selectedPlayer, previewMovesPlayer);
  renderPreviewCard("enemy", "preview-enemy", selectedEnemy, previewMovesEnemy);
}

// generates fresh movesets for both previewed fighters and recalculates pre-battle odds
function rerollBothMovesets() {
  SFX.boost();
  previewMovesPlayer = generateMoveset(selectedPlayer);
  previewMovesEnemy = generateMoveset(selectedEnemy);
  renderPreviews();
  updatePreBattleOdds(MONTE_CARLO_TRIALS);
}

// populates the type and generation filter dropdown menus from the roster
function populateFilterDropdowns() {
  const typeSelect = document.getElementById("filter-type");
  typeSelect.innerHTML = `<option value="">All Types</option>` +
    Object.keys(TYPE_CHART).map(t => `<option value="${t}">${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join("");

  const gens = [...new Set(roster.map(p => p.generation))].sort();
  const genSelect = document.getElementById("filter-gen");
  genSelect.innerHTML = `<option value="">All Generations</option>` +
    gens.map(g => `<option value="${g}">${g.toUpperCase()}</option>`).join("");
}

// returns the subset of pokemon matching the current search text, type, generation, and legendary toggle
function getFilteredRoster() {
  const q = document.getElementById("filter-search").value.trim().toLowerCase();
  const t = document.getElementById("filter-type").value;
  const g = document.getElementById("filter-gen").value;
  const incLeg = document.getElementById("filter-legendary").checked;

  return roster.filter(p => {
    if (q && !p.name.toLowerCase().includes(q)) return false;
    if (t && p.type1 !== t && p.type2 !== t) return false;
    if (g && p.generation !== g) return false;
    if (!incLeg && p.isLegendary) return false;
    return true;
  });
}

// renders the clickable pokemon cards below the preview panel (capped at 180 cards for fast dom speed)
function renderRosterGrid() {
  const filtered = getFilteredRoster();
  document.getElementById("filter-count").textContent = `Showing ${filtered.length.toLocaleString()} Pokemon`;

  const grid = document.getElementById("roster-grid");
  const displayList = filtered.slice(0, 180);

  grid.innerHTML = displayList.map(p => {
    const isP = selectedPlayer && selectedPlayer.id === p.id && selectedPlayer.name === p.name;
    const isE = selectedEnemy && selectedEnemy.id === p.id && selectedEnemy.name === p.name;
    let ringCls = "border-slate-800 hover:border-slate-600";
    if (isP && isE) ringCls = "border-purple-400 bg-purple-950/20";
    else if (isP) ringCls = "border-sky-400 bg-sky-950/20";
    else if (isE) ringCls = "border-rose-400 bg-rose-950/20";

    return `
      <button onclick="selectPokemon(${p.id}, '${p.name.replace(/'/g, "\\'")}')" class="group text-left rounded-2xl bg-slate-900/80 hover:bg-slate-800/90 border ${ringCls} p-3 transition flex flex-col items-center relative cursor-pointer">
        ${isP ? '<span class="absolute top-2 left-2 text-[9px] font-black px-1.5 py-0.5 rounded bg-sky-500 text-slate-950">P1</span>' : ''}
        ${isE ? '<span class="absolute top-2 right-2 text-[9px] font-black px-1.5 py-0.5 rounded bg-rose-500 text-white">CPU</span>' : ''}
        <img src="${p.spriteUrl}" alt="${p.name}" loading="lazy" onerror="this.src='${FALLBACK_SPRITE}'" class="poke-sprite w-16 h-16 object-contain group-hover:scale-110 transition-transform duration-200" />
        <div class="font-bold text-xs sm:text-sm text-white text-center truncate w-full mt-1">
          ${p.name}
        </div>
        <div class="flex flex-wrap justify-center gap-1 mt-1.5">
          ${typeBadgeHTML(p.type1, true)}
          ${typeBadgeHTML(p.type2, true)}
        </div>
        <div class="text-[10px] font-mono text-slate-400 mt-1.5">BST ${p.bst}</div>
      </button>
    `;
  }).join("");

  if (filtered.length > 180) {
    grid.innerHTML += `
      <div class="col-span-full text-center py-3 text-xs text-slate-400">
        Showing first 180 of ${filtered.length.toLocaleString()} matches. Use search or filters to narrow down.
      </div>
    `;
  }
}

// assigns a clicked roster card to either player 1 or cpu, generates its moveset, and updates odds
function selectPokemon(id, name) {
  const found = roster.find(p => p.id === id && p.name === name);
  if (!found) return;
  SFX.click();
  if (selectingTarget === "player") {
    selectedPlayer = found;
    previewMovesPlayer = generateMoveset(found);
  } else {
    selectedEnemy = found;
    previewMovesEnemy = generateMoveset(found);
  }
  renderPreviews();
  renderRosterGrid();
  updatePreBattleOdds(MONTE_CARLO_TRIALS);
}

// picks two random pokemon from the currently filtered roster and updates previews & odds
function randomizeMatchup() {
  const pool = getFilteredRoster();
  const source = pool.length >= 2 ? pool : roster;
  const idx1 = Math.floor(Math.random() * source.length);
  let idx2 = Math.floor(Math.random() * source.length);
  if (source.length > 1 && idx2 === idx1) {
    idx2 = (idx1 + 1) % source.length;
  }
  selectedPlayer = source[idx1];
  selectedEnemy = source[idx2];
  previewMovesPlayer = generateMoveset(selectedPlayer);
  previewMovesEnemy = generateMoveset(selectedEnemy);
  SFX.boost();
  renderPreviews();
  renderRosterGrid();
  updatePreBattleOdds(MONTE_CARLO_TRIALS);
}

// =========================================================================
// battle screen lifecycle, animations & turn resolution
// =========================================================================

// initializes battle state, resets sprites/huds/odds history, and switches to the arena view
function startBattle() {
  SFX.click();
  document.getElementById("selection-screen").classList.add("hidden");
  document.getElementById("battle-screen").classList.remove("hidden");
  document.getElementById("battle-overlay").classList.add("hidden");

  const pFighter = createFighter(selectedPlayer, battleLevel, previewMovesPlayer);
  const eFighter = createFighter(selectedEnemy, battleLevel, previewMovesEnemy);

  battle = {
    player: pFighter,
    enemy: eFighter,
    turn: 1,
    busy: false,
    over: false,
    oddsHistory: [],
    stats: {
      playerTotalDmg: 0,
      playerMaxHit: 0
    }
  };

  const pSprite = document.getElementById("battle-player-sprite");
  const eSprite = document.getElementById("battle-enemy-sprite");
  pSprite.src = battle.player.spriteUrl;
  pSprite.onerror = () => { pSprite.src = FALLBACK_SPRITE; };
  pSprite.className = "poke-sprite w-32 h-32 sm:w-44 sm:h-44 object-contain anim-idle-player relative z-10";

  eSprite.src = battle.enemy.spriteUrl;
  eSprite.onerror = () => { eSprite.src = FALLBACK_SPRITE; };
  eSprite.className = "poke-sprite w-28 h-28 sm:w-40 sm:h-40 object-contain anim-idle-enemy relative z-10";

  document.getElementById("battle-log").innerHTML = "";
  addLog(`Battle started: ${battle.player.name} vs ${battle.enemy.name} (Lv.${battleLevel})`, "text-sky-300 font-bold");

  updateBattleHUD();
  renderMoveButtons();
  updateLiveBattleOdds();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function rematch() {
  startBattle();
}

function randomNewBattle() {
  randomizeMatchup();
  startBattle();
}

function exitToSelection() {
  SFX.click();
  document.getElementById("battle-screen").classList.add("hidden");
  document.getElementById("selection-screen").classList.remove("hidden");
  renderPreviews();
  renderRosterGrid();
  updatePreBattleOdds(MONTE_CARLO_TRIALS);
}

function addLog(text, cls = "text-slate-300") {
  const log = document.getElementById("battle-log");
  const entry = document.createElement("div");
  entry.className = `px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800/70 ${cls}`;
  entry.textContent = text;
  log.appendChild(entry);
  log.scrollTop = log.scrollHeight;
}

function statusBadgeHTML(status) {
  if (!status || !STATUS_BADGES[status]) return "";
  const info = STATUS_BADGES[status];
  return `<span class="inline-block text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full shadow-sm ${info.cls}">${info.label}</span>`;
}

function renderStageBadges(stages) {
  const labels = { atk: "ATK", def: "DEF", spa: "SPA", spd: "SPD", spe: "SPE" };
  return Object.entries(stages)
    .filter(([, v]) => v !== 0)
    .map(([k, v]) => {
      const pos = v > 0;
      const cls = pos
        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
        : "bg-rose-500/20 text-rose-300 border-rose-500/40";
      return `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded border ${cls}">${labels[k]} ${pos ? "+" : ""}${v}</span>`;
    }).join("");
}

function updateHpBar(barId, textId, fighter) {
  const pct = Math.max(0, Math.min(100, (fighter.currentHp / fighter.maxHp) * 100));
  const bar = document.getElementById(barId);
  bar.style.width = `${pct}%`;
  bar.classList.remove("bg-emerald-500", "bg-amber-400", "bg-rose-500");
  if (pct > 50) bar.classList.add("bg-emerald-500");
  else if (pct > 20) bar.classList.add("bg-amber-400");
  else bar.classList.add("bg-rose-500");
  document.getElementById(textId).textContent = `${fighter.currentHp} / ${fighter.maxHp}`;
}

function updateBattleHUD() {
  const { player, enemy } = battle;

  document.getElementById("turn-indicator").textContent = `Turn ${battle.turn}`;

  document.getElementById("hud-player-name").textContent = player.name;
  document.getElementById("hud-player-lv").textContent = `Lv.${player.level}`;
  document.getElementById("hud-player-types").innerHTML =
    typeBadgeHTML(player.type1, true) + typeBadgeHTML(player.type2, true) + statusBadgeHTML(player.status);
  document.getElementById("hud-player-stages").innerHTML = renderStageBadges(player.stages);
  updateHpBar("hud-player-hp-bar", "hud-player-hp-text", player);

  document.getElementById("hud-enemy-name").textContent = enemy.name;
  document.getElementById("hud-enemy-lv").textContent = `Lv.${enemy.level}`;
  document.getElementById("hud-enemy-types").innerHTML =
    typeBadgeHTML(enemy.type1, true) + typeBadgeHTML(enemy.type2, true) + statusBadgeHTML(enemy.status);
  document.getElementById("hud-enemy-stages").innerHTML = renderStageBadges(enemy.stages);
  updateHpBar("hud-enemy-hp-bar", "hud-enemy-hp-text", enemy);
}

function getEffectivenessTag(move, defender) {
  if (move.category === "Status") {
    if (move.effect && move.effect.kind === "inflict") {
      const stLabel = move.effect.status.toUpperCase();
      return `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">${stLabel}</span>`;
    }
    return `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">SUPPORT</span>`;
  }
  const mult = getTypeMultiplier(move.type, defender.type1, defender.type2);
  if (mult === 0) return `<span class="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">0x IMMUNE</span>`;
  if (mult >= 4) return `<span class="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-400 text-slate-950">4x SUPER</span>`;
  if (mult >= 2) return `<span class="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950">2x SUPER</span>`;
  if (mult <= 0.25) return `<span class="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-300">0.25x RESIST</span>`;
  if (mult < 1) return `<span class="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-300">0.5x RESIST</span>`;
  return `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400">1x</span>`;
}

function categoryTag(cat) {
  if (cat === "Physical") return `<span title="Physical" class="text-rose-400 font-bold">PHY</span>`;
  if (cat === "Special") return `<span title="Special" class="text-sky-400 font-bold">SPC</span>`;
  return `<span title="Status" class="text-emerald-400 font-bold">STA</span>`;
}

function renderMoveButtons() {
  const grid = document.getElementById("moves-grid");
  const { player, enemy, busy, over } = battle;
  const disabled = busy || over;

  document.getElementById("action-status").textContent = over
    ? "Battle finished"
    : (busy ? "Executing turn..." : "Your turn");

  grid.innerHTML = player.moves.map((m, idx) => {
    const typeColor = TYPE_COLORS[m.type] || "#64748b";
    const noPp = m.pp <= 0;
    const acc = m.accuracy || 100;
    return `
      <button
        onclick="handlePlayerMove(${idx})"
        ${disabled || noPp ? "disabled" : ""}
        class="text-left rounded-xl p-3 bg-slate-950/85 hover:bg-slate-800/90 border border-slate-700/80 hover:border-slate-500 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.98] cursor-pointer relative overflow-hidden"
        style="border-left: 4px solid ${typeColor}"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-sm text-white truncate">${m.name}</span>
          ${getEffectivenessTag(m, enemy)}
        </div>
        <div class="flex items-center justify-between gap-2 mt-2 text-[11px] text-slate-300">
          <div class="flex items-center gap-1.5">
            ${typeBadgeHTML(m.type, true)}
            ${categoryTag(m.category)}
          </div>
          <div class="font-mono font-bold text-slate-400">
            ${m.power > 0 ? `PWR ${m.power} | ` : ""}${acc}% ACC | ${m.pp}/${m.maxPp} PP
          </div>
        </div>
      </button>
    `;
  }).join("");
}

function spawnFloater(side, text, colorClass = "text-white") {
  const anchor = document.getElementById(side === "player" ? "player-float-anchor" : "enemy-float-anchor");
  const el = document.createElement("div");
  el.className = `damage-floater font-arcade font-black text-lg sm:text-2xl ${colorClass}`;
  el.textContent = text;
  anchor.appendChild(el);
  setTimeout(() => el.remove(), 1150);
}

function wait(ms) {
  return new Promise(res => setTimeout(res, ms));
}

// executes one fighter's move, handling paralysis skip, status inflictions, heals, boosts, and attacks
async function executeMove(attackerSide, move) {
  const isPlayer = attackerSide === "player";
  const attacker = isPlayer ? battle.player : battle.enemy;
  const defender = isPlayer ? battle.enemy : battle.player;
  const atkSprite = document.getElementById(isPlayer ? "battle-player-sprite" : "battle-enemy-sprite");
  const defSprite = document.getElementById(isPlayer ? "battle-enemy-sprite" : "battle-player-sprite");
  const defSide = isPlayer ? "enemy" : "player";
  const actorTag = isPlayer ? "[YOU]" : "[CPU]";

  // 25% full paralysis skip check before using move
  if (attacker.status === "paralysis" && Math.random() < 0.25) {
    SFX.status();
    spawnFloater(attackerSide, "PARALYZED", "text-amber-300");
    addLog(`[PAR] ${attacker.name} is paralyzed and cannot move.`, "text-amber-300");
    await wait(520);
    return;
  }

  move.pp = Math.max(0, move.pp - 1);
  addLog(`${actorTag} ${attacker.name} used ${move.name}.`, isPlayer ? "text-sky-200" : "text-rose-200");

  // accuracy check applies to both status and attacking moves
  const acc = move.accuracy || 100;
  if (Math.random() * 100 > acc) {
    SFX.hitResist();
    spawnFloater(defSide, "MISS", "text-slate-300");
    addLog(`[MISS] ${attacker.name}'s move missed.`, "text-slate-400");
    await wait(450);
    return;
  }

  // handle non-damaging support/status moves
  if (move.category === "Status" && move.effect) {
    if (move.effect.kind === "heal") {
      const healAmt = Math.max(1, Math.floor(attacker.maxHp * move.effect.ratio));
      attacker.currentHp = Math.min(attacker.maxHp, attacker.currentHp + healAmt);
      SFX.heal();
      spawnFloater(attackerSide, `+${healAmt} HP`, "text-emerald-400");
      addLog(`[HEAL] ${attacker.name} restored ${healAmt} HP.`, "text-emerald-300");
    } else if (move.effect.kind === "boost") {
      SFX.boost();
      const parts = [];
      for (const [k, delta] of Object.entries(move.effect.stats)) {
        attacker.stages[k] = Math.max(-6, Math.min(6, attacker.stages[k] + delta));
        parts.push(`${k.toUpperCase()} +${delta}`);
      }
      spawnFloater(attackerSide, parts.join(" "), "text-amber-300");
      addLog(`[BOOST] ${attacker.name}'s ${parts.join(" & ")} rose.`, "text-amber-300");
    } else if (move.effect.kind === "inflict") {
      const st = move.effect.status;
      const groundBlocked = move.type === "electric" && (defender.type1 === "ground" || defender.type2 === "ground");
      if (!groundBlocked && canReceiveStatus(defender, st)) {
        defender.status = st;
        SFX.status();
        const badgeText = STATUS_BADGES[st].label;
        spawnFloater(defSide, badgeText, "text-purple-300");
        addLog(`[STATUS] ${defender.name} was afflicted with ${st}.`, "text-purple-300 font-bold");
      } else {
        SFX.hitResist();
        addLog(`[FAILED] ${move.name} had no effect on ${defender.name}.`, "text-slate-400");
      }
    }
    updateBattleHUD();
    await wait(600);
    return;
  }

  // trigger forward attack lunge animation
  atkSprite.classList.remove(isPlayer ? "anim-idle-player" : "anim-idle-enemy");
  atkSprite.classList.add(isPlayer ? "anim-lunge-player" : "anim-lunge-enemy");
  await wait(240);

  const { damage, typeMult, isCrit } = computeDamage(attacker, defender, move, true);

  if (typeMult === 0) {
    SFX.hitResist();
    spawnFloater(defSide, "IMMUNE", "text-slate-300");
    addLog(`[IMMUNE] It does not affect ${defender.name}.`, "text-slate-400");
  } else {
    defender.currentHp = Math.max(0, defender.currentHp - damage);
    if (isPlayer) {
      battle.stats.playerTotalDmg += damage;
      if (damage > battle.stats.playerMaxHit) battle.stats.playerMaxHit = damage;
    }

    if (typeMult >= 2) SFX.hitSuper();
    else if (typeMult < 1) SFX.hitResist();
    else SFX.hitNormal();

    defSprite.classList.remove(isPlayer ? "anim-idle-enemy" : "anim-idle-player");
    defSprite.classList.add(isPlayer ? "anim-hit-enemy" : "anim-hit-player");

    const floatColor = typeMult >= 2 ? "text-amber-300" : (typeMult < 1 ? "text-slate-300" : "text-white");
    const critSuffix = isCrit ? " CRIT" : "";
    spawnFloater(defSide, `-${damage}${critSuffix}`, floatColor);

    if (isCrit) addLog(`[CRIT] Critical hit on ${defender.name}.`, "text-amber-300 font-bold");
    if (typeMult >= 2) addLog(`[SUPER EFFECTIVE] ${typeMult}x damage.`, "text-emerald-300 font-bold");
    else if (typeMult < 1) addLog(`[RESISTED] ${typeMult}x damage.`, "text-slate-400");

    // secondary status infliction roll on damaging hit
    if (defender.currentHp > 0 && move.statusInflict && move.statusChance > 0) {
      if (canReceiveStatus(defender, move.statusInflict) && Math.random() * 100 < move.statusChance) {
        defender.status = move.statusInflict;
        SFX.status();
        addLog(`[STATUS] ${defender.name} was afflicted with ${move.statusInflict}.`, "text-purple-300 font-bold");
      }
    }
  }

  updateBattleHUD();
  await wait(420);

  atkSprite.classList.remove(isPlayer ? "anim-lunge-player" : "anim-lunge-enemy");
  atkSprite.classList.add(isPlayer ? "anim-idle-player" : "anim-idle-enemy");

  defSprite.classList.remove(isPlayer ? "anim-hit-enemy" : "anim-hit-player");
  if (defender.currentHp > 0) {
    defSprite.classList.add(isPlayer ? "anim-idle-enemy" : "anim-idle-player");
  } else {
    SFX.faint();
    defSprite.classList.add(isPlayer ? "anim-faint-enemy" : "anim-faint-player");
    addLog(`[KO] ${defender.name} fainted.`, "text-rose-400 font-bold");
    await wait(650);
  }
}

// applies end-of-turn burn (1/16 max hp) and poison (1/8 max hp) damage
async function applyEndOfTurnStatusDamage() {
  const order = getEffectiveStat(battle.player, "spe") >= getEffectiveStat(battle.enemy, "spe")
    ? [{ side: "player", fighter: battle.player }, { side: "enemy", fighter: battle.enemy }]
    : [{ side: "enemy", fighter: battle.enemy }, { side: "player", fighter: battle.player }];

  for (const entry of order) {
    const f = entry.fighter;
    if (f.currentHp <= 0 || !f.status) continue;
    if (f.status === "burn") {
      const chip = Math.max(1, Math.floor(f.maxHp / 16));
      f.currentHp = Math.max(0, f.currentHp - chip);
      SFX.status();
      spawnFloater(entry.side, `-${chip} BRN`, "text-orange-400");
      addLog(`[BRN] ${f.name} took ${chip} burn damage.`, "text-orange-300");
      updateBattleHUD();
      await wait(420);
    } else if (f.status === "poison") {
      const chip = Math.max(1, Math.floor(f.maxHp / 8));
      f.currentHp = Math.max(0, f.currentHp - chip);
      SFX.status();
      spawnFloater(entry.side, `-${chip} PSN`, "text-purple-400");
      addLog(`[PSN] ${f.name} took ${chip} poison damage.`, "text-purple-300");
      updateBattleHUD();
      await wait(420);
    }

    if (f.currentHp <= 0) {
      const sprite = document.getElementById(entry.side === "player" ? "battle-player-sprite" : "battle-enemy-sprite");
      sprite.classList.remove(entry.side === "player" ? "anim-idle-player" : "anim-idle-enemy");
      sprite.classList.add(entry.side === "player" ? "anim-faint-player" : "anim-faint-enemy");
      SFX.faint();
      addLog(`[KO] ${f.name} fainted.`, "text-rose-400 font-bold");
      await wait(650);
      break;
    }
  }
}

// handles clicking one of the player's 4 move buttons and resolves both turns + end-of-turn status
async function handlePlayerMove(moveIndex) {
  if (!battle || battle.busy || battle.over) return;
  battle.busy = true;
  renderMoveButtons();

  const playerMove = battle.player.moves[moveIndex];
  const aiMove = chooseAIMove(battle.enemy, battle.player, battle.turn);

  let playerFirst = true;
  if (playerMove.priority !== aiMove.priority) {
    playerFirst = playerMove.priority > aiMove.priority;
  } else {
    const pSpe = getEffectiveStat(battle.player, "spe");
    const eSpe = getEffectiveStat(battle.enemy, "spe");
    if (pSpe !== eSpe) playerFirst = pSpe > eSpe;
    else playerFirst = Math.random() < 0.5;
  }

  const order = playerFirst
    ? [{ side: "player", move: playerMove }, { side: "enemy", move: aiMove }]
    : [{ side: "enemy", move: aiMove }, { side: "player", move: playerMove }];

  for (const action of order) {
    if (battle.player.currentHp <= 0 || battle.enemy.currentHp <= 0) break;
    await executeMove(action.side, action.move);
  }

  if (battle.player.currentHp > 0 && battle.enemy.currentHp > 0) {
    await applyEndOfTurnStatusDamage();
  }

  if (battle.player.currentHp <= 0 || battle.enemy.currentHp <= 0) {
    const playerWon = battle.enemy.currentHp <= 0;
    updateLiveBattleOdds(playerWon ? 100 : 0);
    finishBattle();
  } else {
    battle.turn += 1;
    battle.busy = false;
    updateBattleHUD();
    renderMoveButtons();
    updateLiveBattleOdds();
  }
}

// displays the post-battle summary modal with starting-odds context and match stats
function finishBattle() {
  battle.over = true;
  battle.busy = false;
  renderMoveButtons();

  const playerWon = battle.enemy.currentHp <= 0;
  if (playerWon) SFX.victory();

  const startP1Odds = battle.oddsHistory[0] ?? 50;
  const startP2Odds = 100 - startP1Odds;
  const winnerStartOdds = playerWon ? startP1Odds : startP2Odds;
  const upsetNote = winnerStartOdds < 35
    ? `Upset win: ${playerWon ? battle.player.name : battle.enemy.name} started with only ${winnerStartOdds.toFixed(1)}% win odds.`
    : `Pre-battle win odds were ${startP1Odds.toFixed(1)}% (${battle.player.name}) vs ${startP2Odds.toFixed(1)}% (${battle.enemy.name}).`;

  const badge = document.getElementById("overlay-badge");
  badge.textContent = playerWon ? "VICTORY" : "DEFEAT";
  badge.className = playerWon
    ? "inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-widest bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
    : "inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-widest bg-rose-500/20 text-rose-300 border border-rose-500/40";

  document.getElementById("overlay-title").textContent = playerWon
    ? `${battle.player.name} Wins`
    : `${battle.enemy.name} Wins`;

  document.getElementById("overlay-odds-note").textContent = upsetNote;
  document.getElementById("overlay-player-img").src = battle.player.spriteUrl;
  document.getElementById("overlay-player-name").textContent = battle.player.name;
  document.getElementById("overlay-enemy-img").src = battle.enemy.spriteUrl;
  document.getElementById("overlay-enemy-name").textContent = battle.enemy.name;

  document.getElementById("stat-turns").textContent = battle.turn;
  document.getElementById("stat-total-dmg").textContent = battle.stats.playerTotalDmg;
  document.getElementById("stat-max-hit").textContent = battle.stats.playerMaxHit;

  document.getElementById("battle-overlay").classList.remove("hidden");
}
