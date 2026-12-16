#!/usr/bin/env python3
"""
Gera src/data/runeCatalog.json 100% a partir do datamine oficial:
TLRuneInfo.json + TLRuneSynergy.json + TLItemRandomStatGroup.json
+ TLStatsItemBaseValue.json + characterStatReference.json (zero hardcode).
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_parser = argparse.ArgumentParser(add_help=False)
_parser.add_argument("--build", default="27200585")
_args, _ = _parser.parse_known_args()
PROPS = ROOT / "tools" / "unreal" / "exports" / _args.build / "skill-data" / "properties"
STAT_REF = ROOT / "src" / "data" / "characterStatReference.json"
OUT_PATH = ROOT / "src" / "data" / "runeCatalog.json"

# Símbolo oficial -> (coluna em TLStatsItemBaseValue, escala, statKey no app, escopo?)
STAT_MAP = {
    "kSTR": ("str", 1, "attrSTR", None),
    "kDEX": ("dex", 1, "attrDEX", None),
    "kINT": ("Int", 1, "attrWIS", None),
    "kPER": ("per", 1, "attrPER", None),
    "kCON": ("con", 1, "attrCON", None),
    "kBonusAttackPowerMainHand": ("bonus_attack_power_main_hand", 1, "baseDmgBoth", None),
    "kAttackPowerMainHand": ("attack_power_main_hand", 1, "maxWeaponDmg", None),
    "kAttackSpeedModifier": ("attack_speed_modifier", 0.01, "attackSpeedPct", None),
    "kSkillCooldownModifier": ("skill_cooldown_modifier", 0.01, "cdrPct", None),
    "kSkillPowerAmplification": ("skill_power_amplification", 0.1, "skillDmgBoost", None),
    "kDamageReductionPenetration": ("damage_reduction_penetration", 1, "bonusDmg", None),
    "kCriticalDamageDealtModifier": ("critical_damage_dealt_modifier", 0.01, "critDmgPct", None),
    "kDoubleDamageDealtModifier": ("double_damage_dealt_modifier", 0.01, "heavyAttackDmgComp", None),
    "kAllCriticalAttack": ("all_critical_attack", 0.1, "critHitChance", None),
    "kMeleeCriticalAttack": ("melee_critical_attack", 0.1, "critHitChance", "melee"),
    "kRangeCriticalAttack": ("range_critical_attack", 0.1, "critHitChance", "ranged"),
    "kMagicCriticalAttack": ("magic_critical_attack", 0.1, "critHitChance", "magic"),
    "kBossAllCriticalAttack": ("boss_all_critical_attack", 0.1, "bossCritChance", None),
    "kBossMeleeCriticalAttack": ("boss_melee_critical_attack", 0.1, "bossCritChance", "melee"),
    "kBossRangeCriticalAttack": ("boss_range_critical_attack", 0.1, "bossCritChance", "ranged"),
    "kBossMagicCriticalAttack": ("boss_magic_critical_attack", 0.1, "bossCritChance", "magic"),
    "kAllDoubleAttack": ("all_double_attack", 0.1, "heavyAttackChance", None),
    "kMeleeDoubleAttack": ("melee_double_attack", 0.1, "heavyAttackChance", "melee"),
    "kRangeDoubleAttack": ("range_double_attack", 0.1, "heavyAttackChance", "ranged"),
    "kMagicDoubleAttack": ("magic_double_attack", 0.1, "heavyAttackChance", "magic"),
    "kBossAllDoubleAttack": ("boss_all_double_attack", 0.1, "bossHeavyChance", None),
    "kBossMeleeDoubleAttack": ("boss_melee_double_attack", 0.1, "bossHeavyChance", "melee"),
    "kBossRangeDoubleAttack": ("boss_range_double_attack", 0.1, "bossHeavyChance", "ranged"),
    "kBossMagicDoubleAttack": ("boss_magic_double_attack", 0.1, "bossHeavyChance", "magic"),
    "kAllSpeciesDamageAmplification": ("all_species_damage_amplification", 0.1, "speciesDmgBoost", None),
    "kHpMax": ("hp_max", 1, "maxHealth", None),
    "kDamageReduction": ("damage_reduction", 1, "damageReduction", None),
    "kSkillPowerResistance": ("skill_power_resistance", 0.1, "skillDamageResist", None),
    "kAllEvasion": ("all_evasion", 0.1, "allEvasion", None),
    "kMeleeEvasion": ("melee_evasion", 0.1, "meleeEvasion", None),
    "kRangeEvasion": ("range_evasion", 0.1, "rangedEvasion", None),
    "kMagicEvasion": ("magic_evasion", 0.1, "magicEvasion", None),
    "kAllCriticalDefense": ("all_critical_defense", 0.1, "allEndurance", None),
    "kMeleeCriticalDefense": ("melee_critical_defense", 0.1, "meleeEndurance", None),
    "kRangeCriticalDefense": ("range_critical_defense", 0.1, "rangedEndurance", None),
    "kMagicCriticalDefense": ("magic_critical_defense", 0.1, "magicEndurance", None),
    "kAllDoubleDefense": ("all_double_defense", 0.1, "heavyEvasion", None),
    "kMeleeDoubleDefense": ("melee_double_defense", 0.1, "heavyEvasion", None),
    "kRangeDoubleDefense": ("range_double_defense", 0.1, "heavyEvasion", None),
    "kMagicDoubleDefense": ("magic_double_defense", 0.1, "heavyEvasion", None),
}

def load_rows(path: Path):
    d = json.loads(path.read_text(encoding="utf-8"))
    return d[0]["Rows"] if isinstance(d, list) else d["Rows"]

def lookup_seed(bv_rows, table_id, seed):
    t = bv_rows.get(table_id)
    if not t:
        return None
    for row in t.get("Stats", []):
        if row.get("seed") == seed:
            return row
    return None

def camel_to_snake(sym: str) -> str:
    s = sym[1:] if sym.startswith("k") else sym
    out = []
    for i, ch in enumerate(s):
        if ch.isupper() and i > 0 and (not s[i-1].isupper()):
            out.append("_")
        out.append(ch.lower())
    return "".join(out)

def main():
    rune_info = load_rows(PROPS / "TLRuneInfo.json")
    rune_syn = load_rows(PROPS / "TLRuneSynergy.json")
    rsg_rows = load_rows(PROPS / "TLItemRandomStatGroup.json")
    bv_rows = load_rows(PROPS / "TLStatsItemBaseValue.json")
    stat_ref_raw = json.loads(STAT_REF.read_text(encoding="utf-8"))
    stat_pt = {}
    stat_pct = {}
    for _id, s in stat_ref_raw.get("stats", {}).items():
        sym = s.get("symbol")
        if sym:
            stat_pt[sym] = s.get("namePt") or s.get("nameEn") or sym
            stat_pct[sym] = "%" in (s.get("format") or "")

    # 1. Opções oficiais de Runas por (categoria, cor/tipo)
    # Ex.: Weapon -> Attack -> lista de stats possíveis com base + perLevel
    options_by_cat = {}
    for row_key, info in rune_info.items():
        cat = info.get("RuneTargetCategory", "").split("::")[-1]
        rtype = info.get("RuneType", "").split("::")[-1]
        if not cat or not rtype or rtype == "None":
            continue
        grp_name = (info.get("PositiveRandomStatGroup") or {}).get("RowName", "None")
        if not grp_name or grp_name == "None" or grp_name not in rsg_rows:
            continue
        grp = rsg_rows[grp_name]
        base_id = grp.get("BaseValueId", "None")
        ench_id = grp.get("EnchantValueId", "None")

        cat_dict = options_by_cat.setdefault(cat, {})
        type_list = cat_dict.setdefault(rtype, [])
        seen_syms = {x["symbol"] for x in type_list}

        for cand in grp.get("RandomStatCandidates", []):
            sym = cand.get("ItemStatType", "").split("::")[-1]
            if not sym or sym == "None" or sym in seen_syms:
                continue
            seed = cand.get("BaseSeed", 1)
            b_row = lookup_seed(bv_rows, base_id, seed)
            e_row = lookup_seed(bv_rows, ench_id, seed)
            if not b_row:
                continue

            if sym in STAT_MAP:
                col, scale, app_key, scope = STAT_MAP[sym]
            else:
                col = camel_to_snake(sym)
                scale = 0.01 if stat_pct.get(sym) else 0.1
                app_key = None
                scope = None

            b_raw = b_row.get(col, 0) or 0
            e_raw = (e_row.get(col, 0) or 0) if e_row else 0
            if b_raw == 0 and e_raw == 0:
                continue

            seen_syms.add(sym)
            type_list.append({
                "symbol": sym,
                "labelPt": stat_pt.get(sym, sym),
                "isPct": stat_pct.get(sym, False),
                "appKey": app_key,
                "scope": scope,
                "baseVal": round(b_raw * scale, 4),
                "perLevel": round(e_raw * scale, 4),
            })

    # 2. Sinergias oficiais por categoria (Weapon, Necklace, Bracelet, Ring, Belt, Earring, Head, Chest, Legs, Hands, Feet, Cloak)
    synergies_by_cat = {}
    for row_key, srow in rune_syn.items():
        if not row_key.startswith("rune_synergy_") or row_key == "rune_synergy_test":
            continue
        cat = row_key.replace("rune_synergy_", "")
        entries = []
        for syn in srow.get("RuneSynergyInfos", []):
            grade = syn.get("TargetGrade", "").split("::")[-1]
            # Mantém o grau mais alto (kAA = Épico II / Heroico; se não houver, kA)
            if grade not in ("kAA", "kAAA", "kA"):
                continue
            colors = [c.split("::")[-1] for c in syn.get("MatchTypeList", [])]
            bv_id = syn.get("SynergyStatsBaseValueId", "None")
            stats_list = []
            for st in syn.get("SynergyStats", []):
                sym = st.get("SynergyStatType", "").split("::")[-1]
                seed = st.get("SynergyStatBaseSeed", 1)
                b_row = lookup_seed(bv_rows, bv_id, seed)
                if not b_row:
                    continue
                if sym in STAT_MAP:
                    col, scale, app_key, scope = STAT_MAP[sym]
                else:
                    col = camel_to_snake(sym)
                    scale = 0.01 if stat_pct.get(sym) else 0.1
                    app_key = None
                    scope = None
                raw_v = b_row.get(col, 0) or 0
                if raw_v == 0:
                    continue
                stats_list.append({
                    "symbol": sym,
                    "labelPt": stat_pt.get(sym, sym),
                    "isPct": stat_pct.get(sym, False),
                    "appKey": app_key,
                    "scope": scope,
                    "value": round(raw_v * scale, 4),
                })
            if colors and stats_list:
                entries.append({
                    "grade": grade,
                    "colors": colors,
                    "stats": stats_list,
                })
        # Deduplica mantendo kAA/kAAA preferencialmente para cada combinação de cores
        by_combo = {}
        for e in entries:
            ck = "+".join(e["colors"])
            prev = by_combo.get(ck)
            if not prev or (prev["grade"] == "kA" and e["grade"] in ("kAA", "kAAA")):
                by_combo[ck] = e
        synergies_by_cat[cat] = list(by_combo.values())

    out = {
        "optionsByCategory": options_by_cat,
        "synergiesByCategory": synergies_by_cat,
    }
    OUT_PATH.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    total_opts = sum(len(v) for c in options_by_cat.values() for v in c.values())
    total_syns = sum(len(v) for v in synergies_by_cat.values())
    print(f"OK: {OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB) — {len(options_by_cat)} categorias de runa ({total_opts} opções oficiais), {len(synergies_by_cat)} categorias de sinergia ({total_syns} sinergias oficiais)")


if __name__ == "__main__":
    main()
