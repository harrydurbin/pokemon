#!/usr/bin/env python3
"""
Pokémon 1v1 Battle Arena, Win-Probability Simulator & Tournament Dashboard (Streamlit)

Install dependencies (once):
    pip install streamlit pandas matplotlib

Run locally (in the same folder as pokemon_battle_sim_v2.py, pokemon_complete.csv, pokemon_types.csv):
    streamlit run pokemon_dashboard.py
"""

import random
from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd
import streamlit as st

import pokemon_battle_sim_v2 as sim


# ---------------------------------------------------------------------------
# Page Setup & Cached Data
# ---------------------------------------------------------------------------

st.set_page_config(
    page_title="Pokémon Battle & Probability Simulator",
    page_icon="⚡",
    layout="wide",
)

TYPE_COLORS = {
    "normal": "#9CA3AF", "fire": "#F97316", "water": "#3B82F6", "grass": "#22C55E",
    "electric": "#EAB308", "ice": "#06B6D4", "fighting": "#DC2626", "poison": "#A855F7",
    "ground": "#CA8A04", "flying": "#818CF8", "psychic": "#EC4899", "bug": "#84CC16",
    "rock": "#A16207", "ghost": "#6D28D9", "dragon": "#4F46E5", "dark": "#374151",
    "steel": "#64748B", "fairy": "#F472B6",
}

STATUS_STYLES = {
    "burn": ("BRN", "#EA580C"),
    "paralysis": ("PAR", "#CA8A04"),
    "poison": ("PSN", "#9333EA"),
}


@st.cache_data
def load_data():
    base_dir = Path(__file__).resolve().parent
    type_chart = sim.load_type_chart(str(base_dir / "pokemon_types.csv"))
    pokedex = sim.load_pokemon(str(base_dir / "pokemon_complete.csv"))
    return type_chart, pokedex


def badge_html(text: str, bg: str) -> str:
    return (
        f'<span style="background:{bg};color:white;padding:2px 8px;border-radius:999px;'
        f'font-size:0.75rem;font-weight:700;margin-right:4px;letter-spacing:0.5px;">{text}</span>'
    )


def render_fighter_card(fighter: sim.Fighter, label: str):
    sp = fighter.species
    hp_pct = max(0.0, min(1.0, fighter.hp / fighter.max_hp))
    bar_color = "#22C55E" if hp_pct > 0.5 else ("#F59E0B" if hp_pct > 0.2 else "#EF4444")

    types_html = "".join(badge_html(t.upper(), TYPE_COLORS.get(t, "#64748B")) for t in fighter.types)
    status_html = ""
    if fighter.status:
        st_label, st_color = STATUS_STYLES[fighter.status]
        status_html = badge_html(st_label, st_color)

    stages_text = " ".join(
        f"{k.upper()}{v:+d}" for k, v in fighter.stages.items() if v != 0
    )

    col_img, col_info = st.columns([1, 2.2])
    with col_img:
        if sp.sprite_url:
            st.image(sp.sprite_url, width=110)
        else:
            st.markdown("### ❓")
    with col_info:
        st.markdown(f"**{label} — {fighter.name}** (Lv. {fighter.level})")
        st.markdown(types_html + status_html, unsafe_allow_html=True)
        st.markdown(
            f"""
            <div style="background:#E5E7EB;border-radius:8px;height:16px;width:100%;overflow:hidden;margin:6px 0;">
              <div style="background:{bar_color};height:100%;width:{hp_pct*100:.1f}%;transition:width 0.3s;"></div>
            </div>
            <div style="font-size:0.85rem;color:#374151;">
              <b>HP:</b> {fighter.hp} / {fighter.max_hp} ({hp_pct*100:.0f}%)
              {f' &nbsp;|&nbsp; <b>Boosts:</b> {stages_text}' if stages_text else ''}
            </div>
            """,
            unsafe_allow_html=True,
        )


# ---------------------------------------------------------------------------
# Main App
# ---------------------------------------------------------------------------

type_chart, pokedex = load_data()
all_names = sorted([sp.name for sp in pokedex.values()])
all_gens = sorted({sp.generation for sp in pokedex.values()})

st.title("⚡ Pokémon 1v1 Battle Arena & Probability Simulator")
st.caption(
    f"Powered by your CSV data ({len(pokedex):,} Pokémon, {len(type_chart)} types) • "
    "Includes Burn / Paralysis / Poison mechanics, live Monte Carlo odds, and Round-Robin tournaments."
)

tab_battle, tab_sim, tab_tourney = st.tabs([
    "🎮 1v1 Interactive Battle",
    "📊 Monte Carlo Win/Loss Odds",
    "🏆 Round-Robin Tournament",
])


# ===========================================================================
# TAB 1: INTERACTIVE 1v1 BATTLE WITH LIVE WIN PROBABILITY CHART
# ===========================================================================
with tab_battle:
    c1, c2, c3 = st.columns([2, 2, 1])
    with c1:
        p1_choice = st.selectbox("Your Pokémon", all_names, index=all_names.index("Charizard") if "Charizard" in all_names else 0, key="b_p1")
    with c2:
        p2_choice = st.selectbox("Opponent Pokémon", all_names, index=all_names.index("Venusaur") if "Venusaur" in all_names else 1, key="b_p2")
    with c3:
        st.write("")
        st.write("")
        start_clicked = st.button("Start / Reset Battle", type="primary", use_container_width=True)

    if start_clicked or "battle_player" not in st.session_state:
        p_fighter = sim.Fighter(pokedex[p1_choice.lower()])
        c_fighter = sim.Fighter(pokedex[p2_choice.lower()])
        init_odds = sim.simulate_matchup(p_fighter, c_fighter, type_chart, n_sims=400)
        st.session_state.battle_player = p_fighter
        st.session_state.battle_cpu = c_fighter
        st.session_state.battle_turn = 0
        st.session_state.battle_log = [f"Battle started: {p_fighter.name} vs {c_fighter.name}!"]
        st.session_state.win_prob_history = [float(init_odds["p1_win_prob"])]

    player: sim.Fighter = st.session_state.battle_player
    cpu: sim.Fighter = st.session_state.battle_cpu

    arena_l, arena_r = st.columns(2)
    with arena_l:
        with st.container(border=True):
            render_fighter_card(player, "YOU")
    with arena_r:
        with st.container(border=True):
            render_fighter_card(cpu, "CPU")

    # Live win probability banner
    curr_prob = st.session_state.win_prob_history[-1]
    st.progress(max(0.0, min(1.0, curr_prob / 100.0)), text=f"Live Win Probability: {player.name} {curr_prob:.1f}%  vs  {cpu.name} {100 - curr_prob:.1f}%")

    # Move buttons
    if player.alive and cpu.alive:
        st.subheader("Choose Your Move")
        m_cols = st.columns(4)
        for idx, mv in enumerate(player.moves):
            with m_cols[idx]:
                if mv.category == "status":
                    meta = f"STATUS • Acc {int(mv.accuracy*100)}%"
                else:
                    eff = sim.get_type_effectiveness(mv.move_type, cpu.types, type_chart)
                    meta = f"{mv.move_type.upper()} • BP {mv.power} • {eff:g}x"
                if st.button(f"{mv.name}\n({meta})", key=f"mv_{idx}", use_container_width=True):
                    rng = random.Random()
                    cpu_mv = sim.choose_ai_move(cpu, player, type_chart, rng)
                    st.session_state.battle_turn += 1
                    events = sim.run_turn(player, mv, cpu, cpu_mv, type_chart, rng)
                    st.session_state.battle_log.append(f"--- Turn {st.session_state.battle_turn} ---")
                    st.session_state.battle_log.extend(events)

                    if not player.alive:
                        st.session_state.win_prob_history.append(0.0)
                        st.session_state.battle_log.append(f"💀 {player.name} fainted! {cpu.name} wins!")
                    elif not cpu.alive:
                        st.session_state.win_prob_history.append(100.0)
                        st.session_state.battle_log.append(f"🏆 {cpu.name} fainted! {player.name} wins!")
                    else:
                        new_odds = sim.simulate_matchup(player, cpu, type_chart, n_sims=400)
                        st.session_state.win_prob_history.append(float(new_odds["p1_win_prob"]))
                    st.rerun()
    else:
        if player.alive:
            st.success(f"🏆 Victory! {player.name} won in {st.session_state.battle_turn} turns.")
        else:
            st.error(f"💀 Defeat! {cpu.name} won in {st.session_state.battle_turn} turns.")

    # Bottom row: Win Probability Chart + Battle Log
    bot_l, bot_r = st.columns([1.2, 1])
    with bot_l:
        st.subheader("Live Win-Probability Tracker")
        hist = st.session_state.win_prob_history
        fig, ax = plt.subplots(figsize=(6, 3), dpi=120)
        ax.plot(range(len(hist)), hist, marker="o", linewidth=2.2, color="#2563EB")
        ax.axhline(50, color="#9CA3AF", linestyle="--", linewidth=1)
        ax.fill_between(range(len(hist)), hist, 50, alpha=0.12, color="#2563EB")
        ax.set_ylim(-5, 105)
        ax.set_xlabel("Turn")
        ax.set_ylabel(f"{player.name} Win %")
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        st.pyplot(fig)
        plt.close(fig)
    with bot_r:
        st.subheader("Battle Log")
        st.text_area(
            "Events",
            value="\n".join(reversed(st.session_state.battle_log)),
            height=240,
            label_visibility="collapsed",
        )


# ===========================================================================
# TAB 2: MONTE CARLO WIN/LOSS SIMULATOR
# ===========================================================================
with tab_sim:
    sc1, sc2, sc3, sc4 = st.columns([2, 2, 1, 1])
    with sc1:
        s_p1 = st.selectbox("Fighter 1", all_names, index=all_names.index("Mewtwo") if "Mewtwo" in all_names else 0, key="s_p1")
    with sc2:
        s_p2 = st.selectbox("Fighter 2", all_names, index=all_names.index("Rayquaza") if "Rayquaza" in all_names else 1, key="s_p2")
    with sc3:
        sim_level = st.number_input("Level", min_value=1, max_value=100, value=50)
    with sc4:
        sim_runs = st.selectbox("Simulations", [500, 1000, 2500, 5000, 10000], index=2)

    if st.button("Run Monte Carlo Simulation", type="primary"):
        f1 = sim.Fighter(pokedex[s_p1.lower()], level=int(sim_level))
        f2 = sim.Fighter(pokedex[s_p2.lower()], level=int(sim_level))
        res = sim.simulate_matchup(f1, f2, type_chart, n_sims=int(sim_runs), return_turn_dist=True)

        m1, m2, m3, m4 = st.columns(4)
        m1.metric(f"{f1.name} Win %", f"{res['p1_win_prob']:.1f}%", f"±{res['ci95_pct']:.1f}% (95% CI)")
        m2.metric(f"{f2.name} Win %", f"{res['p2_win_prob']:.1f}%")
        m3.metric("Avg Battle Length", f"{res['avg_turns']:.2f} turns")
        m4.metric("Status Inflicted", f"{res['status_rate_pct']:.1f}% of battles")

        ch1, ch2 = st.columns(2)
        with ch1:
            fig, ax = plt.subplots(figsize=(5.5, 3.2), dpi=120)
            labels = [f1.name, f2.name]
            vals = [res["p1_win_prob"], res["p2_win_prob"]]
            colors = ["#2563EB", "#EF4444"]
            if res["draw_prob"] > 0:
                labels.append("Draw")
                vals.append(res["draw_prob"])
                colors.append("#9CA3AF")
            bars = ax.bar(labels, vals, color=colors, width=0.55)
            ax.set_ylim(0, 108)
            ax.set_ylabel("Probability (%)")
            ax.set_title(f"Win/Loss Probability ({sim_runs:,} battles)")
            for b, v in zip(bars, vals):
                ax.text(b.get_x() + b.get_width() / 2, v + 2, f"{v:.1f}%", ha="center", fontweight="bold")
            ax.spines["top"].set_visible(False)
            ax.spines["right"].set_visible(False)
            st.pyplot(fig)
            plt.close(fig)

        with ch2:
            fig, ax = plt.subplots(figsize=(5.5, 3.2), dpi=120)
            turns = res["turn_counts"]
            bins = range(min(turns), max(turns) + 2)
            ax.hist(turns, bins=bins, align="left", rwidth=0.75, color="#10B981", edgecolor="white")
            ax.set_xlabel("Turns Until KO")
            ax.set_ylabel("Number of Battles")
            ax.set_title("Battle Length Distribution")
            ax.spines["top"].set_visible(False)
            ax.spines["right"].set_visible(False)
            st.pyplot(fig)
            plt.close(fig)


# ===========================================================================
# TAB 3: ROUND-ROBIN TOURNAMENT
# ===========================================================================
with tab_tourney:
    st.markdown("Pit a pool of Pokémon against every other entrant to crown the strongest 1v1 fighter.")
    tc1, tc2, tc3, tc4 = st.columns(4)
    with tc1:
        gen_filter = st.selectbox("Generation", ["All Generations"] + all_gens)
    with tc2:
        exclude_leg = st.checkbox("Exclude Legendaries & Mythicals", value=True)
    with tc3:
        pool_size = st.slider("Top-BST Entrants", min_value=6, max_value=24, value=12)
    with tc4:
        sims_pair = st.selectbox("Sims per Matchup", [50, 100, 200, 500], index=1)

    if st.button("Run Round-Robin Tournament", type="primary"):
        pool = list(pokedex.values())
        if gen_filter != "All Generations":
            pool = [sp for sp in pool if sp.generation == gen_filter]
        if exclude_leg:
            pool = [sp for sp in pool if not (sp.is_legendary or sp.is_mythical)]
        # Deduplicate Mega/alternate clutter if desired, keep highest BST top K
        pool.sort(key=lambda s: s.base_stat_total, reverse=True)
        entrants = pool[:pool_size]

        total_battles = (len(entrants) * (len(entrants) - 1) // 2) * sims_pair
        with st.spinner(f"Simulating {total_battles:,} battles across {len(entrants)} Pokémon..."):
            board, matrix = sim.run_round_robin(entrants, type_chart, sims_per_pair=int(sims_pair))

        df_board = pd.DataFrame(board)[[
            "Rank", "Name", "Types", "BST", "Overall Win %",
            "Winning Matchups", "Losing Matchups", "Best Matchup", "Worst Matchup"
        ]]
        st.dataframe(df_board, use_container_width=True, hide_index=True)

        csv_bytes = df_board.to_csv(index=False).encode("utf-8")
        st.download_button("Download Rankings CSV", csv_bytes, "tournament_rankings.csv", "text/csv")

        # Matchup Heatmap (ordered by rank)
        ordered_names = [row["Name"] for row in board]
        heat_data = [[matrix[r][c] for c in ordered_names] for r in ordered_names]
        fig, ax = plt.subplots(figsize=(8.5, 6.5), dpi=130)
        im = ax.imshow(heat_data, cmap="RdYlGn", vmin=0, vmax=100)
        ax.set_xticks(range(len(ordered_names)))
        ax.set_yticks(range(len(ordered_names)))
        ax.set_xticklabels(ordered_names, rotation=45, ha="right", fontsize=8)
        ax.set_yticklabels(ordered_names, fontsize=8)
        ax.set_title("Head-to-Head Win Rate Heatmap (Row vs. Column %)")
        fig.colorbar(im, ax=ax, label="Row Fighter Win %")
        st.pyplot(fig)
        plt.close(fig)
