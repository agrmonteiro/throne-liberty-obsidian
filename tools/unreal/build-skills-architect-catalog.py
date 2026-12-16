#!/usr/bin/env python3
"""
Gera src/data/skillsArchitectCatalog.json unificando:
  1. As 9 armas de src/data/skills.ts + src/data/skillEnhancements.ts (ativas, passivas, especializações com custo até 100 pts)
  2. Manoplas (Gauntlet — WP_GT + WP_CL Eclipse de Sangue) extraídas diretamente do datamine build 27200585
  3. Ícones reais mapeados via src/data/overlayDataminedSkills.json (public/overlay-icons/*.webp)
  4. Tags automáticas de sinergia e papel tático (buff/debuff/burst/reset/filler/sustain) para todas as 10 armas.
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / 'src' / 'data'
EXPORTS_BASE = ROOT / 'tools' / 'unreal' / 'exports'

WEAPON_NORMALIZE = {
    'Longbow': 'Bow',
    'Bow': 'Bow',
    'Crossbow': 'Crossbow',
    'Dagger': 'Dagger',
    'Daggers': 'Dagger',
    'Greatsword': 'Sword2h',
    'Sword2h': 'Sword2h',
    'Sword and Shield': 'Sword',
    'Sword & Shield': 'Sword',
    'Sword': 'Sword',
    'Staff': 'Staff',
    'Wand & Tome': 'Wand',
    'Wand': 'Wand',
    'Spear': 'Spear',
    'Orb': 'Orb',
    'Gauntlet': 'Gauntlet',
    'Gauntlets': 'Gauntlet',
}

TAG_RULES: list[tuple[str, str]] = [
    ('bleed', r'bleed|sangr|fresh blood|sangue fresco|crimson|carmesim|lacerat|lacera'),
    ('poison', r'poison|venen|venom|inject venom|limite venenoso'),
    ('curse', r'curse|maldi[cç]|despair|desespero|corrupting|karmic|decaying'),
    ('burn', r'burn|queimad|ignit|fireball|bola de fogo|meteoro|meteor|infernal|flame|chama'),
    ('thunder', r'thunder|trov[aã]o|lightning|rel[aâ]mpago|shock|choque|chain lightning'),
    ('gale', r'\bgale\b|\bventania\b'),
    ('mark', r'deadly marker|marca mortal|detonation mark|marca de detona|mark|marcad'),
    ('offhand', r'off-?hand|arma secund[aá]ria|ambidextr|eclipse of blood|eclipse de sangue|selfless diffusion|difus[aã]o'),
    ('reset_cd', r'reset.*cooldown|resets the cooldown|redef|reinicia.*recarga|\bblitz\b|nimble leap|salto [aá]gil|cooldown.*decreas|reduz.*recarga'),
    ('detonate', r'detonat|explos[aã]o|explosion|burst.*stack|consumes.*stack|consome.*ac[uú]mulo|fatal stigma|estigma fatal'),
    ('dot', r'damage over time|dano cont[ií]nuo|every \d+s|a cada \d+s|for \d+s.*damage|por \d+s.*dano'),
    ('buff', r'increases.*attack speed|increases.*critical|increases.*heavy|increases.*base damage|aumenta.*velocidade|aumenta.*cr[ií]tic|aumenta.*dano base|stance|postura|buff|barreira|barrier|bloodlust|sede de sangue|eclipse of blood|eclipse de sangue|protest'),
    ('debuff', r'weaken|enfraquec|decreases.*defense|reduz.*defesa|decreases.*endurance|reduz.*toler[aâ]ncia|collision|colis[aã]o|stun|atordo|bind|prend|silence|silenc'),
    ('heal_shield', r'\bheal\b|cura|shield|escudo|recovery|recupera[cç][aã]o|vampir|drain life'),
    ('mana', r'\bmana\b|mana exchange|convers[aã]o de mana|mana regen'),
    ('aoe', r'within \d+m|raio de \d+m|area|em [aá]rea|all targets|todos os alvos|cone|radius'),
    ('burst', r'decisive sniping|disparo decisivo|guillotine|guilhotina|death blow|golpe mortal|one-inch|soquinho|quick fire|fogo r[aá]pido|strafing|enfiada lateral|merciless barrage|barragem implac|consecutive claws|garras consecutivas|judgment lightning|raio de julgamento|infernal meteor|meteoro infernal|curse explosion|explos[aã]o de maldi|fatal stigma|estigma fatal|blood explosion|explos[aã]o sangrenta|gaia crash|colis[aã]o de gaia|javelin surge|pulso de dardo|explosive fury|f[uú]ria explosiva'),
]


def extract_skill_power_pct(desc_en: str, desc_pt: str) -> tuple[int, int]:
    """Extrai (totalBaseDmgPct, hitCount) aproximados da descrição oficial da skill."""
    txt = f'{desc_en} {desc_pt}'
    pcts = [int(m.group(1)) for m in re.finditer(r'(\d{2,4})%\s*(?:of\s+Base\s+Damage|do\s+Dano\s+Base)', txt, re.IGNORECASE)]
    base_pct = max(pcts) if pcts else 0
    hits = 1
    # Ignora "up to X times" / "stacks up to X times" (que são usos/stacks separados, não multi-hit de 1 cast)
    cleaned = re.sub(r'(?:stacks?\s+)?up\s+to\s+\d+\s+times|at[eé]\s+\d+\s+vezes', '', txt, flags=re.IGNORECASE)
    m_hits = re.search(r'(\d{1,2})\s*(?:times|vezes|hits|golpes|arrows|bolts|fireballs)', cleaned, re.IGNORECASE)
    if m_hits:
        h = int(m_hits.group(1))
        if 2 <= h <= 10:
            hits = h
    total_pct = min(1400, base_pct * min(hits, 4)) if base_pct > 0 else 0
    return total_pct, hits


# Domínio oficial de mecânicas/elementos por arma (bloqueia falsos positivos de texto/tradução)
ELEMENT_TAGS = {'bleed', 'poison', 'curse', 'burn', 'thunder', 'gale', 'mark', 'offhand'}
WEAPON_ALLOWED_ELEMENTS: dict[str, set[str]] = {
    'Gauntlet': {'bleed', 'offhand'},
    'Dagger':   {'poison', 'thunder', 'offhand'},
    'Crossbow': {'gale', 'mark', 'offhand', 'burn', 'thunder'},
    'Bow':      {'mark', 'gale'},
    'Wand':     {'curse', 'burn'},
    'Staff':    {'burn', 'thunder'},
    'Sword2h':  {'bleed'},
    'Sword':    {'bleed'},
    'Spear':    {'burn', 'gale', 'bleed'},
    'Orb':      {'curse', 'thunder', 'burn'},
}

ABNORMAL_TABLE_BY_WEAPON: dict[str, str] = {
    'Bow': 'TLAbnormalState_Weapon_Bow.json',
    'Crossbow': 'TLAbnormalState_Weapon_Crossbow.json',
    'Dagger': 'TLAbnormalState_Weapon_Dagger.json',
    'Gauntlet': 'TLAbnormalState_Weapon_Gauntlet.json',
    'Orb': 'TLAbnormalState_Weapon_Orb.json',
    'Spear': 'TLAbnormalState_Weapon_Spear.json',
    'Staff': 'TLAbnormalState_Weapon_Staff.json',
    'Sword': 'TLAbnormalState_Weapon_Sword.json',
    'Sword2h': 'TLAbnormalState_Weapon_Sword2h.json',
    'Wand': 'TLAbnormalState_Weapon_Wand.json',
}


WEAPON_DEFAULT_DMG_TYPE: dict[str, str] = {
    'Gauntlet': 'melee',
    'Dagger':   'melee',
    'Sword2h':  'melee',
    'Sword':    'melee',
    'Spear':    'melee',
    'Bow':      'ranged',
    'Crossbow': 'ranged',
    'Staff':    'magic',
    'Wand':     'magic',
    'Orb':      'magic',
}

WEAPON_ROW_PREFIX: dict[str, tuple[str, ...]] = {
    'Gauntlet': ('wp_gt_', 'wp_cl_'),
    'Dagger':   ('wp_da_',),
    'Sword2h':  ('wp_sw2_',),
    'Sword':    ('wp_sw_',),
    'Spear':    ('wp_sp_',),
    'Bow':      ('wp_bo_',),
    'Crossbow': ('wp_cr_',),
    'Staff':    ('wp_st_',),
    'Wand':     ('wp_wa_',),
    'Orb':      ('wp_orb_',),
}


def load_tlskill_mechanics(build_id: str) -> dict[str, dict]:
    """Carrega TLSkill.json e indexa campos mecânicos oficiais (damageType, isProjectile, castSec, canMove, isAoe)."""
    fpath = EXPORTS_BASE / build_id / 'skill-data' / 'properties' / 'TLSkill.json'
    if not fpath.exists():
        return {}
    raw = json.loads(fpath.read_text(encoding='utf-8'))
    rows = raw[0]['Rows'] if isinstance(raw, list) and raw else raw.get('Rows', {})
    index: dict[str, dict] = {}
    for k, v in rows.items():
        if not k.startswith('WP_'):
            continue
        dt_raw = str(v.get('damage_type') or '')
        dt = 'melee' if 'Melee' in dt_raw else 'ranged' if 'Range' in dt_raw else 'magic' if 'Magic' in dt_raw else ''
        proj_raw = str(v.get('Projectile_Info') or 'EProjectileInfo::None')
        is_proj = proj_raw != 'EProjectileInfo::None' and proj_raw != ''
        hit_d = float(v.get('hit_delay') or 0)
        skill_d = float(v.get('skill_delay') or 0)
        max_ch = float(v.get('max_charge_delay') or 0)
        # Usa hit_delay + carga quando razoável; clamp em [0.35, 1.45]s para cadência real de combate
        raw_cast = (hit_d if 0.2 <= hit_d <= 1.6 else (skill_d if 0.2 <= skill_d <= 1.6 else 0)) + (max_ch * 0.4 if 0 < max_ch <= 1.5 else 0)
        cast_sec = round(min(1.45, max(0.35, raw_cast)), 2) if raw_cast > 0 else 0
        area_raw = str(v.get('area_range') or 'Range_Constant_0')
        is_aoe = area_raw != 'Range_Constant_0' and area_raw != ''
        index[k.lower()] = {
            'damageType': dt,
            'isProjectile': is_proj,
            'castSec': cast_sec,
            'canMove': bool(v.get('can_move_during_skill', False)),
            'isAoe': is_aoe,
        }
    return index


def resolve_skill_mechanics(sid: str, weapon: str, tlskill_idx: dict[str, dict]) -> dict:
    """Resolve os campos mecânicos oficiais de TLSkill.json para um skill id."""
    default_dt = WEAPON_DEFAULT_DMG_TYPE.get(weapon, 'melee')
    default_proj = default_dt == 'ranged'
    base = re.sub(r'^SkillSet_', '', sid).lower()
    # 1. Match exato
    hit = tlskill_idx.get(base)
    # 2. Match pelo token final + prefixo da arma (ex.: WP_BO_S_PowerShot -> wp_bo_...powershot)
    if not hit:
        prefixes = WEAPON_ROW_PREFIX.get(weapon, ())
        token = base.split('_')[-1]
        if len(token) >= 4:
            for k, val in tlskill_idx.items():
                if k.startswith(prefixes) and token in k:
                    hit = val
                    break
    if hit:
        return {
            'damageType': hit['damageType'] or default_dt,
            'isProjectile': hit['isProjectile'],
            'castSec': hit['castSec'] or (0.85 if default_dt != 'melee' else 0.65),
            'canMove': hit['canMove'],
            'isAoe': hit['isAoe'],
            'mechanicsMatched': True,
        }
    return {
        'damageType': default_dt,
        'isProjectile': default_proj,
        'castSec': 0.85 if default_dt != 'melee' else 0.65,
        'canMove': False,
        'isAoe': False,
        'mechanicsMatched': False,
    }


def load_structured_weapon_mechanics(build_id: str) -> dict[str, set[str]]:
    """Lê TLAbnormalState_Weapon_*.json no datamine para confirmar estruturalmente
    quais estados anormais existem em cada arma (complementando a whitelist)."""
    props = EXPORTS_BASE / build_id / 'skill-data' / 'properties'
    found: dict[str, set[str]] = {}
    for weapon, fname in ABNORMAL_TABLE_BY_WEAPON.items():
        fpath = props / fname
        mech: set[str] = set()
        if fpath.exists():
            raw = json.loads(fpath.read_text(encoding='utf-8'))
            rows = raw[0]['Rows'] if isinstance(raw, list) and raw else raw.get('Rows', {})
            joined = ' '.join(rows.keys()).lower()
            if 'bleed' in joined: mech.add('bleed')
            if 'poison' in joined or 'venom' in joined: mech.add('poison')
            if 'curse' in joined or 'despair' in joined: mech.add('curse')
            if 'burn' in joined or 'fire' in joined or 'flame' in joined or 'ember' in joined: mech.add('burn')
            if 'thunder' in joined or 'lightning' in joined or 'shock' in joined: mech.add('thunder')
            if 'gale' in joined: mech.add('gale')
            if 'mark' in joined or 'detonat' in joined: mech.add('mark')
            if 'offhand' in joined or 'eclipseofblood' in joined: mech.add('offhand')
        found[weapon] = mech
    return found


def detect_tags(text: str, weapon: str | None = None, structured_by_weapon: dict[str, set[str]] | None = None) -> list[str]:
    low = text.lower()
    allowed = None
    if weapon:
        base_allowed = WEAPON_ALLOWED_ELEMENTS.get(weapon, set())
        struct_allowed = (structured_by_weapon or {}).get(weapon, set())
        # Só permite tags elementais confirmadas pela whitelist da arma (ou tabela estruturada da arma)
        allowed = base_allowed | (struct_allowed & base_allowed)
    tags = []
    for tag, pat in TAG_RULES:
        if tag in ELEMENT_TAGS and allowed is not None and tag not in allowed:
            continue
        if re.search(pat, low):
            tags.append(tag)
    return tags


def validate_catalog(catalog: list[dict], by_weapon: dict[str, dict[str, int]]) -> list[str]:
    """Gate de integridade automático: falha o build se houver duplicatas, tags fora de domínio ou dados inválidos."""
    errors: list[str] = []
    if len(by_weapon) != 10:
        errors.append(f'Esperadas 10 armas, encontradas {len(by_weapon)}')
    seen: set[tuple[str, str]] = set()
    for sk in catalog:
        key = (sk['weapon'], sk['nameEn'].lower())
        if key in seen:
            errors.append(f'Skill duplicada: {sk["weapon"]} :: {sk["nameEn"]}')
        seen.add(key)
        allowed = WEAPON_ALLOWED_ELEMENTS.get(sk['weapon'], set())
        for tg in sk['tags']:
            if tg in ELEMENT_TAGS and tg not in allowed:
                errors.append(f'Tag fora do domínio da arma: {sk["weapon"]} :: {sk["namePt"]} tem tag "{tg}"')
        for sp in sk['specializations']:
            if sp['points'] <= 0 or sp['points'] > 15:
                errors.append(f'Especialização com custo inválido: {sk["namePt"]} :: {sp["namePt"]} ({sp["points"]} pts)')
    return errors


SPEC_PT_TRANSLATIONS: list[tuple[str, str]] = [
    (r'^Cooldown ▼$', 'Recarga ▼'),
    (r'^Cooldown Reset$', 'Reset de Recarga'),
    (r'^Damage ▲$|^Damage Increased?$|^Additional Damage$', 'Dano ▲'),
    (r'^AoE Damage$', 'Dano em Área'),
    (r'^Effect Duration Increase$|^Effect Duration ▲$|^Duration Increased?$', 'Duração do Efeito ▲'),
    (r'^Mana Cost Reduced?$', 'Custo de Mana ▼'),
    (r'^Lightning Infusion$', 'Infusão de Raios'),
    (r'^Thundering Bomb$', 'Bombardeio de Trovão'),
    (r'^Concentration Stance$', 'Postura de Concentração'),
    (r'^Detonation Mark$', 'Marca de Detonação'),
    (r'^Targets? Expanded$|^Target Expansion$', 'Expansão de Alvos'),
    (r'^Base Damage Boost$', 'Dano Base ▲'),
    (r'^Critical Hit Chance Increase$|^Crit Hit Chance ▲$', 'Chance de Crítico ▲'),
    (r'^Critical Hit Chance ▼$', 'Chance de Crítico ▼'),
    (r'^Charges? Damage$', 'Dano de Carga ▲'),
    (r'^Range Increase$|^Skill Range ▲$', 'Alcance ▲'),
    (r'^Consecutive Use$', 'Uso Consecutivo'),
    (r'^Additional Health Recovery$', 'Cura Adicional ▲'),
    (r'^Dark Explosion$', 'Explosão Sombria'),
    (r'^Gale Shot$', 'Disparo de Ventania'),
    (r'^Gale$', 'Ventania'),
    (r'^Bullseye$', 'Na Mosca'),
    (r'^Damage Transfer$', 'Transferência de Dano'),
    (r'^Damage Area Change$', 'Mudança de Área de Dano'),
    (r'^Aggro ▲$', 'Ameaça (Aggro) ▲'),
    (r'^Removes CC effect\(s\)$', 'Remove Controle de Grupo'),
    (r'^Evasion Decrease$', 'Redução de Evasão'),
    (r'^Shield Removal$', 'Remoção de Escudo'),
    (r'^Mobility$', 'Mobilidade'),
    (r'^Charging Time ▲$', 'Tempo de Carga ▲ (Mais Dano)'),
    (r'^Charging Time ▼$', 'Tempo de Carga ▼'),
    (r'^Decisive Bombardment$', 'Bombardeio Decisivo'),
    (r'^Min Chain Fire ▲$', 'Disparos em Cadeia ▲'),
    (r'^Fireball Frenzy$', 'Frenesi de Bola de Fogo'),
]


def translate_spec_pt(raw_pt: str, raw_en: str) -> str:
    if raw_pt and raw_pt.strip():
        return raw_pt.strip()
    en = (raw_en or '').strip()
    for pat, pt in SPEC_PT_TRANSLATIONS:
        if re.match(pat, en, re.IGNORECASE):
            return pt
    return en


def classify_role(skill_type: str, tags: list[str], cd: float, name_en: str, name_pt: str, total_pct: int = 0) -> str:
    if skill_type == 'passive':
        return 'passive'
    if skill_type == 'defensive':
        return 'defensive'
    low = f'{name_en} {name_pt}'.lower()
    # 1. Resets explícitos de cooldown (apenas skills reais de reset)
    if any(k in low for k in ['blitz', 'nimble leap', 'salto ágil', 'selfless diffusion', 'difusão']):
        return 'reset'
    # 2. Buffs & Toggles explícitos
    if any(k in low for k in ['eclipse of blood', 'eclipse de sangue', 'mother nature', 'protesto da mãe', 'bloodlust', 'sede de sangue', 'blessed barrier', 'barreira abençoada', 'high focus', 'foco elevado', 'da vinci', 'inject venom', 'injetar veneno', 'trance', 'êxtase', 'unyielding sentinel', 'sentinela', 'bloodleech aura', 'aura de sanguesuga', 'healing touch', 'toque curativo', 'toque de cura', 'umbral spirit', 'espírito umbral', 'luar brilhante', 'colheita da dor']):
        return 'buff'
    # 3. Sustain / Defesa / Mana pura
    if any(k in low for k in ['mana exchange', 'conversão de mana', 'swift healing', 'clay', 'purifying', 'vampirism', 'vampirismo', 'fortifying shell', 'concha da fortitude', 'inner peace', 'paz interior', 'immortal pride', 'orgulho imortal', 'counter barrier', 'barreira contra-ataque', 'stalwart bastion', 'bastião', 'nature\'s blessing', 'bênção da natureza', 'camouflage', 'manto da camuflagem']):
        return 'sustain'
    # 4. Debuffs / Marcas / DoTs de setup
    if any(k in low for k in ['deadly marker', 'marcador letal', 'marca mortal', 'mortal mark', 'detonation mark', 'touch of despair', 'toque do desespero', 'willbreaker', 'quebra-vontade', 'time for punishment', 'hora da punição', 'cursed nightmare', 'corrupted magic circle', 'círculo mágico', 'provoking roar', 'rugido provocante']):
        return 'debuff'
    # 5. Mobilidade / Gap-closer / CC / Armadilhas / Fillers explícitos (NUNCA rotular como Burst!)
    if any(k in low for k in ['recoil shot', 'tiro de recuo', 'gale rush', 'avanço de ventania', 'explosive trap', 'armadilha explosiva', 'strategic rush', 'avanço estratégico', 'shadow strike', 'golpe da sombra', 'stunning blow', 'golpe atordoante', 'ankle strike', 'golpe no tornozelo', 'ensnaring arrow', 'flecha aprisionadora', 'cleaving moonlight', 'luz lunar', 'phantom step', 'miragem', 'agarrão']):
        return 'filler'
    # 6. Burst real: lista de nukes/multi-hit ou multiplicador real alto (>= 420% Base Damage)
    if 'burst' in tags or 'detonate' in tags or total_pct >= 420:
        return 'burst'
    if 'buff' in tags and total_pct < 200:
        return 'buff'
    if 'debuff' in tags and 'dot' in tags:
        return 'debuff'
    if 'heal_shield' in tags or 'mana' in tags:
        return 'sustain'
    return 'filler'


def parse_ts_array_json(ts_path: Path, export_name: str) -> list[dict]:
    """Extrai o array exportado de um arquivo .ts gerado automaticamente usando Node via subprocess?
    Melhor: parse simples em Python lidando com `undefined` e trailing commas."""
    txt = ts_path.read_text(encoding='utf-8')
    m = re.search(rf'export const {export_name}[^=]*=\s*(\[[\s\S]*\])\s*$', txt)
    if not m:
        raise ValueError(f'Não encontrei {export_name} em {ts_path}')
    body = m.group(1)
    # Converte chaves JS sem aspas em JSON válido apenas no início de propriedade
    # Como os arquivos foram gerados por script, usamos Node para avaliação segura e 100% exata.
    import subprocess
    js = f"""
const fs = require('fs');
const txt = fs.readFileSync({json.dumps(str(ts_path))}, 'utf8');
const idx = txt.indexOf('export const {export_name}');
const eq = txt.indexOf('=', idx);
const arrSrc = txt.slice(eq + 1).trim();
const fn = new Function('return (' + arrSrc + ')');
process.stdout.write(JSON.stringify(fn()));
"""
    res = subprocess.run(['node', '-e', js], capture_output=True, text=True, encoding='utf-8', check=True)
    return json.loads(res.stdout)


def build_icon_index() -> tuple[dict[str, str], dict[str, str]]:
    """Mapeia nome PT/EN (lowercase) -> iconFile em public/overlay-icons/."""
    ov_path = DATA_DIR / 'overlayDataminedSkills.json'
    by_pt: dict[str, str] = {}
    by_en: dict[str, str] = {}
    if not ov_path.exists():
        return by_pt, by_en
    raw = json.loads(ov_path.read_text(encoding='utf-8'))
    entries = raw.get('skills', raw)
    if isinstance(entries, dict):
        entries = list(entries.values())
    for e in entries:
        icon = e.get('iconFile')
        if not icon:
            continue
        pt = (e.get('name') or '').strip().lower()
        en = (e.get('english') or '').strip().lower()
        if pt and pt not in by_pt:
            by_pt[pt] = icon
        if en and en not in by_en:
            by_en[en] = icon
    return by_pt, by_en


def clean_desc(s: str) -> str:
    if not s:
        return ''
    s = re.sub(r'\^<c=[^>]+>', '', s)
    s = s.replace('^<c>', '').replace('^</c>', '')
    s = re.sub(r'\$\[[^\]]+\]', 'X', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s


def build_gauntlet_skills(build_id: str, by_pt: dict[str, str], by_en: dict[str, str], tlskill_idx: dict[str, dict]) -> list[dict]:
    """Constrói todas as skills ativas e passivas de Manoplas (WP_GT + WP_CL) a partir do datamine oficial."""
    loc_dir = EXPORTS_BASE / build_id / 'skill-data' / 'localization'
    pt_sd = json.loads((loc_dir / 'pt.json').read_text(encoding='utf-8')).get('TLStringSkillDesc', {})
    en_sd = json.loads((loc_dir / 'en.json').read_text(encoding='utf-8')).get('TLStringSkillDesc', {})

    # Definição oficial das 12 skills ativas reais de Manoplas (1 slot = forma base + forma Eclipse de Sangue) + 8 passivas
    gt_defs = [
        # 12 Ativas oficiais (cada slot mostra a forma Eclipse quando transforma)
        ('WP_GT_EclipseOfBlood', 'active', 1, 0, 'TEXT_SKILL_Name_WP_GT_Active_EclipseOfBlood', 'TEXT_SKILL_DESC_WP_GT_Active_EclipseOfBlood', 'buff', None,
         [('Spec_GT_Eclipse_1', 'Duração / Custo de Vigor ▼', 'Stamina Cost ▼', 3, 'Reduz o consumo de vigor por segundo em Eclipse de Sangue e facilita manter o modo ativo.'),
          ('Spec_GT_Eclipse_2', 'Ampliação de Dano ▲', 'Damage Boost ▲', 5, 'Aumenta a ampliação de dano e o bônus de Garra enquanto Eclipse de Sangue estiver ativo.')]),
        ('WP_CL_ChainScratch', 'active', 6, 120, 'TEXT_SKILL_Name_WP_CL_Active_ChainScratch', 'TEXT_SKILL_DESC_WP_CL_Active_ChainScratch', 'burst', 'Golpe em Cadeia',
         [('Spec_GT_Claws_1', 'Sangue Fresco ▲', 'Fresh Blood Stacks ▲', 5, 'Aumenta os acúmulos de Fraqueza: Sangramento aplicados por Garras Consecutivas (sinergia direta com Garras Sanguinárias e Ampliação de Laceração).'),
          ('Spec_GT_Claws_2', 'Velocidade de Conjuração ▲', 'Attack Speed ▲', 3, 'Acelera a execução de Garras Consecutivas para maior DPS por segundo.')]),
        ('WP_CL_Burst', 'active', 12, 160, 'TEXT_SKILL_Name_WP_CL_Active_Burst', 'TEXT_SKILL_DESC_WP_CL_Active_Burst', 'burst', 'Soquinho',
         [('Spec_GT_Burst_1', 'Dano por Sangramento ▲', 'Bleed Detonation ▲', 5, 'Amplia o dano de Explosão Sangrenta proporcional aos acúmulos de Sangramento no alvo (sinergia com Eco Carmesim).'),
          ('Spec_GT_Burst_2', 'Recarga ▼', 'Cooldown ▼', 4, 'Reduz o tempo de recarga de Explosão Sangrenta / Soquinho.')]),
        ('WP_CL_BloodWind', 'active', 10, 140, 'TEXT_SKILL_Name_WP_CL_Active_BloodWind', 'TEXT_SKILL_DESC_WP_CL_Active_BloodWind', 'burst', 'Espetada Rápida',
         [('Spec_GT_BloodWind_1', 'Arma Secundária & Sangramento ▲', 'Off-Hand & Bleed ▲', 4, 'Amplia o dano em área e a aplicação de Sangramento de Tempestade de Sangue (forma Eclipse de Espetada Rápida).')]),
        ('WP_CL_BloodSpiral', 'active', 14, 160, 'TEXT_SKILL_Name_WP_CL_Active_BloodSpiral', 'TEXT_SKILL_DESC_WP_CL_Active_BloodSpiral', 'burst', 'Terremoto',
         [('Spec_GT_BloodSpiral_1', 'Dano em Área (5×) ▲', 'Area Damage (5×) ▲', 4, 'Amplia os 5 impactos em área da Espiral Sangrenta (forma Eclipse de Terremoto).')]),
        ('WP_CL_AttackBuff', 'active', 20, 120, 'TEXT_SKILL_Name_WP_CL_AttackBuff', 'TEXT_SKILL_DESC_WP_GT_AggroBuff', 'buff', 'Ampliação de Ameaça',
         [('Spec_GT_Aggro_1', 'Dano Base & Bloqueio ▲', 'Base Dmg & Block ▲', 4, 'Em Eclipse vira Luar Brilhante (+Dano Base%); sinergia direta com Bênção do Último Dragão.')]),
        ('WP_CL_DispelDebuff', 'active', 24, 160, 'TEXT_SKILL_Name_WP_CL_Active_DispelDebuff', 'TEXT_SKILL_DESC_WP_GT_Active_BattleTrance', 'buff', 'Êxtase',
         [('Spec_GT_Trance_1', 'Ataque Duplo Off-Hand ▲', 'Off-Hand Double Hit ▲', 5, 'Em Eclipse vira Colheita da Dor (+Chance de Ataque Duplo com Arma Secundária por acúmulo).')]),
        ('WP_GT_GatlingAttack', 'active', 10, 150, 'TEXT_SKILL_Name_WP_GT_Active_GatlingAttack', 'TEXT_SKILL_DESC_WP_GT_Active_GatlingAttack', 'filler', 'Fora de Eclipse',
         [('Spec_GT_Gatling_1', 'Golpes Adicionais ▲', 'Extra Hits ▲', 5, 'Aumenta os golpes rápidos (ATENÇÃO: não pode ser usada enquanto Eclipse de Sangue estiver ativo).'),
          ('Spec_GT_Gatling_2', 'Dano contra Monstros ▲', 'Monster Damage ▲', 3, 'Aumenta o dano de Enxurrada Explosiva em PvE (apenas fora de Eclipse).')]),
        ('WP_CL_PhantomStep', 'active', 9, 110, 'TEXT_SKILL_Name_WP_CL_Active_PhantomStep', 'TEXT_SKILL_DESC_WP_GT_Active_MoveAttack', 'filler', 'Golpe Móvel', []),
        ('WP_CL_Grap', 'active', 16, 150, 'TEXT_SKILL_Name_WP_CL_Active_Grap', 'TEXT_SKILL_DESC_WP_GT_Active_Bulldozer', 'debuff', 'Limpeza',
         [('Spec_GT_Bull_1', pt_sd.get('TEXT_TRAIT_2_NAME_WP_GT_Bulldozer', 'Resistência Total e Chance de Colisão ▲'), en_sd.get('TEXT_TRAIT_2_NAME_WP_GT_Bulldozer', 'All Resistance and Collision Chance ▲'), 3, 'Aumenta Resistência Total e Chance de Colisão.'),
          ('Spec_GT_Bull_2', pt_sd.get('TEXT_TRAIT_3_NAME_WP_GT_Bulldozer', 'Velocidade de Movimento, Alcance ▲'), en_sd.get('TEXT_TRAIT_3_NAME_WP_GT_Bulldozer', 'Movement Speed, Range ▲'), 3, 'Aumenta Velocidade de Movimento e alcance.')]),
        ('WP_CL_SmokeVanish', 'active', 24, 140, 'TEXT_SKILL_Name_WP_CL_Active_SmokeVanish', 'TEXT_SKILL_DESC_WP_GT_Active_TurtleStance', 'sustain', 'Concha da Fortitude', []),
        ('WP_CL_DrainLife', 'active', 16, 130, 'TEXT_SKILL_Name_WP_CL_Active_DrainLife', 'TEXT_SKILL_DESC_WP_GT_Taunt', 'sustain', 'Provocar', []),
        # 8 Passivas oficiais de Manoplas
        ('WP_GT_Passive_CrimsonClaw', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_CrimsonClaw', 'TEXT_SKILL_DESC_WP_GT_Passive_CrimsonClaw', 'passive', None, []),
        ('WP_GT_Passive_DirectBreakthrough', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_DirectBreakthrough', 'TEXT_SKILL_DESC_WP_GT_Passive_DirectBreakthrough', 'passive', None, []),
        ('WP_GT_Passive_ImpactAbsorption', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_ImpactAbsorption', 'TEXT_SKILL_DESC_WP_GT_Passive_ImpactAbsorption', 'passive', None, []),
        ('WP_GT_Passive_Neutralize', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_Neutralize', 'TEXT_SKILL_DESC_WP_GT_Passive_Neutralize', 'passive', None, []),
        ('WP_GT_Passive_UnpredictableFlow', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_UnpredictableFlow', 'TEXT_SKILL_DESC_WP_GT_Passive_UnpredictableFlow', 'passive', None, []),
        ('WP_GT_Passive_Hardening', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_Hardening', 'TEXT_SKILL_DESC_WP_GT_Passive_Hardening', 'passive', None, []),
        ('WP_GT_Passive_TauntMaster', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_TauntMaster', 'TEXT_SKILL_DESC_WP_GT_Passive_TauntMaster', 'passive', None, []),
        ('WP_GT_Passive_WeightClassUp', 'passive', 0, 0, 'TEXT_SKILL_Name_WP_GT_Passive_WeightClassUp', 'TEXT_SKILL_DESC_WP_GT_Passive_WeightClassUp', 'passive', None, []),
    ]

    out = []
    for sid, stype, cd, mana, name_k, desc_k, forced_role, base_hint, specs in gt_defs:
        raw_pt = pt_sd.get(name_k, sid)
        name_pt = f'{raw_pt} ({base_hint})' if base_hint and base_hint != 'Fora de Eclipse' else raw_pt
        name_en = en_sd.get(name_k, raw_pt)
        desc_pt = clean_desc(pt_sd.get(desc_k, ''))
        desc_en = clean_desc(en_sd.get(desc_k, ''))
        icon = by_pt.get(raw_pt.lower()) or by_en.get(name_en.lower()) or (by_pt.get(base_hint.lower()) if base_hint else None) or ''
        spec_list = [
            {
                'id': sp_id,
                'namePt': sp_pt,
                'nameEn': sp_en,
                'points': pts,
                'groupId': None,
                'effectPt': sp_eff,
                'effectEn': sp_eff,
            }
            for sp_id, sp_pt, sp_en, pts, sp_eff in specs
        ]
        tag_text = f'{name_pt} {name_en} {desc_pt} {desc_en} ' + ' '.join(s['namePt'] + ' ' + s['effectPt'] for s in spec_list)
        tags = detect_tags(tag_text, 'Gauntlet')
        if sid in ('WP_GT_EclipseOfBlood', 'WP_CL_ChainScratch', 'WP_CL_Burst', 'WP_CL_BloodWind', 'WP_GT_Passive_CrimsonClaw'):
            if 'bleed' not in tags:
                tags.append('bleed')
        if sid in ('WP_GT_EclipseOfBlood', 'WP_GT_ChargeAttack', 'WP_GT_GatlingAttack', 'WP_CL_ChainScratch'):
            if 'offhand' not in tags:
                tags.append('offhand')
        mech = resolve_skill_mechanics(sid, 'Gauntlet', tlskill_idx)
        out.append({
            'id': sid,
            'weapon': 'Gauntlet',
            'namePt': name_pt,
            'nameEn': name_en,
            'type': stype,
            'role': forced_role,
            'cooldownSec': cd,
            'manaCost': mana,
            'damageType': 'melee',
            'isProjectile': False,
            'castSec': mech['castSec'] if stype != 'passive' else 0,
            'canMove': mech['canMove'],
            'isAoe': mech['isAoe'] or ('aoe' in tags),
            'iconFile': icon,
            'descPt': desc_pt[:260],
            'descEn': desc_en[:260],
            'tags': tags,
            'specializations': spec_list,
        })
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', default='27200585')
    args = parser.parse_args()

    by_pt, by_en = build_icon_index()
    structured_by_weapon = load_structured_weapon_mechanics(args.build)
    tlskill_idx = load_tlskill_mechanics(args.build)
    raw_skills = parse_ts_array_json(DATA_DIR / 'skills.ts', 'SKILLS')
    raw_enh = parse_ts_array_json(DATA_DIR / 'skillEnhancements.ts', 'SKILL_ENHANCEMENTS')

    enh_by_skill: dict[str, list[dict]] = {}
    for e in raw_enh:
        sid = e.get('skillSetId')
        if not sid:
            continue
        enh_by_skill.setdefault(sid, []).append({
            'id': e['id'],
            'namePt': translate_spec_pt(e.get('rawName', {}).get('pt') or '', e.get('rawName', {}).get('en') or e.get('name', {}).get('en') or ''),
            'nameEn': (e.get('rawName', {}).get('en') or e.get('name', {}).get('en') or '').strip(),
            'points': int(e.get('requiredPoints') or 3),
            'groupId': e.get('groupId'),
            'effectPt': clean_desc(e.get('effect', {}).get('pt') or e.get('effect', {}).get('en') or e.get('description', {}).get('en') or '')[:220],
            'effectEn': clean_desc(e.get('effect', {}).get('en') or e.get('description', {}).get('en') or '')[:220],
        })

    catalog_by_key: dict[tuple[str, str], dict] = {}
    seen_ids: set[str] = set()

    for s in raw_skills:
        # Ignora variantes derivadas (mantemos apenas skills raiz da barra)
        if s.get('variantOf'):
            continue
        w_raw = s.get('weapon') or ''
        weapon = WEAPON_NORMALIZE.get(w_raw)
        if not weapon:
            continue
        sid = s['id']
        if sid in seen_ids:
            continue
        seen_ids.add(sid)

        name_pt = (s.get('name', {}).get('pt') or s.get('name', {}).get('en') or sid).strip()
        name_en = (s.get('name', {}).get('en') or name_pt).strip()
        desc_pt = clean_desc(s.get('description', {}).get('pt') or '')
        desc_en = clean_desc(s.get('description', {}).get('en') or '')
        stype = s.get('type') or 'active'
        cd = float(s.get('cooldownSec') or 0)
        mana = int(s.get('manaCost') or 0)
        icon = by_pt.get(name_pt.lower()) or by_en.get(name_en.lower()) or ''
        specs = enh_by_skill.get(sid, [])
        tag_text = f'{name_pt} {name_en} {desc_pt} {desc_en} ' + ' '.join(sp['nameEn'] + ' ' + sp['effectEn'] for sp in specs)
        tags = detect_tags(tag_text, weapon, structured_by_weapon)
        total_pct, est_hits = extract_skill_power_pct(desc_en, desc_pt)
        role = classify_role(stype, tags, cd, name_en, name_pt, total_pct)

        mech = resolve_skill_mechanics(sid, weapon, tlskill_idx)
        entry = {
            'id': sid,
            'weapon': weapon,
            'namePt': name_pt,
            'nameEn': name_en,
            'type': stype,
            'role': role,
            'cooldownSec': cd,
            'manaCost': mana,
            'baseDmgPct': total_pct,
            'estHits': est_hits,
            'damageType': mech['damageType'],
            'isProjectile': mech['isProjectile'],
            'castSec': mech['castSec'] if stype != 'passive' else 0,
            'canMove': mech['canMove'],
            'isAoe': mech['isAoe'] or ('aoe' in tags),
            'iconFile': icon,
            'descPt': desc_pt[:260],
            'descEn': desc_en[:260],
            'tags': tags,
            'specializations': specs,
        }
        # Deduplica skills com mesmo (weapon, nameEn) mantendo a que tem mais especializações
        dedup_key = (weapon, name_en.lower())
        prev = catalog_by_key.get(dedup_key)
        if not prev or len(specs) > len(prev['specializations']):
            catalog_by_key[dedup_key] = entry

    catalog: list[dict] = list(catalog_by_key.values())

    # Adiciona Manoplas (Gauntlet) do datamine 27200585
    gauntlet_skills = build_gauntlet_skills(args.build, by_pt, by_en, tlskill_idx)
    catalog.extend(gauntlet_skills)

    # Estatísticas por arma
    by_weapon: dict[str, dict[str, int]] = {}
    for item in catalog:
        w = item['weapon']
        by_weapon.setdefault(w, {'active': 0, 'passive': 0, 'specs': 0, 'withIcon': 0})
        if item['type'] == 'passive':
            by_weapon[w]['passive'] += 1
        else:
            by_weapon[w]['active'] += 1
        by_weapon[w]['specs'] += len(item['specializations'])
        if item['iconFile']:
            by_weapon[w]['withIcon'] += 1

    errors = validate_catalog(catalog, by_weapon)
    if errors:
        print('ERRO DE INTEGRIDADE NO CATÁLOGO:')
        for err in errors[:20]:
            print('  -', err)
        raise SystemExit(1)

    out_obj = {
        'schemaVersion': 1,
        'build': args.build,
        'totalSkills': len(catalog),
        'byWeapon': by_weapon,
        'skills': catalog,
    }
    out_path = DATA_DIR / 'skillsArchitectCatalog.json'
    out_path.write_text(json.dumps(out_obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'OK [VALIDADO]: {out_path} ({out_path.stat().st_size / 1024:.1f} KB) — {len(catalog)} skills nas 10 armas (0 erros de domínio/duplicata)')
    for w, st in sorted(by_weapon.items()):
        print(f'  {w:10s}: {st["active"]:2d} ativas | {st["passive"]:2d} passivas | {st["specs"]:3d} especializações | {st["withIcon"]:2d} ícones')


if __name__ == '__main__':
    main()
