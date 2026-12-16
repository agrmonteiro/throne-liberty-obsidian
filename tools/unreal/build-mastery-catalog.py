#!/usr/bin/env python3
"""
Gera src/data/masteryCatalog.json 100% a partir do datamine oficial
tools/unreal/exports/26231302/mastery-reference.json + characterStatReference.json
+ overlayDataminedSkills.json (zero hardcode, todas as 10 armas incluindo Manoplas).
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_parser = argparse.ArgumentParser(add_help=False)
_parser.add_argument("--build", default="27200585")
_args, _ = _parser.parse_known_args()
MASTERY_REF = ROOT / "tools" / "unreal" / "exports" / _args.build / "mastery-reference.json"
STAT_REF = ROOT / "src" / "data" / "characterStatReference.json"
SKILL_REF = ROOT / "src" / "data" / "overlayDataminedSkills.json"
OUT_PATH = ROOT / "src" / "data" / "masteryCatalog.json"

WEAPON_MAP = {
    "EWeaponCategory::kGauntlet": {"key": "Gauntlet",   "namePt": "Manoplas",   "nameEn": "Gauntlets"},
    "EWeaponCategory::kDagger":   {"key": "Dagger",     "namePt": "Adagas",     "nameEn": "Daggers"},
    "EWeaponCategory::kSword2h":  {"key": "Greatsword", "namePt": "Espadão",    "nameEn": "Greatsword"},
    "EWeaponCategory::kSword":    {"key": "Sword",      "namePt": "Espada",     "nameEn": "Sword & Shield"},
    "EWeaponCategory::kBow":      {"key": "Longbow",    "namePt": "Arco Longo", "nameEn": "Longbow"},
    "EWeaponCategory::kCrossbow": {"key": "Crossbow",   "namePt": "Besta",      "nameEn": "Crossbow"},
    "EWeaponCategory::kStaff":    {"key": "Staff",      "namePt": "Cajado",     "nameEn": "Staff"},
    "EWeaponCategory::kWand":     {"key": "Wand",       "namePt": "Varinha",    "nameEn": "Wand"},
    "EWeaponCategory::kSpear":    {"key": "Spear",      "namePt": "Lança",      "nameEn": "Spear"},
    "EWeaponCategory::kOrb":      {"key": "Orb",        "namePt": "Orbe",       "nameEn": "Orb"},
}

GRADE_TO_RING = {
    "EWeaponSPGrade::kC":  1,
    "EWeaponSPGrade::kB":  2,
    "EWeaponSPGrade::kA":  3,
    "EWeaponSPGrade::kAA": 4,
}


def main():
    ref = json.loads(MASTERY_REF.read_text(encoding="utf-8"))
    stat_ref_raw = json.loads(STAT_REF.read_text(encoding="utf-8"))
    stat_by_sym = {}
    for _id, s in stat_ref_raw.get("stats", {}).items():
        sym = s.get("symbol")
        if sym:
            stat_by_sym[sym] = {
                "multiply": s.get("multiply", 1),
                "namePt": s.get("namePt") or s.get("nameEn") or sym,
                "isPct": "%" in (s.get("format") or ""),
            }

    skills_by_id = {}
    if SKILL_REF.exists():
        sk_raw = json.loads(SKILL_REF.read_text(encoding="utf-8"))
        for k, v in (sk_raw.get("skills", sk_raw) if isinstance(sk_raw, dict) else {}).items():
            if isinstance(v, dict):
                skills_by_id[k] = v

    looks_by_node = {}
    stats_by_id = {}
    normals = []
    synergies = []
    unified = []

    for rec in ref["records"]:
        t = rec["table"]
        p = rec["payload"]
        if t == "TLTableWeaponSpecializationLooks":
            looks_by_node[p.get("NodeNumber")] = {
                "namePt": rec.get("namePt") or rec.get("nameEn") or rec["row"],
                "nameEn": rec.get("nameEn") or rec["row"],
            }
        elif t == "TLWeaponSpecializationStat":
            sid = p.get("id")
            if sid:
                entries = []
                for idx in range(1, 11):
                    st = p.get(f"stat_type{idx}", "EPcStatsType::kNone")
                    sv = p.get(f"stat_value{idx}", 0)
                    if not st or st.endswith("::kNone") or not sv:
                        continue
                    sym = st.split("::")[-1]
                    meta = stat_by_sym.get(sym, {"multiply": 1, "namePt": sym, "isPct": False})
                    val = round(sv * meta["multiply"], 4)
                    entries.append({
                        "symbol": sym,
                        "labelPt": meta["namePt"],
                        "value": val,
                        "isPct": meta["isPct"],
                    })
                stats_by_id[sid] = entries
        elif t == "TLWeaponSpecializationNodeNormal":
            normals.append(p)
        elif t == "TLWeaponSpecializationNodeSynergy":
            synergies.append(p)
        elif t == "TLWeaponSpecializationNodeUnified":
            unified.append(p)

    weapons_out = {}
    for w_enum, w_meta in WEAPON_MAP.items():
        w_key = w_meta["key"]
        w_normals = []
        for n in normals:
            if n.get("weapon_category") != w_enum:
                continue
            node_num = n["Name"]
            look = looks_by_node.get(node_num, {"namePt": n["id"], "nameEn": n["id"]})
            ring = GRADE_TO_RING.get(n.get("grade", ""), 1)
            # slotIndex 1..12 (ou 1..4 para Hero ring 4) extraído do sufixo _01.._12
            parts = n["id"].split("_")
            slot_idx = int(parts[-1]) if parts[-1].isdigit() else 1
            levels = {}
            max_lvl = 0
            for lvl in range(1, 11):
                sid = n.get(f"stat_id_{lvl}")
                if sid and sid != "None" and sid in stats_by_id:
                    levels[str(lvl)] = stats_by_id[sid]
                    max_lvl = lvl
                elif n.get(f"passive_skill_id_{lvl}") and n.get(f"passive_skill_id_{lvl}") != "None":
                    max_lvl = lvl
            if max_lvl == 0:
                max_lvl = 10
            w_normals.append({
                "nodeNumber": node_num,
                "id": n["id"],
                "namePt": look["namePt"],
                "nameEn": look["nameEn"],
                "category": n.get("category", "").split("::")[-1],
                "ring": ring,
                "slotIndex": slot_idx,
                "maxLevel": max_lvl,
                "weaponActivatedOnly": bool(n.get("weapon_activated_only", False)),
                "levels": levels,
            })

        w_normals.sort(key=lambda x: (x["ring"], x["slotIndex"]))

        w_synergies = []
        for s in synergies:
            if s.get("weapon_category") != w_enum:
                continue
            psid = s.get("passive_skill_id", "")
            sk = skills_by_id.get(psid, {})
            w_synergies.append({
                "nodeNumber": s["Name"],
                "id": s["id"],
                "category": s.get("category", "").split("::")[-1],
                "ring": GRADE_TO_RING.get(s.get("grade", ""), 1),
                "passiveSkillId": psid,
                "namePt": sk.get("namePt") or sk.get("name") or s["id"],
                "nameEn": sk.get("nameEn") or s["id"],
            })
        w_synergies.sort(key=lambda x: (x["ring"], x["nodeNumber"]))

        weapons_out[w_key] = {
            **w_meta,
            "nodes": w_normals,
            "synergies": w_synergies,
        }

    unified_out = []
    for u in unified:
        psid = u.get("passive_skill_id", "")
        sk = skills_by_id.get(psid, {})
        unified_out.append({
            "nodeNumber": u["Name"],
            "id": u["id"],
            "grade": u.get("grade", "").split("::")[-1],
            "requiredLevel": u.get("required_level", 0),
            "passiveSkillId": psid,
            "namePt": sk.get("namePt") or sk.get("name") or u["id"],
        })
    unified_out.sort(key=lambda x: x["requiredLevel"])

    out = {
        "build": ref.get("build"),
        "weapons": weapons_out,
        "unified": unified_out,
    }
    OUT_PATH.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"OK: {OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB) — {len(weapons_out)} armas, {sum(len(w['nodes']) for w in weapons_out.values())} nós normais, {sum(len(w['synergies']) for w in weapons_out.values())} sinergias, {len(unified_out)} maestrias gerais")


if __name__ == "__main__":
    main()
