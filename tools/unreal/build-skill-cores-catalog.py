"""Gera o catálogo local de Núcleos de Habilidade (Skill Cores) a partir dos exports do cliente TL.

Produz `src/data/skillCoresCatalog.json` com todos os núcleos de Arma, Armadura e Acessório
em PT-BR e EN, prontos para exibição e busca nas builds e no simulador.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

WEAPON_PREFIX_MAP = {
    'Perk_gauntlet': 'Gauntlet',
    'Perk_dagger':   'Dagger',
    'Perk_sword':    'Sword',
    'Perk_sword2h':  'Sword2h',
    'Perk_bow':      'Bow',
    'Perk_crossbow': 'Crossbow',
    'Perk_staff':    'Staff',
    'Perk_wand':     'Wand',
    'Perk_spear':    'Spear',
    'Perk_orb':      'Orb',
}

# Núcleos recentes (pós-build 26231302) confirmados no meta PvE / Discord Tier2
EXTRA_KNOWN_CORES = [
    {
        'id': 'core_armor_bloodthirsty_claws',
        'slot': 'armor',
        'namePt': 'Garras Sanguinárias',
        'nameEn': 'Bloodthirsty Claws',
        'note': 'Acelera de ~50s para 35s o ramp até 100 stacks de Sangue Fresco (Manoplas)',
    },
    {
        'id': 'core_gear_laceration_boost',
        'slot': 'gear',
        'namePt': 'Aumento de Laceração',
        'nameEn': 'Laceration Boost',
        'note': 'Acelera ainda mais o acúmulo de Sangue Fresco — ideal com Garras Sanguinárias em lutas <= 60s',
    },
]


def clean_core_name(text: str) -> str:
    for pref in ('Núcleo da Habilidade:', 'Skill Core:'):
        if text.startswith(pref):
            return text[len(pref):].strip()
    return text.strip()


def main():
    export_root = ROOT / 'tools/unreal/exports/26231302/skill-data'
    pt_loc = json.loads((export_root / 'localization/pt.json').read_text(encoding='utf-8')).get('TLItemLooks_Equip', {})
    en_loc = json.loads((export_root / 'localization/en.json').read_text(encoding='utf-8')).get('TLItemLooks_Equip', {})

    seen = set()
    cores = []

    for key, en_val in sorted(en_loc.items()):
        if not (key.startswith('Perk_') and key.endswith('_UIName')):
            continue
        pt_val = pt_loc.get(key, en_val)
        if 'Skill Core' not in str(en_val) and 'Núcleo' not in str(pt_val):
            continue

        parts = key.split('_')
        pref = '_'.join(parts[:2])
        name_pt = clean_core_name(str(pt_val))
        name_en = clean_core_name(str(en_val))
        core_id = key[:-len('_UIName')]

        if pref in WEAPON_PREFIX_MAP:
            slot = 'weapon'
            wcat = WEAPON_PREFIX_MAP[pref]
        elif pref == 'Perk_ALL':
            slot = 'all'
            wcat = ''
        else:
            # Perk_EA_* são núcleos equipáveis em Armadura e Acessório Heroico
            slot = 'gear'
            wcat = ''

        dedup_key = (slot, wcat, name_pt.lower())
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        entry = {
            'id': core_id,
            'slot': slot,
            'namePt': name_pt,
            'nameEn': name_en,
        }
        if wcat:
            entry['weaponCategory'] = wcat
        cores.append(entry)

    for extra in EXTRA_KNOWN_CORES:
        cores.append(extra)

    cores.sort(key=lambda c: (c['slot'], c.get('weaponCategory', ''), c['namePt']))

    out_path = ROOT / 'src/data/skillCoresCatalog.json'
    out_path.write_text(
        json.dumps({'schemaVersion': 1, 'cores': cores}, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )
    print(f'OK: {len(cores)} núcleos de habilidade salvos em {out_path}')


if __name__ == '__main__':
    main()
