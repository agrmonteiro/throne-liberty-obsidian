"""
Decodificador unificado dos 3 pacotes de login do Throne and Liberty:
  - 0x12347f79: Personagem + Inventário (634+ itens/artefatos) + 278+ Runas + 12 Conjuntos de Skills + Conjuntos de Núcleos
  - 0x1234683a: 10 Conjuntos de Equipamento + Atributos (59 pts) + 6 Artefatos + Todos os Sockets de Runas
  - 0x12341e6b: 6 Conjuntos de Maestria de Armas (10 armas × NodeNumber -> nível 1..10)
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
STAT_REF_PATH = HERE.parent / "src" / "data" / "characterStatReference.json"
EQUIP_CAT_PATH = HERE.parent / "src" / "data" / "equipmentCatalog.json"
TRAIT_UID_PATH = HERE.parent / "src" / "data" / "traitUidMap.json"

STAT_SYMBOL_BY_ID = {}
if STAT_REF_PATH.is_file():
    try:
        for sid, row in json.loads(STAT_REF_PATH.read_text(encoding="utf-8")).get("stats", {}).items():
            if row.get("symbol"):
                STAT_SYMBOL_BY_ID[int(sid)] = row["symbol"]
    except Exception:
        pass

TRAIT_ID_BY_NUM = {}
if TRAIT_UID_PATH.is_file():
    try:
        TRAIT_ID_BY_NUM = {int(k): v for k, v in json.loads(TRAIT_UID_PATH.read_text(encoding="utf-8")).items()}
    except Exception:
        pass

EQUIP_UIDS = set()
if EQUIP_CAT_PATH.is_file():
    try:
        for row in json.loads(EQUIP_CAT_PATH.read_text(encoding="utf-8")).get("items", []):
            if isinstance(row.get("uid"), int):
                EQUIP_UIDS.add(row["uid"])
    except Exception:
        pass

# Mapa oficial dos campos de slot em 0x1234683a -> slotKey do app
PRESET_EQUIP_FIELDS = {
    7: "weaponOff",
    8: "weaponMain",
    9: "head",
    10: "cloak",
    11: "chest",
    12: "legs",
    13: "hands",
    14: "feet",
    15: "necklace",
    16: "bracelet",
    17: "ring1",
    18: "ring2",
    19: "belt",
    30: "earring",
    32: "brooch",
}

# Mapa oficial dos 6 slots de Artefato em 0x1234683a (4 pedras comuns + Solar + Lunar)
PRESET_ARTIFACT_FIELDS = {
    24: "art1",
    25: "art2",
    26: "art3",
    27: "art4",
    28: "solar",
    29: "lunar",
}

# Mapa oficial de slotId (raw >> 1) nos sockets de runa de 0x1234683a[31] -> slotKey do app
RUNE_SLOT_KEY = {
    0: "weaponOff",
    1: "weaponMain",
    2: "head",
    3: "cloak",
    4: "chest",
    5: "legs",
    6: "hands",
    7: "feet",
    8: "necklace",
    10: "bracelet",
    11: "ring1",
    12: "ring2",
    13: "belt",
    14: "earring",
}

RUNE_COLOR_BY_RAW = {
    0: "Attack",
    2: "Defense",
    4: "Assist",
}


def safe_pb(decoder, raw):
    try:
        return decoder.protobuf(bytes(raw))
    except Exception:
        return {}


def decode_login_7f79(decoder, body):
    """Decodifica 0x12347f79: personagem, mapa instanceId->uid, runas, conjuntos de skill e núcleos."""
    top = safe_pb(decoder, body)
    if not top:
        return None

    player_name = ""
    if 2 in top and top[2] and isinstance(top[2][0], (bytes, bytearray)):
        player_name = bytes(top[2][0]).decode("utf-8", "ignore").strip()

    # 1. Mapa instanceId (64-bit) -> itemUid + detalhes (Traits, 4º Trait Heroico, Rolls Heroicos, Item Level)
    instance_to_uid = {}
    owned_uids = set()
    item_details = {}
    for fk in (35, 37, 39):
        for raw_it in top.get(fk, []):
            if not isinstance(raw_it, (bytes, bytearray)):
                continue
            sub = safe_pb(decoder, raw_it)
            if 1 in sub and 2 in sub and isinstance(sub[1][0], int) and isinstance(sub[2][0], int):
                uid = sub[1][0] >> 1
                iid = sub[2][0]
                if iid > 10**14 and uid > 0:
                    instance_to_uid[str(iid)] = uid
                if uid in EQUIP_UIDS:
                    owned_uids.add(uid)
                    # Extrai Traits (field 18)
                    traits = []
                    unique_trait = None
                    for raw_t in sub.get(18, []):
                        if not isinstance(raw_t, (bytes, bytearray)):
                            continue
                        tp = safe_pb(decoder, raw_t)
                        tnum = (tp[1][0] >> 1) if 1 in tp and isinstance(tp[1][0], int) else 0
                        tlvl = (tp[2][0] >> 1) if 2 in tp and isinstance(tp[2][0], int) else 1
                        is_uniq = bool(3 in tp and tp[3] and tp[3][0] == 1)
                        tid = TRAIT_ID_BY_NUM.get(tnum)
                        if tid:
                            if is_uniq:
                                unique_trait = tid
                            elif tid not in traits:
                                traits.append(tid)
                    # Extrai Rolls Heroicos / Atributos Variáveis (field 22)
                    extra_syms = []
                    for raw_r in sub.get(22, []):
                        if not isinstance(raw_r, (bytes, bytearray)):
                            continue
                        rp = safe_pb(decoder, raw_r)
                        sid = (rp[1][0] >> 1) if 1 in rp and isinstance(rp[1][0], int) else 0
                        sym = STAT_SYMBOL_BY_ID.get(sid)
                        if sym:
                            extra_syms.append(sym)
                    item_lvl = (sub[26][0] >> 1) if 26 in sub and isinstance(sub[26][0], int) else None
                    # Prioriza peça equipada (fk==35) ou peça com mais traits/rolls caso haja duplicata
                    prev = item_details.get(str(uid))
                    score = (100 if fk == 35 else 0) + len(traits) * 10 + (15 if unique_trait else 0) + len(extra_syms) * 10
                    if not prev or score > prev.get("_score", -1):
                        item_details[str(uid)] = {
                            "uid": uid,
                            "itemLevel": item_lvl,
                            "traits": traits,
                            "uniqueTrait": unique_trait,
                            "extraStatSymbols": extra_syms,
                            "_score": score,
                        }
    for d in item_details.values():
        d.pop("_score", None)

    # 2. Runas do Livro Rúnico (field 152): instanceId -> { level, statSymbol, seed }
    runes_by_id = {}
    for raw_r in top.get(152, []):
        if not isinstance(raw_r, (bytes, bytearray)):
            continue
        sub = safe_pb(decoder, raw_r)
        if 1 not in sub or not isinstance(sub[1][0], int):
            continue
        rid = str(sub[1][0])
        lvl = (sub[2][0] >> 1) if (2 in sub and isinstance(sub[2][0], int)) else 1
        stat_sym = None
        seed = 1
        for stat_fk in (3, 4):
            if stat_fk in sub and sub[stat_fk] and isinstance(sub[stat_fk][0], (bytes, bytearray)):
                f_stat = safe_pb(decoder, sub[stat_fk][0])
                if 1 in f_stat and f_stat[1] and isinstance(f_stat[1][0], (bytes, bytearray)):
                    f1 = safe_pb(decoder, f_stat[1][0])
                    if 1 in f1 and isinstance(f1[1][0], int):
                        sid = f1[1][0] >> 1
                        stat_sym = STAT_SYMBOL_BY_ID.get(sid)
                    if 2 in f1 and isinstance(f1[2][0], int):
                        seed = max(1, f1[2][0] >> 1)
                    if stat_sym:
                        break
        runes_by_id[rid] = {"level": lvl, "statSymbol": stat_sym, "seed": seed}

    # 3. Conjuntos de Habilidades (field 17)
    skill_sets = []
    for raw_sk in top.get(17, []):
        if not isinstance(raw_sk, (bytes, bytearray)):
            continue
        sub = safe_pb(decoder, raw_sk)
        sid = sub[1][0] if 1 in sub and isinstance(sub[1][0], int) else 0
        nm = bytes(sub[2][0]).decode("utf-8", "ignore").strip() if 2 in sub and isinstance(sub[2][0], (bytes, bytearray)) else ""
        if nm or sid:
            skill_sets.append({"id": sid, "name": nm or f"Skills {sid}"})

    # 4. Conjuntos de Núcleos de Habilidade (field 181 -> key 3)
    skill_core_sets = []
    if 181 in top and top[181] and isinstance(top[181][0], (bytes, bytearray)):
        s181 = safe_pb(decoder, top[181][0])
        for raw_c in s181.get(3, []):
            if not isinstance(raw_c, (bytes, bytearray)):
                continue
            sc = safe_pb(decoder, raw_c)
            cid = sc[1][0] if 1 in sc and isinstance(sc[1][0], int) else 0
            nm = bytes(sc[2][0]).decode("utf-8", "ignore").strip() if 2 in sc and isinstance(sc[2][0], (bytes, bytearray)) else ""
            w_uid = (sc[3][0] >> 1) if 3 in sc and isinstance(sc[3][0], int) else None
            a_uid = (sc[4][0] >> 1) if 4 in sc and isinstance(sc[4][0], int) else None
            x_uid = (sc[5][0] >> 1) if 5 in sc and isinstance(sc[5][0], int) else None
            if nm or cid:
                skill_core_sets.append({
                    "id": cid,
                    "name": nm or f"Núcleos {cid}",
                    "weaponCoreUid": w_uid,
                    "armorCoreUid": a_uid,
                    "accessoryCoreUid": x_uid,
                })

    return {
        "playerName": player_name,
        "ownedUids": sorted(owned_uids),
        "itemDetails": item_details,
        "instanceToUid": instance_to_uid,
        "runesById": runes_by_id,
        "skillSets": skill_sets,
        "skillCoreSets": skill_core_sets,
    }


def decode_presets_683a(decoder, body):
    """Decodifica 0x1234683a: 10 conjuntos de Equipamento + Pontos de Atributo + 6 Artefatos + Sockets de Runas."""
    top = safe_pb(decoder, body)
    if not top:
        return None
    active_idx = top[1][0] if 1 in top and isinstance(top[1][0], int) else 0
    presets = []
    for idx, raw_pr in enumerate(top.get(2, [])):
        if not isinstance(raw_pr, (bytes, bytearray)):
            continue
        pr = safe_pb(decoder, raw_pr)
        nm = ""
        if 2 in pr and pr[2] and isinstance(pr[2][0], (bytes, bytearray)):
            nm = bytes(pr[2][0]).decode("utf-8", "ignore").strip()

        # Pontos investidos nos atributos (fields 3, 4, 5, 6, 20 -> STR, DEX, WIS, PER, CON)
        attr_pts = {
            "STR": (pr[3][0] >> 1) if 3 in pr and isinstance(pr[3][0], int) else 0,
            "DEX": (pr[4][0] >> 1) if 4 in pr and isinstance(pr[4][0], int) else 0,
            "WIS": (pr[5][0] >> 1) if 5 in pr and isinstance(pr[5][0], int) else 0,
            "PER": (pr[6][0] >> 1) if 6 in pr and isinstance(pr[6][0], int) else 0,
            "CON": (pr[20][0] >> 1) if 20 in pr and isinstance(pr[20][0], int) else 0,
        }

        equip_instances = {}
        for fk, skey in PRESET_EQUIP_FIELDS.items():
            if fk in pr and pr[fk] and isinstance(pr[fk][0], (bytes, bytearray)):
                sub = safe_pb(decoder, pr[fk][0])
                if 1 in sub and isinstance(sub[1][0], int):
                    equip_instances[skey] = str(sub[1][0])

        artifact_instances = {}
        for fk, skey in PRESET_ARTIFACT_FIELDS.items():
            if fk in pr and pr[fk] and isinstance(pr[fk][0], (bytes, bytearray)):
                sub = safe_pb(decoder, pr[fk][0])
                if 1 in sub and isinstance(sub[1][0], int):
                    artifact_instances[skey] = str(sub[1][0])

        rune_sockets = []
        for raw_rs in pr.get(31, []):
            if not isinstance(raw_rs, (bytes, bytearray)):
                continue
            rs = safe_pb(decoder, raw_rs)
            raw_slot = rs[1][0] if 1 in rs and isinstance(rs[1][0], int) else 0
            slot_key = RUNE_SLOT_KEY.get(raw_slot >> 1)
            if not slot_key:
                continue
            sock_idx = rs[2][0] if 2 in rs and isinstance(rs[2][0], int) else 1
            raw_color = rs[3][0] if 3 in rs and isinstance(rs[3][0], int) else 0
            color = RUNE_COLOR_BY_RAW.get(raw_color, "Attack")
            inst_id = None
            if 4 in rs and rs[4] and isinstance(rs[4][0], (bytes, bytearray)):
                sub4 = safe_pb(decoder, rs[4][0])
                if 1 in sub4 and isinstance(sub4[1][0], int):
                    inst_id = str(sub4[1][0])
            rune_sockets.append({
                "slotKey": slot_key,
                "socket": sock_idx,
                "color": color,
                "instanceId": inst_id,
            })

        presets.append({
            "index": idx,
            "name": nm or f"Preset {idx + 1}",
            "attrPoints": attr_pts,
            "equipInstances": equip_instances,
            "artifactInstances": artifact_instances,
            "runeSockets": rune_sockets,
        })
    return {"activeIndex": active_idx, "presets": presets} if presets else None


def resolve_build_presets(login_data, presets_683a):
    """Cruza os IDs 64-bit de 0x1234683a com o dicionário de 0x12347f79 para gerar builds, artefatos e runas prontas."""
    inst_to_uid = (login_data or {}).get("instanceToUid", {})
    runes_by_id = (login_data or {}).get("runesById", {})
    out = []
    for pr in (presets_683a or {}).get("presets", []):
        equipped_slots = {}
        for skey, iid in pr.get("equipInstances", {}).items():
            uid = inst_to_uid.get(iid)
            if uid and uid in EQUIP_UIDS:
                equipped_slots[skey] = uid

        artifact_slots = {}
        for skey, iid in pr.get("artifactInstances", {}).items():
            uid = inst_to_uid.get(iid)
            if uid:
                artifact_slots[skey] = uid

        rune_slots = {}
        for rs in pr.get("runeSockets", []):
            skey = rs["slotKey"]
            rinfo = runes_by_id.get(rs["instanceId"]) if rs.get("instanceId") else None
            rune_slots.setdefault(skey, []).append({
                "color": rs["color"],
                "statSymbol": (rinfo or {}).get("statSymbol") or "",
                "level": (rinfo or {}).get("level") or 80,
                "instanceId": rs.get("instanceId"),
            })

        out.append({
            "index": pr["index"],
            "name": pr["name"],
            "attrPoints": pr["attrPoints"],
            "equippedSlots": equipped_slots,
            "artifactSlots": artifact_slots,
            "runeSlots": rune_slots,
        })
    return out
