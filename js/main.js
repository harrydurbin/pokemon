// =========================================================================
// main.js: global state initialization & startup hook
// =========================================================================

// expands compact roster tuples into full pokemon objects
const roster = EMBEDDED_ROSTER_RAW.map(row => ({
  id: row[0],
  name: row[1],
  type1: row[2],
  type2: row[3],
  hp: row[4],
  atk: row[5],
  def: row[6],
  spa: row[7],
  spd: row[8],
  spe: row[9],
  bst: row[4] + row[5] + row[6] + row[7] + row[8] + row[9],
  generation: row[10],
  isLegendary: Boolean(row[11]),
  spriteUrl: SPRITE_PREFIX + row[12]
}));

// indexes all 498 moves by id and by elemental type
const moveIndexes = buildMoveIndexesFromTuples(EMBEDDED_MOVES_RAW);

// global selection & battle state
let battleLevel = 50;
let selectingTarget = "player";
let selectedPlayer = roster.find(p => p.name === "Charizard") || roster[0];
let selectedEnemy = roster.find(p => p.name === "Garchomp") || roster[1];

let previewMovesPlayer = generateMoveset(selectedPlayer);
let previewMovesEnemy = generateMoveset(selectedEnemy);

let battle = null;

// initializes dropdowns, fighter previews, roster grid, and initial 1,000-trial odds on load
window.onload = function () {
  populateFilterDropdowns();
  renderPreviews();
  renderRosterGrid();
  updatePreBattleOdds(MONTE_CARLO_TRIALS);
};
