#!/usr/bin/env python3
"""
Pokémon 1v1 Battle Engine v2 — Status Conditions, Monte Carlo Odds & Round-Robin Tournament
Reads directly from pokemon_complete.csv and pokemon_types.csv (Python 3 stdlib only).

Usage (CLI):
    python pokemon_battle_sim_v2.py
"""

import csv
import math
import random
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple


# ---------------------------------------------------------------------------
# Constants & Status Mechanics
# ---------------------------------------------------------------------------

STATUS_IMMUNITIES: Dict[str, Tuple[str, ...]] = {
    "burn": ("fire",),
    "paralysis": ("electric",),
    "poison": ("poison", "steel"),
}

# Secondary status chance on attacking moves by move type: (status, probability)
SECONDARY_STATUS_BY_TYPE: Dict[str, Tuple[str, float]] = {
    "fire": ("burn", 0.10),
    "electric": ("paralysis", 0.10),
    "poison": ("poison", 0.25),
}


# ---------------------------------------------------------------------------
# Data Models
# ---------------------------------------------------------------------------

@dataclass
class Move:
    name: str
    move_type: str
    category: str                  # "physical", "special", "status"
    power: int = 0
    accuracy: float = 1.0
    priority: int = 0
    effect: Optional[str] = None   # "heal", "boost_off", "inflict_burn", "inflict_paralysis", "inflict_poison"
    status_inflict: Optional[str] = None
    status_chance: float = 0.0


@dataclass
class PokemonSpecies:
    pokedex_number: int
    name: str
    type_1: str
    type_2: Optional[str]
    base_hp: int
    base_atk: int
    base_def: int
    base_spa: int
    base_spd: int
    base_spe: int
    base_stat_total: int
    generation: str
    is_legendary: bool
    is_mythical: bool
    sprite_url: str = ""
    flavor_text: str = ""


@dataclass
class Fighter:
    species: PokemonSpecies
    level: int = 50
    max_hp: int = 0
    hp: int = 0
    atk: int = 0
    defense: int = 0
    spa: int = 0
    spd: int = 0
    spe: int = 0
    status: Optional[str] = None   # None | "burn" | "paralysis" | "poison"
    moves: List[Move] = field(default_factory=list)
    stages: Dict[str, int] = field(default_factory=lambda: {
        "atk": 0, "def": 0, "spa": 0, "spd": 0, "spe": 0
    })

    def __post_init__(self):
        if self.max_hp == 0:
            self.max_hp = calc_hp_stat(self.species.base_hp, self.level)
            self.hp = self.max_hp
            self.atk = calc_other_stat(self.species.base_atk, self.level)
            self.defense = calc_other_stat(self.species.base_def, self.level)
            self.spa = calc_other_stat(self.species.base_spa, self.level)
            self.spd = calc_other_stat(self.species.base_spd, self.level)
            self.spe = calc_other_stat(self.species.base_spe, self.level)
        if not self.moves:
            self.moves = generate_moveset(self.species)

    @property
    def name(self) -> str:
        return self.species.name

    @property
    def types(self) -> List[str]:
        return [t for t in (self.species.type_1, self.species.type_2) if t]

    @property
    def alive(self) -> bool:
        return self.hp > 0

    def effective_speed(self) -> float:
        spd = self.spe * stage_multiplier(self.stages["spe"])
        if self.status == "paralysis":
            spd *= 0.5
        return spd

    def can_receive_status(self, status: str) -> bool:
        if self.status is not None:
            return False
        immune_types = STATUS_IMMUNITIES.get(status, ())
        return not any(t in immune_types for t in self.types)

    def clone(self) -> "Fighter":
        """Fast state snapshot for Monte Carlo rollouts."""
        return Fighter(
            species=self.species,
            level=self.level,
            max_hp=self.max_hp,
            hp=self.hp,
            atk=self.atk,
            defense=self.defense,
            spa=self.spa,
            spd=self.spd,
            spe=self.spe,
            status=self.status,
            moves=self.moves,
            stages=dict(self.stages),
        )


# ---------------------------------------------------------------------------
# CSV Loaders
# ---------------------------------------------------------------------------

def load_type_chart(filepath: str = "pokemon_types.csv") -> Dict[str, Dict[str, float]]:
    """Build a 2D multiplier lookup: chart[atk_type][def_type] -> float."""
    chart: Dict[str, Dict[str, float]] = {}
    with open(filepath, mode="r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            atk_type = row["type"].strip().lower()
            chart[atk_type] = {}
            for col, mult in [
                ("double_damage_to", 2.0),
                ("half_damage_to", 0.5),
                ("no_damage_to", 0.0),
            ]:
                raw = (row.get(col) or "").strip()
                if raw:
                    for def_type in raw.split("|"):
                        def_type = def_type.strip().lower()
                        if def_type:
                            chart[atk_type][def_type] = mult
    return chart


def load_pokemon(filepath: str = "pokemon_complete.csv") -> Dict[str, PokemonSpecies]:
    """Load all Pokémon species keyed by lowercase name."""
    pokedex: Dict[str, PokemonSpecies] = {}
    with open(filepath, mode="r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            t2 = (row.get("type_2") or "").strip().lower() or None
            species = PokemonSpecies(
                pokedex_number=int(row["pokedex_number"]),
                name=row["name"].strip(),
                type_1=row["type_1"].strip().lower(),
                type_2=t2,
                base_hp=int(row["hp"]),
                base_atk=int(row["attack"]),
                base_def=int(row["defense"]),
                base_spa=int(row["sp_attack"]),
                base_spd=int(row["sp_defense"]),
                base_spe=int(row["speed"]),
                base_stat_total=int(row["base_stat_total"]),
                generation=row["generation"].strip(),
                is_legendary=row["is_legendary"].strip().lower() == "true",
                is_mythical=row["is_mythical"].strip().lower() == "true",
                sprite_url=(row.get("sprite_url") or "").strip(),
                flavor_text=(row.get("flavor_text") or "").strip(),
            )
            pokedex[species.name.lower()] = species
    return pokedex


# ---------------------------------------------------------------------------
# Stat & Moveset Generation
# ---------------------------------------------------------------------------

def calc_hp_stat(base: int, level: int = 50, iv: int = 31) -> int:
    if base == 1:  # Shedinja rule
        return 1
    return ((2 * base + iv) * level) // 100 + level + 10


def calc_other_stat(base: int, level: int = 50, iv: int = 31) -> int:
    return ((2 * base + iv) * level) // 100 + 5


def stage_multiplier(stage: int) -> float:
    stage = max(-6, min(6, stage))
    return (2 + stage) / 2.0 if stage >= 0 else 2.0 / (2 - stage)


MOVE_LIBRARY: Dict[str, Tuple[str, str, str, str]] = {
    "normal":   ("Body Slam", "Double-Edge", "Hyper Voice", "Hyper Beam"),
    "fire":     ("Fire Punch", "Flare Blitz", "Flamethrower", "Fire Blast"),
    "water":    ("Waterfall", "Liquidation", "Surf", "Hydro Pump"),
    "grass":    ("Leaf Blade", "Power Whip", "Energy Ball", "Leaf Storm"),
    "electric": ("Wild Charge", "Volt Tackle", "Thunderbolt", "Thunder"),
    "ice":      ("Ice Punch", "Icicle Crash", "Ice Beam", "Blizzard"),
    "fighting": ("Brick Break", "Close Combat", "Aura Sphere", "Focus Blast"),
    "poison":   ("Poison Jab", "Gunk Shot", "Sludge Bomb", "Sludge Wave"),
    "ground":   ("Drill Run", "Earthquake", "Earth Power", "Scorching Sands"),
    "flying":   ("Dual Wingbeat", "Brave Bird", "Air Slash", "Hurricane"),
    "psychic":  ("Zen Headbutt", "Psychic Fangs", "Psychic", "Psystrike"),
    "bug":      ("X-Scissor", "Megahorn", "Bug Buzz", "Signal Beam"),
    "rock":     ("Rock Slide", "Stone Edge", "Power Gem", "Meteor Beam"),
    "ghost":    ("Shadow Claw", "Poltergeist", "Shadow Ball", "Hex Burst"),
    "dragon":   ("Dragon Claw", "Outrage", "Dragon Pulse", "Draco Meteor"),
    "dark":     ("Crunch", "Foul Play", "Dark Pulse", "Night Daze"),
    "steel":    ("Iron Head", "Meteor Mash", "Flash Cannon", "Steel Beam"),
    "fairy":    ("Play Rough", "Spirit Break", "Moonblast", "Dazzling Gleam"),
}

COVERAGE_MAP: Dict[str, str] = {
    "normal": "ground", "fire": "grass", "water": "ice", "grass": "ground",
    "electric": "ice", "ice": "water", "fighting": "rock", "poison": "ground",
    "ground": "rock", "flying": "fighting", "psychic": "fairy", "bug": "dark",
    "rock": "ground", "ghost": "fighting", "dragon": "fire", "dark": "poison",
    "steel": "ground", "fairy": "psychic",
}


def generate_moveset(sp: PokemonSpecies) -> List[Move]:
    """Create 4 tailored moves including secondary status effects & utility status moves."""
    pref_cat = "physical" if sp.base_atk >= sp.base_spa else "special"
    alt_cat = "special" if pref_cat == "physical" else "physical"

    def make_attack(mtype: str, cat: str, heavy: bool = False) -> Move:
        names = MOVE_LIBRARY.get(mtype, MOVE_LIBRARY["normal"])
        if cat == "physical":
            mname = names[1] if heavy else names[0]
        else:
            mname = names[3] if heavy else names[2]
        sec_status, sec_chance = SECONDARY_STATUS_BY_TYPE.get(mtype, (None, 0.0))
        return Move(
            name=mname,
            move_type=mtype,
            category=cat,
            power=110 if heavy else 80,
            accuracy=0.85 if heavy else 1.0,
            status_inflict=sec_status,
            status_chance=sec_chance,
        )

    # 1. Reliable Primary STAB (80 BP, 100% acc)
    m1 = make_attack(sp.type_1, pref_cat, heavy=False)

    # 2. Heavy Primary STAB (110 BP, 85% acc)
    m2 = make_attack(sp.type_1, pref_cat, heavy=True)

    # 3. Secondary STAB (dual-type) or smart Coverage move
    cov_type = sp.type_2 if sp.type_2 else COVERAGE_MAP.get(sp.type_1, "normal")
    cov_cat = pref_cat if abs(sp.base_atk - sp.base_spa) >= 15 else alt_cat
    m3 = make_attack(cov_type, cov_cat, heavy=False)

    # 4. Tactical 4th slot: dedicated status inflictor, Recover, Priority, or Setup Boost
    sp_types = {sp.type_1, sp.type_2}
    bulk_score = sp.base_hp + sp.base_def + sp.base_spd
    off_score = max(sp.base_atk, sp.base_spa) + sp.base_spe

    if "fire" in sp_types or "ghost" in sp_types:
        m4 = Move("Will-O-Wisp", "fire", "status", accuracy=0.85, effect="inflict_burn")
    elif "electric" in sp_types or ("psychic" in sp_types and bulk_score >= off_score):
        m4 = Move("Thunder Wave", "electric", "status", accuracy=0.90, effect="inflict_paralysis")
    elif "poison" in sp_types or "grass" in sp_types:
        m4 = Move("Toxic", "poison", "status", accuracy=0.90, effect="inflict_poison")
    elif bulk_score >= off_score + 35:
        m4 = Move("Recover", sp.type_1, "status", accuracy=1.0, effect="heal")
    elif sp.base_spe < 75:
        m4 = Move("Quick Strike", sp.type_1, pref_cat, power=45, accuracy=1.0, priority=1)
    else:
        boost_name = "Swords Dance" if pref_cat == "physical" else "Calm Mind"
        m4 = Move(boost_name, sp.type_1, "status", accuracy=1.0, effect="boost_off")

    return [m1, m2, m3, m4]


# ---------------------------------------------------------------------------
# Battle Engine (with Status Conditions)
# ---------------------------------------------------------------------------

def get_type_effectiveness(
    move_type: str,
    defender_types: List[str],
    type_chart: Dict[str, Dict[str, float]],
) -> float:
    mult = 1.0
    row = type_chart.get(move_type, {})
    for dt in defender_types:
        mult *= row.get(dt, 1.0)
    return mult


def expected_damage(
    attacker: Fighter,
    defender: Fighter,
    move: Move,
    type_chart: Dict[str, Dict[str, float]],
) -> float:
    """Deterministic expected damage (accounts for Burn physical penalty)."""
    if move.category == "status" or move.power == 0:
        return 0.0
    eff = get_type_effectiveness(move.move_type, defender.types, type_chart)
    if eff == 0.0:
        return 0.0

    if move.category == "physical":
        a = attacker.atk * stage_multiplier(attacker.stages["atk"])
        if attacker.status == "burn":
            a *= 0.5
        d = defender.defense * stage_multiplier(defender.stages["def"])
    else:
        a = attacker.spa * stage_multiplier(attacker.stages["spa"])
        d = defender.spd * stage_multiplier(defender.stages["spd"])

    stab = 1.5 if move.move_type in attacker.types else 1.0
    base = (((2 * attacker.level / 5.0 + 2) * move.power * (a / max(1.0, d))) / 50.0) + 2
    return base * stab * eff * 0.925 * 1.03125 * move.accuracy


def execute_move(
    attacker: Fighter,
    defender: Fighter,
    move: Move,
    type_chart: Dict[str, Dict[str, float]],
    rng: random.Random,
) -> Tuple[int, str]:
    """Execute one move, handling Paralysis check, Burn penalty, and status infliction."""
    # Paralysis full-para check (25% skip turn)
    if attacker.status == "paralysis" and rng.random() < 0.25:
        return 0, f"{attacker.name} is paralyzed and can't move!"

    # Status moves
    if move.category == "status":
        if rng.random() > move.accuracy:
            return 0, f"{attacker.name} used {move.name}, but it missed!"

        if move.effect == "heal":
            heal_amt = max(1, int(attacker.max_hp * 0.45))
            old_hp = attacker.hp
            attacker.hp = min(attacker.max_hp, attacker.hp + heal_amt)
            return 0, f"{attacker.name} used {move.name} and restored {attacker.hp - old_hp} HP!"

        if move.effect == "boost_off":
            stat_key = "atk" if attacker.species.base_atk >= attacker.species.base_spa else "spa"
            if attacker.stages[stat_key] < 6:
                attacker.stages[stat_key] = min(6, attacker.stages[stat_key] + 1)
                label = "Attack" if stat_key == "atk" else "Sp. Attack"
                return 0, f"{attacker.name} used {move.name}! {label} rose!"
            return 0, f"{attacker.name} used {move.name}, but stats won't go higher!"

        if move.effect and move.effect.startswith("inflict_"):
            status_name = move.effect.replace("inflict_", "")
            # Ground-types are also immune to Thunder Wave (electric status move)
            if move.name == "Thunder Wave" and "ground" in defender.types:
                return 0, f"{attacker.name} used {move.name}... It doesn't affect {defender.name}!"
            if defender.can_receive_status(status_name):
                defender.status = status_name
                verb = {"burn": "burned", "paralysis": "paralyzed", "poison": "poisoned"}[status_name]
                return 0, f"{attacker.name} used {move.name}! {defender.name} was {verb}!"
            return 0, f"{attacker.name} used {move.name}, but it failed!"

        return 0, f"{attacker.name} used {move.name}!"

    # Accuracy roll for attacking moves
    if rng.random() > move.accuracy:
        return 0, f"{attacker.name} used {move.name}, but it missed!"

    eff = get_type_effectiveness(move.move_type, defender.types, type_chart)
    if eff == 0.0:
        return 0, f"{attacker.name} used {move.name}... It doesn't affect {defender.name}!"

    is_crit = rng.random() < (1.0 / 16.0)
    if move.category == "physical":
        atk_stage = max(0, attacker.stages["atk"]) if is_crit else attacker.stages["atk"]
        def_stage = min(0, defender.stages["def"]) if is_crit else defender.stages["def"]
        a = attacker.atk * stage_multiplier(atk_stage)
        if attacker.status == "burn":
            a *= 0.5
        d = defender.defense * stage_multiplier(def_stage)
    else:
        atk_stage = max(0, attacker.stages["spa"]) if is_crit else attacker.stages["spa"]
        def_stage = min(0, defender.stages["spd"]) if is_crit else defender.stages["spd"]
        a = attacker.spa * stage_multiplier(atk_stage)
        d = defender.spd * stage_multiplier(def_stage)

    stab = 1.5 if move.move_type in attacker.types else 1.0
    roll = rng.uniform(0.85, 1.0)
    crit_mult = 1.5 if is_crit else 1.0

    base = (((2 * attacker.level / 5.0 + 2) * move.power * (a / max(1.0, d))) / 50.0) + 2
    dmg = max(1, int(base * stab * eff * crit_mult * roll))
    defender.hp = max(0, defender.hp - dmg)

    tags = []
    if is_crit:
        tags.append("CRITICAL HIT!")
    if eff >= 2.0:
        tags.append(f"Super effective ({eff:g}x)!")
    elif eff < 1.0:
        tags.append(f"Not very effective ({eff:g}x).")

    # Secondary status infliction (if defender survived)
    if (
        defender.alive
        and move.status_inflict
        and move.status_chance > 0
        and defender.can_receive_status(move.status_inflict)
        and rng.random() < move.status_chance
    ):
        defender.status = move.status_inflict
        verb = {"burn": "burned", "paralysis": "paralyzed", "poison": "poisoned"}[move.status_inflict]
        tags.append(f"{defender.name} was {verb}!")

    suffix = (" " + " ".join(tags)) if tags else ""
    return dmg, f"{attacker.name} used {move.name} for {dmg} dmg!{suffix}"


def apply_end_of_turn_status(fighter: Fighter) -> Optional[str]:
    """Apply Burn (1/16 max HP) or Poison (1/8 max HP) residual damage."""
    if not fighter.alive or fighter.status is None:
        return None
    if fighter.status == "burn":
        chip = max(1, fighter.max_hp // 16)
        fighter.hp = max(0, fighter.hp - chip)
        return f"{fighter.name} took {chip} burn damage!"
    if fighter.status == "poison":
        chip = max(1, fighter.max_hp // 8)
        fighter.hp = max(0, fighter.hp - chip)
        return f"{fighter.name} took {chip} poison damage!"
    return None


def choose_ai_move(
    attacker: Fighter,
    defender: Fighter,
    type_chart: Dict[str, Dict[str, float]],
    rng: random.Random,
) -> Move:
    """Status-aware tactical AI."""
    atk_moves = [m for m in attacker.moves if m.category != "status"]
    scored = [(expected_damage(attacker, defender, m, type_chart), m) for m in atk_moves]
    scored.sort(key=lambda x: x[0], reverse=True)
    best_dmg = scored[0][0] if scored else 0.0

    # 1. Take clean KO (priority first, then 100% accurate)
    for dmg, m in scored:
        if dmg >= defender.hp and m.priority > 0:
            return m
    for dmg, m in scored:
        if dmg >= defender.hp * 1.05 and m.accuracy >= 0.99:
            return m

    # 2. Tactical status / heal / boost moves when opponent isn't already in 1-shot range
    if best_dmg < defender.hp * 0.95:
        for m in attacker.moves:
            if m.effect == "heal" and attacker.hp <= attacker.max_hp * 0.45:
                if rng.random() < 0.75:
                    return m
            elif m.effect == "inflict_burn" and defender.can_receive_status("burn"):
                # High value vs physical attackers
                if defender.species.base_atk >= defender.species.base_spa and defender.hp > defender.max_hp * 0.60:
                    if rng.random() < 0.65:
                        return m
            elif m.effect == "inflict_paralysis" and defender.can_receive_status("paralysis"):
                if "ground" not in defender.types and defender.effective_speed() > attacker.effective_speed():
                    if defender.hp > defender.max_hp * 0.55 and rng.random() < 0.60:
                        return m
            elif m.effect == "inflict_poison" and defender.can_receive_status("poison"):
                # High value vs bulky opponents that take 3+ hits
                if best_dmg < defender.hp * 0.42 and defender.hp > defender.max_hp * 0.65:
                    if rng.random() < 0.55:
                        return m
            elif m.effect == "boost_off":
                stat_key = "atk" if attacker.species.base_atk >= attacker.species.base_spa else "spa"
                if attacker.stages[stat_key] < 2 and attacker.hp > attacker.max_hp * 0.70:
                    if best_dmg < defender.hp * 0.65 and rng.random() < 0.35:
                        return m

    # 3. Pick highest expected damage (with small tie-break variance)
    if len(scored) >= 2 and scored[0][0] > 0 and scored[1][0] >= scored[0][0] * 0.94:
        return rng.choice([scored[0][1], scored[1][1]])
    return scored[0][1] if scored else attacker.moves[0]


def resolve_turn_order(
    f1: Fighter, m1: Move, f2: Fighter, m2: Move, rng: random.Random
) -> List[Tuple[Fighter, Fighter, Move]]:
    if m1.priority != m2.priority:
        return [(f1, f2, m1), (f2, f1, m2)] if m1.priority > m2.priority else [(f2, f1, m2), (f1, f2, m1)]
    s1 = f1.effective_speed()
    s2 = f2.effective_speed()
    if s1 != s2:
        return [(f1, f2, m1), (f2, f1, m2)] if s1 > s2 else [(f2, f1, m2), (f1, f2, m1)]
    return [(f1, f2, m1), (f2, f1, m2)] if rng.random() < 0.5 else [(f2, f1, m2), (f1, f2, m1)]


def run_turn(
    f1: Fighter,
    m1: Move,
    f2: Fighter,
    m2: Move,
    type_chart: Dict[str, Dict[str, float]],
    rng: random.Random,
) -> List[str]:
    """Resolve one full turn (both moves + end-of-turn status chip) and return event logs."""
    logs: List[str] = []
    for atk_f, def_f, mv in resolve_turn_order(f1, m1, f2, m2, rng):
        if not atk_f.alive or not def_f.alive:
            break
        _, msg = execute_move(atk_f, def_f, mv, type_chart, rng)
        logs.append(msg)

    # End-of-turn residual status damage (faster fighter first)
    if f1.alive and f2.alive:
        eot_order = [f1, f2] if f1.effective_speed() >= f2.effective_speed() else [f2, f1]
        for fighter in eot_order:
            eot_msg = apply_end_of_turn_status(fighter)
            if eot_msg:
                logs.append(eot_msg)
            if not f1.alive or not f2.alive:
                break
    return logs


# ---------------------------------------------------------------------------
# Monte Carlo Win-Probability Simulator
# ---------------------------------------------------------------------------

def simulate_single_battle(
    f1_template: Fighter,
    f2_template: Fighter,
    type_chart: Dict[str, Dict[str, float]],
    rng: random.Random,
    max_turns: int = 50,
) -> Tuple[int, int, float, float, bool]:
    """
    Simulate one battle from the given state (fresh or mid-battle).
    Returns: (winner: 1 | 2 | 0, turns, f1_hp_pct, f2_hp_pct, status_triggered)
    """
    f1 = f1_template.clone()
    f2 = f2_template.clone()
    status_seen = (f1.status is not None) or (f2.status is not None)

    turns = 0
    while f1.alive and f2.alive and turns < max_turns:
        turns += 1
        m1 = choose_ai_move(f1, f2, type_chart, rng)
        m2 = choose_ai_move(f2, f1, type_chart, rng)
        for atk_f, def_f, mv in resolve_turn_order(f1, m1, f2, m2, rng):
            if not atk_f.alive or not def_f.alive:
                break
            execute_move(atk_f, def_f, mv, type_chart, rng)
        if f1.status or f2.status:
            status_seen = True
        if f1.alive and f2.alive:
            apply_end_of_turn_status(f1)
            if f1.alive and f2.alive:
                apply_end_of_turn_status(f2)

    if f1.alive and not f2.alive:
        winner = 1
    elif f2.alive and not f1.alive:
        winner = 2
    else:
        winner = 0
    return winner, turns, (f1.hp / f1.max_hp) * 100.0, (f2.hp / f2.max_hp) * 100.0, status_seen


def simulate_matchup(
    f1: Fighter,
    f2: Fighter,
    type_chart: Dict[str, Dict[str, float]],
    n_sims: int = 1000,
    seed: Optional[int] = None,
    return_turn_dist: bool = False,
) -> Dict[str, object]:
    """Run N Monte Carlo battles and return win/loss/draw probabilities, 95% CI, and stats."""
    rng = random.Random(seed)
    p1_wins = 0
    p2_wins = 0
    draws = 0
    total_turns = 0
    status_battles = 0
    p1_win_hp = 0.0
    p2_win_hp = 0.0
    turn_counts: List[int] = []

    for _ in range(n_sims):
        winner, turns, hp1, hp2, status_seen = simulate_single_battle(f1, f2, type_chart, rng)
        total_turns += turns
        if return_turn_dist:
            turn_counts.append(turns)
        if status_seen:
            status_battles += 1
        if winner == 1:
            p1_wins += 1
            p1_win_hp += hp1
        elif winner == 2:
            p2_wins += 1
            p2_win_hp += hp2
        else:
            draws += 1

    p1_prob = p1_wins / n_sims
    p2_prob = p2_wins / n_sims
    draw_prob = draws / n_sims
    ci95 = 1.96 * math.sqrt(p1_prob * (1.0 - p1_prob) / n_sims)

    result: Dict[str, object] = {
        "n_sims": n_sims,
        "p1_win_prob": p1_prob * 100.0,
        "p2_win_prob": p2_prob * 100.0,
        "draw_prob": draw_prob * 100.0,
        "ci95_pct": ci95 * 100.0,
        "avg_turns": total_turns / n_sims,
        "status_rate_pct": (status_battles / n_sims) * 100.0,
        "p1_avg_hp_on_win": (p1_win_hp / p1_wins) if p1_wins else 0.0,
        "p2_avg_hp_on_win": (p2_win_hp / p2_wins) if p2_wins else 0.0,
    }
    if return_turn_dist:
        result["turn_counts"] = turn_counts
    return result


# ---------------------------------------------------------------------------
# Round-Robin Tournament Engine
# ---------------------------------------------------------------------------

def run_round_robin(
    species_list: List[PokemonSpecies],
    type_chart: Dict[str, Dict[str, float]],
    sims_per_pair: int = 200,
    level: int = 50,
    seed: int = 42,
) -> Tuple[List[Dict[str, object]], Dict[str, Dict[str, float]]]:
    """
    Every Pokémon battles every other Pokémon `sims_per_pair` times.
    Returns:
      - leaderboard: sorted list of dicts (Rank, Name, Types, BST, Win %, Winning Matchups, etc.)
      - matrix: matrix[name_a][name_b] = win_rate_pct of A against B
    """
    fighters = [Fighter(sp, level=level) for sp in species_list]
    n = len(fighters)
    names = [f.name for f in fighters]

    matrix: Dict[str, Dict[str, float]] = {name: {other: 50.0 for other in names} for name in names}
    wins_total = {name: 0.0 for name in names}
    battles_total = {name: 0 for name in names}
    winning_matchups = {name: 0 for name in names}
    losing_matchups = {name: 0 for name in names}

    rng_base = random.Random(seed)
    for i in range(n):
        for j in range(i + 1, n):
            pair_seed = rng_base.randint(0, 10**9)
            res = simulate_matchup(fighters[i], fighters[j], type_chart, n_sims=sims_per_pair, seed=pair_seed)
            p1_pct = float(res["p1_win_prob"])
            p2_pct = float(res["p2_win_prob"])
            draw_pct = float(res["draw_prob"])

            n1, n2 = fighters[i].name, fighters[j].name
            matrix[n1][n2] = p1_pct
            matrix[n2][n1] = p2_pct

            # Credit 0.5 win for draws in overall score
            wins_total[n1] += (p1_pct + 0.5 * draw_pct) / 100.0 * sims_per_pair
            wins_total[n2] += (p2_pct + 0.5 * draw_pct) / 100.0 * sims_per_pair
            battles_total[n1] += sims_per_pair
            battles_total[n2] += sims_per_pair

            if p1_pct > p2_pct:
                winning_matchups[n1] += 1
                losing_matchups[n2] += 1
            elif p2_pct > p1_pct:
                winning_matchups[n2] += 1
                losing_matchups[n1] += 1

    leaderboard: List[Dict[str, object]] = []
    for f in fighters:
        name = f.name
        win_pct = (wins_total[name] / max(1, battles_total[name])) * 100.0
        opp_rates = [(other, rate) for other, rate in matrix[name].items() if other != name]
        best_opp = max(opp_rates, key=lambda x: x[1]) if opp_rates else ("—", 0.0)
        worst_opp = min(opp_rates, key=lambda x: x[1]) if opp_rates else ("—", 0.0)
        leaderboard.append({
            "Name": name,
            "Types": "/".join(t.title() for t in f.types),
            "BST": f.species.base_stat_total,
            "Legendary": f.species.is_legendary or f.species.is_mythical,
            "Overall Win %": round(win_pct, 2),
            "Winning Matchups": winning_matchups[name],
            "Losing Matchups": losing_matchups[name],
            "Best Matchup": f"{best_opp[0]} ({best_opp[1]:.0f}%)",
            "Worst Matchup": f"{worst_opp[0]} ({worst_opp[1]:.0f}%)",
            "Sprite": f.species.sprite_url,
        })

    leaderboard.sort(key=lambda row: (row["Overall Win %"], row["Winning Matchups"], row["BST"]), reverse=True)
    for rank, row in enumerate(leaderboard, start=1):
        row["Rank"] = rank

    return leaderboard, matrix


# ---------------------------------------------------------------------------
# CLI Interface
# ---------------------------------------------------------------------------

def hp_bar(hp: int, max_hp: int, width: int = 24) -> str:
    ratio = max(0.0, min(1.0, hp / max_hp))
    filled = int(round(ratio * width))
    return f"[{'#' * filled}{'-' * (width - filled)}] {hp}/{max_hp} ({ratio * 100:.0f}%)"


def status_badge(status: Optional[str]) -> str:
    return {"burn": "[BRN]", "paralysis": "[PAR]", "poison": "[PSN]"}.get(status or "", "")


def pick_pokemon(pokedex: Dict[str, PokemonSpecies], prompt: str) -> PokemonSpecies:
    all_species = list(pokedex.values())
    while True:
        query = input(f"{prompt} (name, partial match, or 'random'): ").strip().lower()
        if query in ("random", "rand", "r", ""):
            choice = random.choice(all_species)
            print(f"  -> Selected: {choice.name}")
            return choice
        if query in pokedex:
            return pokedex[query]
        matches = [sp for k, sp in pokedex.items() if query in k]
        if len(matches) == 1:
            return matches[0]
        if matches:
            print("  Did you mean:", ", ".join(m.name for m in matches[:10]))
        else:
            print("  No Pokémon found. Try again.")


def play_interactive_battle(pokedex: Dict[str, PokemonSpecies], type_chart: Dict[str, Dict[str, float]]):
    print("\n=== 1v1 BATTLE (STATUS CONDITIONS + LIVE ODDS) ===")
    player = Fighter(pick_pokemon(pokedex, "Choose YOUR Pokémon"))
    cpu = Fighter(pick_pokemon(pokedex, "Choose OPPONENT Pokémon"))
    rng = random.Random()

    turn = 0
    while player.alive and cpu.alive:
        turn += 1
        odds = simulate_matchup(player, cpu, type_chart, n_sims=400)
        print(f"\n--- Turn {turn} ---")
        print(f"  YOU  {player.name:18s} {status_badge(player.status):5s} {hp_bar(player.hp, player.max_hp)}")
        print(f"  CPU  {cpu.name:18s} {status_badge(cpu.status):5s} {hp_bar(cpu.hp, cpu.max_hp)}")
        print(f"  Live Win Probability: YOU {odds['p1_win_prob']:.1f}% | "
              f"CPU {odds['p2_win_prob']:.1f}% (±{odds['ci95_pct']:.1f}%)")

        for idx, mv in enumerate(player.moves, start=1):
            if mv.category == "status":
                tag = f"STATUS | Acc:{int(mv.accuracy*100)}%"
            else:
                eff = get_type_effectiveness(mv.move_type, cpu.types, type_chart)
                tag = f"{mv.move_type.upper()} | {mv.category[:4].upper()} | BP:{mv.power} | Acc:{int(mv.accuracy*100)}% | {eff:g}x"
            print(f"  [{idx}] {mv.name:16s} ({tag})")

        while True:
            sel = input("Move (1-4): ").strip()
            if sel in ("1", "2", "3", "4"):
                p_move = player.moves[int(sel) - 1]
                break
        c_move = choose_ai_move(cpu, player, type_chart, rng)
        print()
        for line in run_turn(player, p_move, cpu, c_move, type_chart, rng):
            print("  *", line)

    print("\n=== BATTLE OVER ===")
    winner = player if player.alive else cpu
    print(f"{winner.name} wins with {winner.hp}/{winner.max_hp} HP left in {turn} turns!")


def run_cli_tournament(pokedex: Dict[str, PokemonSpecies], type_chart: Dict[str, Dict[str, float]]):
    print("\n=== ROUND-ROBIN TOURNAMENT ===")
    ban_leg = input("Exclude Legendaries & Mythicals? (y/n) [y]: ").strip().lower() != "n"
    raw_k = input("How many top-BST Pokémon to enter? [16]: ").strip()
    top_k = int(raw_k) if raw_k.isdigit() and int(raw_k) >= 4 else 16
    raw_s = input("Simulations per matchup? [150]: ").strip()
    sims = int(raw_s) if raw_s.isdigit() and int(raw_s) >= 20 else 150

    pool = [sp for sp in pokedex.values() if not (ban_leg and (sp.is_legendary or sp.is_mythical))]
    pool.sort(key=lambda s: s.base_stat_total, reverse=True)
    entrants = pool[:top_k]

    total_battles = (len(entrants) * (len(entrants) - 1) // 2) * sims
    print(f"Running {total_battles:,} battles across {len(entrants)} Pokémon...")
    board, _ = run_round_robin(entrants, type_chart, sims_per_pair=sims)

    print(f"\n{'Rank':<5} {'Pokémon':<22} {'Types':<18} {'BST':<5} {'Win %':<8} {'W-L Matchups'}")
    print("-" * 76)
    for row in board:
        print(f"#{row['Rank']:<4} {row['Name']:<22} {row['Types']:<18} {row['BST']:<5} "
              f"{row['Overall Win %']:>5.1f}%   {row['Winning Matchups']}-{row['Losing Matchups']}")


def main():
    base_dir = Path(__file__).resolve().parent
    type_chart = load_type_chart(str(base_dir / "pokemon_types.csv"))
    pokedex = load_pokemon(str(base_dir / "pokemon_complete.csv"))
    print(f"Loaded {len(pokedex):,} Pokémon and {len(type_chart)} types.")

    while True:
        print("\n=== POKÉMON SIMULATOR v2 ===")
        print("  [1] Play 1v1 Battle (Status Conditions + Live Odds)")
        print("  [2] Run Monte Carlo Matchup Probability")
        print("  [3] Run Round-Robin Tournament")
        print("  [4] Quit")
        choice = input("Select mode: ").strip()
        if choice == "1":
            play_interactive_battle(pokedex, type_chart)
        elif choice == "2":
            f1 = Fighter(pick_pokemon(pokedex, "Fighter 1"))
            f2 = Fighter(pick_pokemon(pokedex, "Fighter 2"))
            res = simulate_matchup(f1, f2, type_chart, n_sims=2000)
            print(f"\n{f1.name}: {res['p1_win_prob']:.1f}% (±{res['ci95_pct']:.1f}%) | "
                  f"{f2.name}: {res['p2_win_prob']:.1f}% | Status triggered: {res['status_rate_pct']:.1f}% of battles")
        elif choice == "3":
            run_cli_tournament(pokedex, type_chart)
        elif choice == "4":
            break


if __name__ == "__main__":
    main()
