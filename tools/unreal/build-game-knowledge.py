"""Extrai conhecimentos complementares oficiais do datamine do Throne and Liberty:
  1. src/data/equipmentSources.json   -> Onde dropa / como conseguir cada equipamento (por UID)
  2. src/data/consumablesCatalog.json -> Comidas (Culinária), Elixires e Remédios com tradução PT-BR/EN
  3. src/data/traitResonanceCatalog.json -> Ressonâncias de Trait oficiais por equipamento/grupo
"""
import argparse
import json
import re
from pathlib import Path
from collections import defaultdict

ROOT = Path(__file__).resolve().parents[2]
EXPORTS_BASE = ROOT / 'tools' / 'unreal' / 'exports'
DATA_DIR = ROOT / 'src' / 'data'


def find_export_root(build_id: str | None = None) -> tuple[Path, Path]:
    search_base = (EXPORTS_BASE / build_id) if build_id else EXPORTS_BASE
    data_root = None
    loc_root = None
    for f in sorted(search_base.rglob('TLItemEquip.json'), reverse=True):
        data_root = f.parents[2] if len(f.parents) >= 3 else f.parent
        break
    for f in sorted(search_base.rglob('pt.json'), reverse=True):
        if f.parent.name.lower() == 'localization':
            loc_root = f.parent
            break
    if not data_root or not loc_root:
        raise FileNotFoundError(f'Exports não encontrados em {search_base} (data={data_root}, loc={loc_root})')
    return data_root, loc_root


def load_rows(export_root: Path, filename: str) -> dict:
    matches = list(export_root.rglob(filename))
    if not matches:
        return {}
    raw = json.loads(matches[0].read_text(encoding='utf-8'))
    if isinstance(raw, list) and raw and isinstance(raw[0], dict) and 'Rows' in raw[0]:
        return raw[0]['Rows']
    if isinstance(raw, dict) and 'Rows' in raw:
        return raw['Rows']
    return {}


def clean_rich_text(text: str) -> str:
    if not text:
        return ''
    text = re.sub(r'<[^>]+>', '', text)
    text = text.replace('^', '')
    text = re.sub(r'\s+', ' ', text).strip()
    return text


def lookup_loc(loc_all: dict, ui_obj, fallback_ns: str = '') -> str:
    if isinstance(ui_obj, dict):
        ns = str(ui_obj.get('Namespace') or fallback_ns)
        key = str(ui_obj.get('Key') or '')
        table_id = str(ui_obj.get('TableId') or '')
        if '.' in table_id:
            t_ns = table_id.rsplit('.', 1)[-1]
            v = (loc_all.get(t_ns, {}).get(key) or '').strip()
            if v:
                return clean_rich_text(v)
        if ns and key:
            v = (loc_all.get(ns, {}).get(key) or '').strip()
            if v:
                return clean_rich_text(v)
        src = str(ui_obj.get('LocalizedString') or ui_obj.get('SourceString') or '').strip()
        if src:
            return clean_rich_text(src)
    return ''


def build_equipment_sources(export_root: Path, pt_all: dict) -> dict:
    equip_cat = json.loads((DATA_DIR / 'equipmentCatalog.json').read_text(encoding='utf-8'))
    sym_to_uid = {row['symbol']: int(row['uid']) for row in equip_cat['items'] if row.get('symbol')}
    valid_syms = set(sym_to_uid.keys())

    # 1. Nomes de NPCs em PT-BR a partir de overlayNpcReference.json (já curado/traduzido)
    npc_sym_to_name: dict[str, str] = {}
    npc_ref_path = DATA_DIR / 'overlayNpcReference.json'
    if npc_ref_path.is_file():
        npc_ref = json.loads(npc_ref_path.read_text(encoding='utf-8'))
        npcs = npc_ref.get('npcs') if isinstance(npc_ref, dict) else {}
        if isinstance(npcs, dict):
            for _id, row in npcs.items():
                if not isinstance(row, dict):
                    continue
                sym = row.get('symbol') or row.get('templateName') or ''
                name = row.get('namePt') or row.get('nameEn') or ''
                if sym and name:
                    npc_sym_to_name[str(sym)] = str(name)
    # Complemento direto de TLNpcLooks / localization
    pt_npc_loc = pt_all.get('TLNpcLooks', {})
    npc_looks = load_rows(export_root, 'TLNpcLooks.json')
    for sym, row in npc_looks.items():
        if sym in npc_sym_to_name or not isinstance(row, dict):
            continue
        name = lookup_loc(pt_all, row.get('DisplayName') or row.get('Name'), 'TLNpcLooks')
        if not name:
            name = clean_rich_text(pt_npc_loc.get(f'{sym}_Name', '') or pt_npc_loc.get(f'{sym}_DisplayName', ''))
        if name:
            npc_sym_to_name[sym] = name

    # 2. Craft (TLCraftingRecipe)
    craftable: set[str] = set()
    crafting = load_rows(export_root, 'TLCraftingRecipe.json')
    for _k, row in crafting.items():
        if not isinstance(row, dict):
            continue
        res = row.get('ResultItem')
        if res in valid_syms:
            craftable.add(res)

    # 3. ItemLotteryUnit -> quais lottery units dropam cada equipamento
    unit_to_equips: dict[str, set[str]] = defaultdict(set)
    lottery_units = load_rows(export_root, 'TLItemLotteryUnit.json')
    for unit_id, row in lottery_units.items():
        if not isinstance(row, dict):
            continue
        for entry in row.get('ItemLotteryUnitEntry') or []:
            if isinstance(entry, dict) and entry.get('item') in valid_syms:
                unit_to_equips[unit_id].add(entry['item'])

    # 4. LotteryPublicGroup / PrivateGroup -> mapeia group_id -> equips
    group_to_equips: dict[str, set[str]] = defaultdict(set)
    for group_file in ('TLItemLotteryPublicGroup.json', 'TLItemLotteryPrivateGroup.json'):
        groups = load_rows(export_root, group_file)
        for gid, row in groups.items():
            if not isinstance(row, dict):
                continue
            for v in row.values():
                if isinstance(v, list):
                    for sub in v:
                        if isinstance(sub, dict):
                            for sv in sub.values():
                                if isinstance(sv, str) and sv in unit_to_equips:
                                    group_to_equips[gid].update(unit_to_equips[sv])
                elif isinstance(v, str) and v in unit_to_equips:
                    group_to_equips[gid].update(unit_to_equips[v])
            if gid in unit_to_equips:
                group_to_equips[gid].update(unit_to_equips[gid])

    # 5. TLRewardNpcFoItem -> mapeia NPC/Boss -> equips
    equip_npcs: dict[str, set[str]] = defaultdict(set)
    npc_rewards = load_rows(export_root, 'TLRewardNpcFoItem.json')
    for npc_sym, row in npc_rewards.items():
        if not isinstance(row, dict):
            continue
        found_equips: set[str] = set()
        for field in ('public_lottery_group_id', 'private_lottery_group_id'):
            blk = row.get(field)
            if isinstance(blk, dict):
                for gid in blk.values():
                    if isinstance(gid, str) and gid != 'None':
                        found_equips.update(group_to_equips.get(gid, ()))
                        found_equips.update(unit_to_equips.get(gid, ()))
        if found_equips:
            label = npc_sym_to_name.get(npc_sym) or npc_sym
            # Ignora nomes puramente técnicos de teste
            if label.lower().startswith('test_'):
                continue
            for eq_sym in found_equips:
                equip_npcs[eq_sym].add(label)

    # 6. Pacotes / Baús (TLItemUnselectableFixedPackage / Selectable) e LotteryUnits com nome descritivo de boss/dungeon
    equip_tags: dict[str, set[str]] = defaultdict(set)
    for unit_id, syms in unit_to_equips.items():
        u = unit_id.lower()
        tag = None
        if 'worldboss' in u or 'wb_' in u or 'archboss' in u:
            tag = 'Chefe Mundial / Arquichefe'
        elif 'fieldboss' in u or 'fb_' in u:
            tag = 'Chefe de Campo'
        elif 'guildraid' in u or 'guild_raid' in u:
            tag = 'Raid de Guilda'
        elif 'partydungeon' in u or 'insdungeon' in u or 'id_' in u or 'challenge' in u or 'co_op' in u:
            tag = 'Masmorra Dimensional / Cooperativa'
        elif 'abyss' in u or 'open_dungeon' in u or 'fd_' in u:
            tag = 'Masmorra Aberta (Abismo)'
        elif 'nebula' in u:
            tag = 'Ilha de Nébula'
        elif 'raid' in u:
            tag = 'Raid'
        if tag:
            for s in syms:
                equip_tags[s].add(tag)

    # Monta mapa final por UID (compacto)
    sources_by_uid: dict[str, dict] = {}
    for sym, uid in sym_to_uid.items():
        is_craft = sym in craftable
        npcs = sorted(equip_npcs.get(sym, set()))
        # Prioriza nomes legíveis (com espaço/acentos) antes de códigos internos
        pretty_npcs = [n for n in npcs if '_' not in n][:6]
        if not pretty_npcs:
            pretty_npcs = npcs[:4]
        tags = sorted(equip_tags.get(sym, set()))
        if is_craft or pretty_npcs or tags:
            sources_by_uid[str(uid)] = {
                'craftable': is_craft,
                'sources': tags,
                'dropsFrom': pretty_npcs,
            }

    return {
        'schemaVersion': 1,
        'totalMapped': len(sources_by_uid),
        'byUid': sources_by_uid,
    }


def build_consumables(export_root: Path, pt_all: dict, en_all: dict) -> dict:
    recipes = load_rows(export_root, 'TLCookingRecipe.json')
    usable = load_rows(export_root, 'TLItemUsable.json')
    looks = load_rows(export_root, 'TLItemLooks.json')
    pt_looks = pt_all.get('TLItemLooks', {})
    en_looks = en_all.get('TLItemLooks', {})

    items = []
    seen = set()

    # 1. Receitas de Culinária (Comidas oficiais)
    for sym, row in recipes.items():
        if not isinstance(row, dict) or sym in seen:
            continue
        name_pt = lookup_loc(pt_all, row.get('RecipeName'), 'TLCookingRecipe')
        name_en = lookup_loc(en_all, row.get('RecipeName'), 'TLCookingRecipe')
        desc_pt = lookup_loc(pt_all, row.get('RecipeDescription'), 'TLCookingRecipe')
        if not name_pt and sym in looks:
            name_pt = lookup_loc(pt_all, looks[sym].get('ItemName'), 'TLItemLooks')
        if not name_pt:
            name_pt = clean_rich_text(pt_looks.get(f'{sym}_ItemName', '') or name_en or sym)
        if not name_en:
            name_en = clean_rich_text(en_looks.get(f'{sym}_ItemName', '') or name_pt)
        u_row = usable.get(sym) if isinstance(usable.get(sym), dict) else {}
        items.append({
            'symbol': sym,
            'uid': u_row.get('UID') or row.get('UID'),
            'category': 'food',
            'categoryPt': 'Comida (Culinária)',
            'namePt': name_pt,
            'nameEn': name_en,
            'descriptionPt': desc_pt or clean_rich_text(pt_looks.get(f'{sym}_ItemDesc', '')),
        })
        seen.add(sym)

    # 2. Elixires, Remédios Estelares e Poções de Buff em TLItemUsable
    for sym, row in usable.items():
        if not isinstance(row, dict) or sym in seen:
            continue
        sl = sym.lower()
        cat = None
        cat_pt = None
        if 'elixir' in sl or 'buff' in sl or 'potion_atk' in sl or 'potion_def' in sl:
            cat, cat_pt = 'elixir', 'Elixir / Buff'
        elif 'remedy' in sl or 'stellarite' in sl or 'stella' in sl:
            cat, cat_pt = 'remedy', 'Remédio / Estelarita'
        elif 'food_' in sl and 'result' in sl:
            cat, cat_pt = 'food', 'Comida'
        if not cat:
            continue
        l_row = looks.get(sym) if isinstance(looks.get(sym), dict) else {}
        name_pt = lookup_loc(pt_all, l_row.get('ItemName'), 'TLItemLooks') or clean_rich_text(pt_looks.get(f'{sym}_ItemName', ''))
        name_en = lookup_loc(en_all, l_row.get('ItemName'), 'TLItemLooks') or clean_rich_text(en_looks.get(f'{sym}_ItemName', ''))
        desc_pt = lookup_loc(pt_all, l_row.get('ItemDesc'), 'TLItemLooks') or clean_rich_text(pt_looks.get(f'{sym}_ItemDesc', ''))
        if not name_pt or name_pt.lower().startswith('test'):
            continue
        items.append({
            'symbol': sym,
            'uid': row.get('UID'),
            'category': cat,
            'categoryPt': cat_pt,
            'namePt': name_pt,
            'nameEn': name_en or name_pt,
            'descriptionPt': desc_pt,
        })
        seen.add(sym)

    items.sort(key=lambda x: (x['category'], x['namePt']))
    return {
        'schemaVersion': 1,
        'total': len(items),
        'items': items,
    }


def build_trait_resonance(export_root: Path) -> dict:
    equip_cat = json.loads((DATA_DIR / 'equipmentCatalog.json').read_text(encoding='utf-8'))
    sym_to_item = {row['symbol']: row for row in equip_cat['items'] if row.get('symbol')}

    res_rows = load_rows(export_root, 'TLItemTraitResonance.json')
    rand_groups = load_rows(export_root, 'TLItemRandomStatGroup.json')

    # Mapeia cada RandomStatGroupId -> lista de stats possíveis
    group_stats: dict[str, list[dict]] = defaultdict(list)
    for _k, row in rand_groups.items():
        if not isinstance(row, dict):
            continue
        gid = row.get('RandomStatGroupId') or row.get('GroupId') or _k
        stat_type = row.get('StatType') or row.get('TraitStat') or row.get('Stat')
        if stat_type:
            group_stats[str(gid)].append({
                'stat': str(stat_type).replace('EItemStatType::', '').replace('ETLStatType::', ''),
                'min': row.get('MinValue') or row.get('Value'),
                'max': row.get('MaxValue') or row.get('Value'),
            })

    by_slot: dict[str, dict] = defaultdict(lambda: {'itemsCount': 0, 'openGold': 0, 'sampleMaterials': [], 'resonanceGroups': set()})
    by_uid: dict[str, dict] = {}
    for sym, row in res_rows.items():
        if not isinstance(row, dict) or sym not in sym_to_item:
            continue
        item = sym_to_item[sym]
        uid = str(item['uid'])
        slot = item['slot']
        gid = str(row.get('RandomStatGroupId') or '')
        open_cost = row.get('OpenCost') if isinstance(row.get('OpenCost'), dict) else {}
        gold = int(open_cost.get('Gold') or 0)
        mats = [
            {'item': m.get('ItemId'), 'count': m.get('ItemCount')}
            for m in (open_cost.get('Materials') or [])
            if isinstance(m, dict)
        ]
        by_uid[uid] = {
            'groupId': gid,
            'openGold': gold,
            'openMaterials': mats,
            'options': group_stats.get(gid, [])[:20],
        }
        s_entry = by_slot[slot]
        s_entry['itemsCount'] += 1
        if gold and not s_entry['openGold']:
            s_entry['openGold'] = gold
        if mats and not s_entry['sampleMaterials']:
            s_entry['sampleMaterials'] = mats
        if gid:
            s_entry['resonanceGroups'].add(gid)

    summary_by_slot = {
        slot: {
            'itemsCount': v['itemsCount'],
            'openGold': v['openGold'],
            'sampleMaterials': v['sampleMaterials'],
            'groupsCount': len(v['resonanceGroups']),
        }
        for slot, v in sorted(by_slot.items())
    }
    return {
        'schemaVersion': 1,
        'totalMapped': len(by_uid),
        'bySlot': summary_by_slot,
        'byUid': by_uid,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', default=None, help='Steam buildid (ex: 27200585)')
    args = parser.parse_args()
    export_root, loc_root = find_export_root(args.build)
    print(f'[knowledge] Usando export: {export_root} | loc: {loc_root}')
    pt_all = json.loads((loc_root / 'pt.json').read_text(encoding='utf-8'))
    en_all = json.loads((loc_root / 'en.json').read_text(encoding='utf-8'))

    sources = build_equipment_sources(export_root, pt_all)
    (DATA_DIR / 'equipmentSources.json').write_text(json.dumps(sources, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'[knowledge] equipmentSources.json -> {sources["totalMapped"]} equipamentos mapeados')

    consumables = build_consumables(export_root, pt_all, en_all)
    (DATA_DIR / 'consumablesCatalog.json').write_text(json.dumps(consumables, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'[knowledge] consumablesCatalog.json -> {consumables["total"]} comidas/elixires/remédios')

    resonance = build_trait_resonance(export_root)
    (DATA_DIR / 'traitResonanceCatalog.json').write_text(json.dumps(resonance, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'[knowledge] traitResonanceCatalog.json -> {resonance["totalMapped"]} equipamentos com ressonância')


if __name__ == '__main__':
    main()
