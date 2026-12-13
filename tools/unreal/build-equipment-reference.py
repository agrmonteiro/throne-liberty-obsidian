"""Gera o catálogo local de equipamentos a partir das tabelas exportadas do cliente TL.

Lê TLItemEquip + TLItemStats (+ override AGS) + tabelas de stats base/encantamento
e localização PT-BR/EN para produzir:
  1. reference/datamine/<build>/equipment-reference.json.gz (catálogo completo)
  2. src/data/equipmentCatalog.json (catálogo compacto para o app e Simulador de Upgrades)
"""
import argparse
import gzip
import json
from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parents[2]

CATEGORY_TO_SLOT = {
    'kSword': 'weapon', 'kSword2h': 'weapon', 'kDagger': 'weapon', 'kBow': 'weapon',
    'kCrossbow': 'weapon', 'kStaff': 'weapon', 'kWand': 'weapon', 'kSpear': 'weapon',
    'kOrb': 'weapon', 'kGauntlet': 'weapon',
    'kHelmet': 'head', 'kHead': 'head', 'kArmor': 'chest', 'kChest': 'chest',
    'kGloves': 'hands', 'kHands': 'hands', 'kPants': 'legs', 'kLegs': 'legs',
    'kBoots': 'feet', 'kFeet': 'feet', 'kCloak': 'cloak',
    'kNecklace': 'necklace', 'kBracelet': 'bracelet', 'kRing': 'ring',
    'kBelt': 'belt', 'kEarring': 'earring', 'kBrooch': 'brooch',
}

GRADE_LABELS = {
    'EItemGrade::kD': 'Comum',
    'EItemGrade::kC': 'Incomum',
    'EItemGrade::kB': 'Raro',
    'EItemGrade::kA': 'Épico',
    'EItemGrade::kAA': 'Épico II',
    'EItemGrade::kAAA': 'Heroico',
}

# Mapeamento: símbolo kStat (extra_fixed_stat_id) -> (campo snake_case nas tabelas de init/enchant, escala)
STAT_SYMBOL_MAP = {
    'kSTR': ('str', 1, 'attr:STR'),
    'kDEX': ('dex', 1, 'attr:DEX'),
    'kINT': ('Int', 1, 'attr:WIS'),
    'kPER': ('per', 1, 'attr:PER'),
    'kCON': ('con', 1, 'attr:CON'),
    'kAttackSpeedModifier': ('attack_speed_modifier', 0.01, 'attackSpeedPct'),
    'kSkillCooldownModifier': ('skill_cooldown_modifier', 0.01, 'cdrPct'),
    'kSkillPowerAmplification': ('skill_power_amplification', 0.1, 'skillDmgBoost'),
    'kDamageReductionPenetration': ('damage_reduction_penetration', 1, 'bonusDmg'),
    'kCriticalDamageDealtModifier': ('critical_damage_dealt_modifier', 0.01, 'critDmgPct'),
    'kDoubleDamageDealtModifier': ('double_damage_dealt_modifier', 0.01, 'heavyAttackDmgComp'),
    'kMeleeCriticalAttack': ('melee_critical_attack', 0.1, 'critHitChance'),
    'kRangeCriticalAttack': ('range_critical_attack', 0.1, 'critHitChance'),
    'kMagicCriticalAttack': ('magic_critical_attack', 0.1, 'critHitChance'),
    'kAllCriticalAttack': ('all_critical_attack', 0.1, 'critHitChance'),
    'kMeleeDoubleAttack': ('melee_double_attack', 0.1, 'heavyAttackChance'),
    'kRangeDoubleAttack': ('range_double_attack', 0.1, 'heavyAttackChance'),
    'kMagicDoubleAttack': ('magic_double_attack', 0.1, 'heavyAttackChance'),
    'kAllDoubleAttack': ('all_double_attack', 0.1, 'heavyAttackChance'),
    'kBossMeleeCriticalAttack': ('boss_melee_critical_attack', 0.1, 'bossCritChance'),
    'kBossRangeCriticalAttack': ('boss_range_critical_attack', 0.1, 'bossCritChance'),
    'kBossMagicCriticalAttack': ('boss_magic_critical_attack', 0.1, 'bossCritChance'),
    'kBossAllCriticalAttack': ('boss_all_critical_attack', 0.1, 'bossCritChance'),
    'kBossMeleeDoubleAttack': ('boss_melee_double_attack', 0.1, 'bossHeavyChance'),
    'kBossRangeDoubleAttack': ('boss_range_double_attack', 0.1, 'bossHeavyChance'),
    'kBossMagicDoubleAttack': ('boss_magic_double_attack', 0.1, 'bossHeavyChance'),
    'kBossAllDoubleAttack': ('boss_all_double_attack', 0.1, 'bossHeavyChance'),
    'kAllSpeciesDamageAmplification': ('all_species_damage_amplification', 0.1, 'speciesDmgBoost'),
    'kDemonDamageAmplification': ('demon_damage_amplification', 0.1, 'speciesDmgBoost'),
    'kUndeadDamageAmplification': ('undead_damage_amplification', 0.1, 'speciesDmgBoost'),
    'kAnimalDamageAmplification': ('animal_damage_amplification', 0.1, 'speciesDmgBoost'),
    'kCreationDamageAmplification': ('creation_damage_amplification', 0.1, 'speciesDmgBoost'),
    'kGrankusDamageAmplification': ('grankus_damage_amplification', 0.1, 'speciesDmgBoost'),
}

# Status defensivos oficiais das peças (mantidos separados de calc_stats para não poluir a calculadora PvE)
DEFENSE_STAT_MAP = {
    'kMeleeEvasion': ('melee_evasion', 0.1, 'meleeEvasion'),
    'kRangeEvasion': ('range_evasion', 0.1, 'rangedEvasion'),
    'kMagicEvasion': ('magic_evasion', 0.1, 'magicEvasion'),
    'kAllEvasion': ('all_evasion', 0.1, 'allEvasion'),
    'kMeleeCriticalDefense': ('melee_critical_defense', 0.1, 'meleeEndurance'),
    'kRangeCriticalDefense': ('range_critical_defense', 0.1, 'rangedEndurance'),
    'kMagicCriticalDefense': ('magic_critical_defense', 0.1, 'magicEndurance'),
    'kAllCriticalDefense': ('all_critical_defense', 0.1, 'allEndurance'),
    'kMeleeDoubleDefense': ('melee_double_defense', 0.1, 'heavyEvasion'),
    'kRangeDoubleDefense': ('range_double_defense', 0.1, 'heavyEvasion'),
    'kMagicDoubleDefense': ('magic_double_defense', 0.1, 'heavyEvasion'),
    'kAllDoubleDefense': ('all_double_defense', 0.1, 'heavyEvasion'),
    'kDamageReduction': ('damage_reduction', 1, 'damageReduction'),
    'kSkillPowerResistance': ('skill_power_resistance', 0.1, 'skillDamageResist'),
    'kHpMax': ('hp_max', 1, 'maxHealth'),
    'kMeleeArmor': ('melee_armor', 1, 'meleeDef'),
    'kRangeArmor': ('range_armor', 1, 'rangedDef'),
    'kMagicArmor': ('magic_armor', 1, 'magicDef'),
}

# Mapeamento completo dos 48 ItemStatType possíveis em TLItemRandomStatGroup (peças Heroicas):
# símbolo -> (coluna em TLStatsItemBaseValue, escala, statKey no app, labelPt, unit, scope?)
RANDOM_STAT_MAP = {
    'kSTR': ('str', 1, 'attrSTR', 'Força (FOR)', '', None),
    'kDEX': ('dex', 1, 'attrDEX', 'Destreza (DES)', '', None),
    'kINT': ('Int', 1, 'attrWIS', 'Sabedoria (SAB)', '', None),
    'kPER': ('per', 1, 'attrPER', 'Percepção (PER)', '', None),
    'kCON': ('con', 1, 'attrCON', 'Fortaleza (CON)', '', None),
    'kAllCriticalAttack': ('all_critical_attack', 0.1, 'critHitChance', 'Crítico (Todos)', '', None),
    'kMeleeCriticalAttack': ('melee_critical_attack', 0.1, 'critHitChance', 'Crítico (Corpo a Corpo)', '', 'melee'),
    'kRangeCriticalAttack': ('range_critical_attack', 0.1, 'critHitChance', 'Crítico (Distância)', '', 'ranged'),
    'kMagicCriticalAttack': ('magic_critical_attack', 0.1, 'critHitChance', 'Crítico (Mágico)', '', 'magic'),
    'kAllDoubleAttack': ('all_double_attack', 0.1, 'heavyAttackChance', 'Ataque Pesado (Todos)', '', None),
    'kMeleeDoubleAttack': ('melee_double_attack', 0.1, 'heavyAttackChance', 'Ataque Pesado (Corpo a Corpo)', '', 'melee'),
    'kRangeDoubleAttack': ('range_double_attack', 0.1, 'heavyAttackChance', 'Ataque Pesado (Distância)', '', 'ranged'),
    'kMagicDoubleAttack': ('magic_double_attack', 0.1, 'heavyAttackChance', 'Ataque Pesado (Mágico)', '', 'magic'),
    'kAttackSpeedModifier': ('attack_speed_modifier', 0.01, 'attackSpeedPct', 'Vel. de Ataque', '%', None),
    'kSkillCooldownModifier': ('skill_cooldown_modifier', 0.01, 'cdrPct', 'Vel. Recarga (CDR)', '%', None),
    'kDamageReductionPenetration': ('damage_reduction_penetration', 1, 'bonusDmg', 'Dano Bônus', '', None),
    'kAllAccuracy': ('all_accuracy', 0.1, 'meleeHit', 'Acerto (Todos)', '', None),
    'kMeleeAccuracy': ('melee_accuracy', 0.1, 'meleeHit', 'Acerto (Corpo a Corpo)', '', 'melee'),
    'kRangeAccuracy': ('range_accuracy', 0.1, 'rangedHit', 'Acerto (Distância)', '', 'ranged'),
    'kMagicAccuracy': ('magic_accuracy', 0.1, 'magicHit', 'Acerto (Mágico)', '', 'magic'),
    'kBuffGivenDurationModifier': ('buff_given_duration_modifier', 0.01, 'buffDurationPct', 'Duração de Buff', '%', None),
    'kDebuffTakenDurationModifier': ('debuff_taken_duration_modifier', 0.01, 'debuffDurationPct', 'Duração de Debuff', '%', None),
    'kAttackRangeModifier': ('attack_range_modifier', 0.01, 'attackRangePct', 'Alcance de Ataque', '%', None),
    'kHpMax': ('hp_max', 1, 'maxHealth', 'Vida Máxima', '', None),
    'kStaminaRegen': ('stamina_regen', 0.001, 'staminaRegen', 'Regen. de Vigor', '', None),
    'kCostMax': ('cost_max', 1, 'manaMax', 'Mana Máxima', '', None),
    'kCostRegen': ('cost_regen', 0.001, 'manaRegen', 'Regen. de Mana', '', None),
    'kCostConsumptionModifier': ('cost_consumption_modifier', 0.01, 'manaCostEfficiency', 'Eficiência de Custo de Mana', '%', None),
    'kSkillHealTakenModifier': ('skill_heal_taken_modifier', 0.01, 'healReceivedPct', 'Cura Recebida', '%', None),
    'kDamageReduction': ('damage_reduction', 1, 'damageReduction', 'Redução de Dano', '', None),
    'kAllEvasion': ('all_evasion', 0.1, 'allEvasion', 'Evasão (Todos)', '', None),
    'kAllCriticalDefense': ('all_critical_defense', 0.1, 'allEndurance', 'Resistência Crítica (Todos)', '', None),
    'kAllDoubleDefense': ('all_double_defense', 0.1, 'heavyEvasion', 'Evasão de Ataque Pesado', '', None),
    'kMeleeArmor': ('melee_armor', 1, 'meleeDef', 'Defesa Corpo a Corpo', '', None),
    'kRangeArmor': ('range_armor', 1, 'rangedDef', 'Defesa à Distância', '', None),
    'kMagicArmor': ('magic_armor', 1, 'magicDef', 'Defesa Mágica', '', None),
    'kFrontAllEvasion': ('front_all_evasion', 0.1, 'frontEvasion', 'Evasão Frontal', '', None),
    'kFrontAllCriticalDefense': ('front_all_critical_defense', 0.1, 'frontEndurance', 'Resist. Crítica Frontal', '', None),
    'kFrontAllDoubleDefense': ('front_all_double_defense', 0.1, 'frontHeavyEvasion', 'Evasão Pesada Frontal', '', None),
    'kFrontDamageReduction': ('front_damage_reduction', 1, 'frontDamageReduction', 'Redução de Dano Frontal', '', None),
    'kSideAllEvasion': ('side_all_evasion', 0.1, 'sideEvasion', 'Evasão Lateral', '', None),
    'kSideAllCriticalDefense': ('side_all_critical_defense', 0.1, 'sideEndurance', 'Resist. Crítica Lateral', '', None),
    'kSideAllDoubleDefense': ('side_all_double_defense', 0.1, 'sideHeavyEvasion', 'Evasão Pesada Lateral', '', None),
    'kSideDamageReduction': ('side_damage_reduction', 1, 'sideDamageReduction', 'Redução de Dano Lateral', '', None),
    'kRearAllEvasion': ('rear_all_evasion', 0.1, 'rearEvasion', 'Evasão Traseira', '', None),
    'kRearAllCriticalDefense': ('rear_all_critical_defense', 0.1, 'rearEndurance', 'Resist. Crítica Traseira', '', None),
    'kRearAllDoubleDefense': ('rear_all_double_defense', 0.1, 'rearHeavyEvasion', 'Evasão Pesada Traseira', '', None),
    'kRearDamageReduction': ('rear_damage_reduction', 1, 'rearDamageReduction', 'Redução de Dano Traseira', '', None),
}

# Mapeamento completo dos TraitStat em TLItemTraits (78 símbolos oficiais):
# símbolo -> (coluna em TLItemTraitsBaseValue/EnchantValue, escala, statKey opcional p/ engine, labelPt, unit)
TRAIT_STAT_MAP = {
    'kSTR': ('str', 1, 'attrSTR', 'Força (FOR)', ''),
    'kDEX': ('dex', 1, 'attrDEX', 'Destreza (DES)', ''),
    'kINT': ('Int', 1, 'attrWIS', 'Sabedoria (SAB)', ''),
    'kPER': ('per', 1, 'attrPER', 'Percepção (PER)', ''),
    'kCON': ('con', 1, 'attrCON', 'Fortaleza (CON)', ''),
    'kAllCriticalAttack': ('all_critical_attack', 0.1, 'critHitChance', 'Chance de Crítico', ''),
    'kAllDoubleAttack': ('all_double_attack', 0.1, 'heavyAttackChance', 'Chance de Ataque Pesado', ''),
    'kAllAccuracy': ('all_accuracy', 0.1, 'meleeHit', 'Acerto', ''),
    'kAttackSpeedModifier': ('attack_speed_modifier', 0.01, 'attackSpeedPct', 'Vel. de Ataque', '%'),
    'kSkillCooldownModifier': ('skill_cooldown_modifier', 0.01, 'cdrPct', 'Vel. de Recarga (CDR)', '%'),
    'kSkillPowerAmplification': ('skill_power_amplification', 0.1, 'skillDmgBoost', 'Amplif. de Habilidade', ''),
    'kSkillPowerResistance': ('skill_power_resistance', 0.1, 'skillDamageResist', 'Resist. de Habilidade', ''),
    'kCriticalDamageDealtModifier': ('critical_damage_dealt_modifier', 0.01, 'critDmgPct', 'Dano Crítico', '%'),
    'kCriticalDamageTakenModifier': ('critical_damage_taken_modifier', 0.01, None, 'Red. Dano Crítico Recebido', '%'),
    'kDoubleDamageDealtModifier': ('double_damage_dealt_modifier', 0.01, 'heavyAttackDmgComp', 'Dano de Ataque Pesado', '%'),
    'kDoubleDamageTakenModifier': ('double_damage_taken_modifier', 0.01, None, 'Red. Dano Pesado Recebido', '%'),
    'kBuffGivenDurationModifier': ('buff_given_duration_modifier', 0.01, 'buffDurationPct', 'Duração de Buff', '%'),
    'kDebuffTakenDurationModifier': ('debuff_taken_duration_modifier', 0.01, None, 'Duração de Debuff', '%'),
    'kAttackRangeModifier': ('attack_range_modifier', 0.01, None, 'Alcance de Ataque', '%'),
    'kMoveSpeedModifier': ('move_speed_modifier', 0.01, None, 'Vel. de Movimento', '%'),
    'kHpMax': ('hp_max', 1, 'maxHealth', 'Vida Máxima', ''),
    'kHpRegen': ('hp_regen', 0.001, None, 'Regen. de Vida', ''),
    'kCostMax': ('cost_max', 1, None, 'Mana Máxima', ''),
    'kCostRegen': ('cost_regen', 0.001, None, 'Regen. de Mana', ''),
    'kCostConsumptionModifier': ('cost_consumption_modifier', 0.01, None, 'Eficiência de Custo de Mana', '%'),
    'kStaminaMax': ('stamina_max', 1, None, 'Vigor Máximo', ''),
    'kAllArmor': ('all_armor', 1, 'meleeDef', 'Defesa (Todos)', ''),
    'kAllEvasion': ('all_evasion', 0.1, 'allEvasion', 'Evasão (Todos)', ''),
    'kAllCriticalDefense': ('all_critical_defense', 0.1, 'allEndurance', 'Resistência Crítica (Todos)', ''),
    'kAllDoubleDefense': ('all_double_defense', 0.1, 'heavyEvasion', 'Evasão de Ataque Pesado', ''),
    'kMeleeEvasion': ('melee_evasion', 0.1, 'meleeEvasion', 'Evasão Corpo a Corpo', ''),
    'kRangeEvasion': ('range_evasion', 0.1, 'rangedEvasion', 'Evasão à Distância', ''),
    'kMagicEvasion': ('magic_evasion', 0.1, 'magicEvasion', 'Evasão Mágica', ''),
    'kMeleeCriticalDefense': ('melee_critical_defense', 0.1, 'meleeEndurance', 'Resist. Crítica Corpo a Corpo', ''),
    'kRangeCriticalDefense': ('range_critical_defense', 0.1, 'rangedEndurance', 'Resist. Crítica à Distância', ''),
    'kMagicCriticalDefense': ('magic_critical_defense', 0.1, 'magicEndurance', 'Resist. Crítica Mágica', ''),
    'kBonusAnimalAttackPower': ('bonus_animal_attack_power', 1, 'speciesDmgBoost', 'Dano vs Selvagem', ''),
    'kBonusCreationAttackPower': ('bonus_creation_attack_power', 1, 'speciesDmgBoost', 'Dano vs Construto', ''),
    'kBonusDemonAttackPower': ('bonus_demon_attack_power', 1, 'speciesDmgBoost', 'Dano vs Demônio', ''),
    'kBonusGrankusAttackPower': ('bonus_grankus_attack_power', 1, 'speciesDmgBoost', 'Dano vs Humanoide', ''),
    'kBonusUndeadAttackPower': ('bonus_undead_attack_power', 1, 'speciesDmgBoost', 'Dano vs Morto-Vivo', ''),
    'kStunAccuracy': ('stun_accuracy', 0.1, None, 'Chance de Atordoamento', ''),
    'kStunTolerance': ('stun_tolerance', 0.1, None, 'Resist. a Atordoamento', ''),
    'kWeakenAccuracy': ('weaken_accuracy', 0.1, None, 'Chance de Enfraquecimento', ''),
    'kWeakenTolerance': ('weaken_tolerance', 0.1, None, 'Resist. a Enfraquecimento', ''),
    'kBindAccuracy': ('bind_accuracy', 0.1, None, 'Chance de Prisão', ''),
    'kBindTolerance': ('bind_tolerance', 0.1, None, 'Resist. a Prisão', ''),
    'kSilenceAccuracy': ('silence_accuracy', 0.1, None, 'Chance de Silêncio', ''),
    'kSilenceTolerance': ('silence_tolerance', 0.1, None, 'Resist. a Silêncio', ''),
    'kSleepAccuracy': ('sleep_accuracy', 0.1, None, 'Chance de Sono', ''),
    'kSleepTolerance': ('sleep_tolerance', 0.1, None, 'Resist. a Sono', ''),
    'kPetrificationAccuracy': ('petrification_accuracy', 0.1, None, 'Chance de Petrificação', ''),
    'kPetrificationTolerance': ('petrification_tolerance', 0.1, None, 'Resist. a Petrificação', ''),
    'kBlindAccuracy': ('blind_accuracy', 0.1, None, 'Chance de Cegueira', ''),
    'kBlindTolerance': ('blind_tolerance', 0.1, None, 'Resist. a Cegueira', ''),
    'kCollideAmplification': ('collide_amplification', 0.1, None, 'Chance de Colisão', ''),
    'kCollideResistance': ('collide_resistance', 0.1, None, 'Resist. a Colisão', ''),
    'kFrontAllAccuracy': ('front_all_accuracy', 0.1, None, 'Acerto Frontal', ''),
    'kFrontAllCriticalAttack': ('front_all_critical_attack', 0.1, None, 'Crítico Frontal', ''),
    'kFrontAllDoubleAttack': ('front_all_double_attack', 0.1, None, 'Ataque Pesado Frontal', ''),
    'kFrontAllDoubleDefense': ('front_all_double_defense', 0.1, None, 'Evasão Pesada Frontal', ''),
    'kFrontAllEvasion': ('front_all_evasion', 0.1, None, 'Evasão Frontal', ''),
    'kFrontDamageReduction': ('front_damage_reduction', 1, None, 'Redução de Dano Frontal', ''),
    'kFrontDamageReductionPenetration': ('front_damage_reduction_penetration', 1, None, 'Dano Bônus Frontal', ''),
    'kSideAllAccuracy': ('side_all_accuracy', 0.1, None, 'Acerto Lateral', ''),
    'kSideAllCriticalAttack': ('side_all_critical_attack', 0.1, None, 'Crítico Lateral', ''),
    'kSideAllDoubleAttack': ('side_all_double_attack', 0.1, None, 'Ataque Pesado Lateral', ''),
    'kSideAllDoubleDefense': ('side_all_double_defense', 0.1, None, 'Evasão Pesada Lateral', ''),
    'kSideAllEvasion': ('side_all_evasion', 0.1, None, 'Evasão Lateral', ''),
    'kSideDamageReduction': ('side_damage_reduction', 1, None, 'Redução de Dano Lateral', ''),
    'kSideDamageReductionPenetration': ('side_damage_reduction_penetration', 1, None, 'Dano Bônus Lateral', ''),
    'kRearAllAccuracy': ('rear_all_accuracy', 0.1, None, 'Acerto Traseiro', ''),
    'kRearAllCriticalAttack': ('rear_all_critical_attack', 0.1, None, 'Crítico Traseiro', ''),
    'kRearAllDoubleAttack': ('rear_all_double_attack', 0.1, None, 'Ataque Pesado Traseiro', ''),
    'kRearAllDoubleDefense': ('rear_all_double_defense', 0.1, None, 'Evasão Pesada Traseira', ''),
    'kRearAllEvasion': ('rear_all_evasion', 0.1, None, 'Evasão Traseira', ''),
    'kRearDamageReduction': ('rear_damage_reduction', 1, None, 'Redução de Dano Traseira', ''),
    'kRearDamageReductionPenetration': ('rear_damage_reduction_penetration', 1, None, 'Dano Bônus Traseiro', ''),
}


def load_rows(path: Path):
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding='utf-8'))
    if isinstance(data, list) and data and isinstance(data[0], dict) and 'Rows' in data[0]:
        return data[0]['Rows']
    return data if isinstance(data, dict) else {}


def add_calc(target: dict, key: str, value: float):
    if not value:
        return
    target[key] = round(target.get(key, 0.0) + value, 3)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--build', default='26231302')
    args = parser.parse_args()

    export_root = ROOT / 'tools/unreal/exports' / args.build / 'skill-data'
    props = export_root / 'properties'
    pt_all = json.loads((export_root / 'localization/pt.json').read_text(encoding='utf-8'))
    en_all = json.loads((export_root / 'localization/en.json').read_text(encoding='utf-8'))
    pt_loc = pt_all.get('TLItemLooks_Equip', {})
    en_loc = en_all.get('TLItemLooks_Equip', {})
    pt_set_loc = pt_all.get('TLItemSetLooks', {})
    en_set_loc = en_all.get('TLItemSetLooks', {})

    def lookup_loc(loc_all: dict, primary: dict, ui_obj: dict | None, key: str) -> str:
        val = (primary.get(key) or '').strip()
        if val:
            return val
        if isinstance(ui_obj, dict):
            table_id = str(ui_obj.get('TableId') or '')
            if '.' in table_id:
                ns = table_id.rsplit('.', 1)[-1]
                val = (loc_all.get(ns, {}).get(key) or '').strip()
                if val:
                    return val
            ns2 = str(ui_obj.get('Namespace') or '')
            if ns2:
                val = (loc_all.get(ns2, {}).get(key) or '').strip()
                if val:
                    return val
        for ns_dict in loc_all.values():
            if isinstance(ns_dict, dict) and key in ns_dict:
                val = (ns_dict.get(key) or '').strip()
                if val:
                    return val
        return ''

    equips = load_rows(props / 'TLItemEquip.json')
    item_stats = load_rows(props / 'TLItemStats.json')
    item_stats_ags = load_rows(props / 'TLItemStats_AGS.json')
    item_stats.update(item_stats_ags)

    # Mapa item_symbol -> (set_id, set_name_pt, set_name_en)
    set_names = {}
    for sid, srow in load_rows(props / 'TLItemSetLooks.json').items():
        uk = (srow.get('SetNameText') or {}).get('Key') or f'{sid}_SetNameText'
        set_names[sid] = (
            (pt_set_loc.get(uk) or '').strip(),
            (en_set_loc.get(uk) or '').strip(),
        )
    item_to_set = {}
    for row in load_rows(props / 'TLItemSet.json').values():
        iid = row.get('item_id')
        sid = row.get('id')
        if iid and sid and iid not in item_to_set:
            sname_pt, sname_en = set_names.get(sid, ('', ''))
            item_to_set[iid] = (sid, sname_pt or sname_en, sname_en or sname_pt)

    main_init_idx = {}
    for row in load_rows(props / 'TLItemMainStatInit.json').values():
        main_init_idx[(row.get('id'), row.get('seed'))] = row

    main_ench_idx = {}
    for row in load_rows(props / 'TLItemMainStatEnchant.json').values():
        main_ench_idx[(row.get('id'), row.get('enchant_level'))] = row

    main_lvl_idx = {}
    for row in load_rows(props / 'TLItemMainLevelStat.json').values():
        main_lvl_idx[(row.get('Id'), row.get('item_level'))] = row

    extra_init_idx = {}
    for row in load_rows(props / 'TLItemExtraStatInit.json').values():
        extra_init_idx[(row.get('seed_group_id'), row.get('stat_seed'))] = row

    extra_ench_idx = {}
    for row in load_rows(props / 'TLItemExtraStatEnchant.json').values():
        extra_ench_idx[(row.get('seed_group_id'), row.get('enchant_level'))] = row

    extra_lvl_idx = {}
    for row in load_rows(props / 'TLItemExtraLevelStat.json').values():
        extra_lvl_idx[(row.get('id'), row.get('item_level'))] = row

    random_stat_groups = load_rows(props / 'TLItemRandomStatGroup.json')
    stats_base_values = {}
    for bname, brow in load_rows(props / 'TLStatsItemBaseValue.json').items():
        stats_base_values[bname] = {s['seed']: s for s in brow.get('Stats', []) if 'seed' in s}

    trait_groups_raw = load_rows(props / 'TLItemTraitGroup.json')
    traits_raw = load_rows(props / 'TLItemTraits.json')
    trait_base_values = {}
    for bname, brow in load_rows(props / 'TLItemTraitsBaseValue.json').items():
        trait_base_values[bname] = {s['seed']: s for s in brow.get('Stats', []) if 'seed' in s}
    trait_ench_values = {}
    for ename, erow in load_rows(props / 'TLItemTraitsEnchantValue.json').items():
        trait_ench_values[ename] = {s['enchant_level']: s for s in erow.get('Stats', []) if 'enchant_level' in s}

    def resolve_trait_list(cands: list, max_trait_lvl: int = 4):
        out = []
        seen = set()
        for c in (cands or []):
            tid = c.get('TraitId')
            if not tid or tid in seen:
                continue
            trow = traits_raw.get(tid)
            if not trow:
                continue
            tstats = trow.get('TraitStat') or []
            if not tstats:
                continue
            sym = str(tstats[0]).split('::')[-1]
            spec = TRAIT_STAT_MAP.get(sym)
            if not spec:
                continue
            col, scale, stat_key, label_pt, unit = spec
            b_row = trait_base_values.get(trow.get('ItemTraitsBaseValueId') or '', {}).get(c.get('BaseSeed', 1), {})
            e_row = trait_ench_values.get(trow.get('ItemTraitsEnchantValueId') or '', {}).get(max_trait_lvl, {})
            raw = (b_row.get(col, 0) or 0) + (e_row.get(col, 0) or 0)
            val = round(raw * scale, 2)
            if val == int(val):
                val = int(val)
            seen.add(tid)
            item_t = {
                'id': tid,
                'labelPt': label_pt,
                'value': val,
                'unit': unit,
            }
            if stat_key:
                item_t['stat'] = stat_key
            out.append(item_t)
        return out

    runtime_trait_groups = {}

    # ── Extração 100% oficial de Conjuntos (TLItemSetBonus + TLFormulaParameterNew + pt.json) ──
    set_bonus_raw = load_rows(props / 'TLItemSetBonus.json')
    formula_params = load_rows(props / 'TLFormulaParameterNew.json')
    flat_skill_pt = {}
    for ns, d in pt_all.items():
        if isinstance(d, dict):
            for kk, vv in d.items():
                if 'Item_Passive_Set_' in kk:
                    flat_skill_pt[kk] = vv

    def get_tooltip1(param_id: str) -> float:
        row_fp = formula_params.get(param_id) or {}
        arr = row_fp.get('FormulaParameter') or []
        if not arr:
            return 0.0
        val = arr[0].get('tooltip1', 0.0) or 0.0
        return round(float(val), 2)

    def resolve_desc(template: str) -> str:
        def repl(m):
            pid = m.group(1)
            v = get_tooltip1(pid)
            return str(int(v)) if v == int(v) else str(v)
        return re.sub(r'\$\[([A-Za-z0-9_]+)\.tooltip\d+\]', repl, template)

    def parse_passive_effects(template: str):
        """Extrai efeitos numéricos estruturados a partir das chaves oficiais em TLFormulaParameterNew + descrição PT."""
        effects = []
        for line in template.splitlines():
            line_l = line.lower()
            # Ignorar procs/efeitos puramente PvP ou condicionais de coleta/cura
            if 'jxj' in line_l or 'pvp' in line_l:
                continue
            # Ignorar buffs condicionais temporários com chance/recarga/imóvel (ex: "Ao acertar, tem X% de chance...")
            is_conditional = any(w in line_l for w in ('ao usar', 'ao acertar', 'ao atacar', 'ao ficar imóvel', 'ao causar', 'quando uma', 'quando a quantidade', 'tem $'))
            if is_conditional:
                continue
            refs = re.findall(r'\$\[([A-Za-z0-9_]+)\.tooltip\d+\]', line)
            if not refs:
                continue
            pid = refs[0]
            val = get_tooltip1(pid)
            if not val:
                continue
            pid_l = pid.lower()
            # Verifica se é negativo na descrição (ex: "-$[...]")
            if f'-$[{pid}' in line:
                val = -abs(val)

            # Verifica escalonamento "a cada 10 de Força/Destreza/Sabedoria/Percepção/Fortaleza"
            per_attr = None
            per_step = None
            max_attr = None
            if 'a cada 10 de força' in line_l:
                per_attr, per_step, max_attr = 'STR', 10, 130
            elif 'a cada 10 de destreza' in line_l:
                per_attr, per_step, max_attr = 'DEX', 10, 130
            elif 'a cada 10 de sabedoria' in line_l:
                per_attr, per_step, max_attr = 'WIS', 10, 130
            elif 'a cada 10 de percepção' in line_l:
                per_attr, per_step, max_attr = 'PER', 10, 130
            elif 'a cada 10 de fortaleza' in line_l:
                per_attr, per_step, max_attr = 'CON', 10, 130
            elif 'a cada 1.000 de mana' in line_l:
                continue  # escala com Mana Máx (tratado na descrição, não como stat fixo)

            scope = None
            if 'melee' in pid_l and 'range' not in pid_l and 'magic' not in pid_l:
                scope = 'melee'
            elif 'range' in pid_l and 'melee' not in pid_l and 'magic' not in pid_l:
                scope = 'ranged'
            elif 'magic' in pid_l and 'melee' not in pid_l and 'range' not in pid_l:
                scope = 'magic'

            stat_key = None
            if 'criticaldamagedealtmodifier' in pid_l:
                stat_key = 'critDmgPct'
            elif 'doubledamagedealtmodifier' in pid_l:
                stat_key = 'heavyAttackDmgComp'
            elif 'shieldblockchance' in pid_l:
                stat_key = 'blockOffhandPct'
            elif 'attackspeedmodifier' in pid_l:
                stat_key = 'attackSpeedPct'
            elif 'skillcooldownmodifier' in pid_l:
                stat_key = 'cdrPct'
            elif 'skillpoweramplification' in pid_l:
                stat_key = 'skillDmgBoost'
            elif 'damagereductionpenetration' in pid_l:
                stat_key = 'bonusDmg'
            elif 'meleedamagedealtmodifier' in pid_l:
                stat_key, scope = 'dmgBuffPct', 'melee'
            elif 'rangedamagedealtmodifier' in pid_l:
                stat_key, scope = 'dmgBuffPct', 'ranged'
            elif 'magicdamagedealtmodifier' in pid_l:
                stat_key, scope = 'dmgBuffPct', 'magic'
            elif 'criticalattack' in pid_l or pid_l.endswith('_critical'):
                stat_key = 'critHitChance'
            elif 'doubleattack' in pid_l:
                stat_key = 'heavyAttackChance'
            elif 'criticaldefense' in pid_l:
                stat_key = 'allEndurance'
            elif 'doubledefense' in pid_l:
                stat_key = 'heavyEvasion'
            elif 'evasion' in pid_l:
                stat_key = 'allEvasion'
            elif 'skillpowerresistance' in pid_l:
                stat_key = 'skillDamageResist'
            elif 'damagereduction' in pid_l:
                stat_key = 'damageReduction'
            elif 'hpmax' in pid_l:
                stat_key = 'maxHealth'

            if stat_key:
                eff = {'stat': stat_key, 'value': val}
                if scope:
                    eff['scope'] = scope
                if per_attr:
                    eff['perAttr'] = per_attr
                    eff['perStep'] = per_step
                    eff['maxAttr'] = max_attr
                effects.append(eff)
        return effects

    equipment_sets = {}
    for row_sb in set_bonus_raw.values():
        sid = row_sb.get('id')
        cnt = int(row_sb.get('set_count') or 0)
        if not sid or cnt <= 0:
            continue
        sname_pt, sname_en = set_names.get(sid, (sid, sid))
        entry_s = equipment_sets.setdefault(sid, {
            'id': sid,
            'namePt': sname_pt or sname_en or sid,
            'nameEn': sname_en or sname_pt or sid,
            'bonuses': [],
        })
        effects = []
        desc_pt = ''

        # 1. Extra stats diretos (sets T1/T2)
        ex_base_id = row_sb.get('extra_stat_id')
        for idx in range(1, 9):
            sym = row_sb.get(f'extra_stat_{idx}')
            seed = row_sb.get(f'extra_stat_seed_{idx}')
            if not sym or sym == 'None' or sym not in STAT_SYMBOL_MAP:
                continue
            col, scale, target_key = STAT_SYMBOL_MAP[sym]
            e_row = extra_init_idx.get((ex_base_id, seed))
            raw_v = e_row.get(col, 0) if e_row else 0
            val = round(raw_v * scale, 2)
            if val and not target_key.startswith('attr:'):
                eff = {'stat': target_key, 'value': val}
                if 'Melee' in sym:
                    eff['scope'] = 'melee'
                elif 'Range' in sym:
                    eff['scope'] = 'ranged'
                elif 'Magic' in sym:
                    eff['scope'] = 'magic'
                effects.append(eff)

        # 2. Passiva de conjunto (sets T3/T4)
        pid = row_sb.get('item_passive_id')
        if pid and pid != 'None':
            descs = [v for kk, v in flat_skill_pt.items() if pid in kk and 'Name' not in kk and ('$' in v or '\n' in v or len(v) > 25)]
            if descs:
                raw_desc = max(descs, key=len)
                desc_pt = resolve_desc(raw_desc).replace('\n', ' · ')
                effects.extend(parse_passive_effects(raw_desc))

        entry_s['bonuses'].append({
            'count': cnt,
            'descriptionPt': desc_pt,
            'effects': effects,
        })

    for s in equipment_sets.values():
        s['bonuses'].sort(key=lambda b: b['count'])

    def build_random_stat_options(st_row: dict):
        if not st_row:
            return 0, []
        gids = [
            st_row.get(f'random_stat_group_id_{i}')
            for i in range(1, 4)
            if st_row.get(f'random_stat_group_id_{i}') not in (None, 'None', '')
        ]
        if not gids:
            return 0, []
        g = random_stat_groups.get(gids[0])
        if not g:
            return len(gids), []
        bmap = stats_base_values.get(g.get('BaseValueId') or '', {})
        opts = []
        seen_keys = set()
        for cand in g.get('RandomStatCandidates', []):
            sym = str(cand.get('ItemStatType', '')).split('::')[-1]
            spec = RANDOM_STAT_MAP.get(sym)
            if not spec:
                continue
            col, scale, stat_key, label_pt, unit, scope = spec
            seed = cand.get('BaseSeed')
            b_row = bmap.get(seed) or {}
            raw = b_row.get(col, 0)
            val = round(raw * scale, 2)
            if val == int(val):
                val = int(val)
            dedup = (stat_key, scope or '')
            if dedup in seen_keys:
                continue
            seen_keys.add(dedup)
            opt = {
                'stat': stat_key,
                'labelPt': label_pt,
                'value': val,
                'unit': unit,
            }
            if scope:
                opt['scope'] = scope
            opts.append(opt)
        return len(gids), opts

    # Índice case-insensitive de todos os ícones PNG de equipamento já extraídos
    icon_src_root = ROOT / 'tools/unreal/exports' / args.build / 'icons/Image/Icon/Item_128'
    icon_index = {}
    if icon_src_root.exists():
        for png in icon_src_root.rglob('*.png'):
            icon_index[png.stem.lower()] = png
    icon_out_dir = ROOT / 'public/equip-icons'
    icon_out_dir.mkdir(parents=True, exist_ok=True)
    copied_icons = set()

    full_items = []
    runtime_items = []

    for symbol, row in equips.items():
        cat_raw = str(row.get('equip_category', 'EItemCategory::kNone'))
        cat = cat_raw.split('::')[-1]
        slot = CATEGORY_TO_SLOT.get(cat)
        if not slot:
            continue
        uid = row.get('num')
        if not isinstance(uid, int) or uid <= 0:
            continue
        ui_obj = row.get('UIName')
        ui_key = (ui_obj or {}).get('Key') or f'{symbol}_UIName'
        name_pt = lookup_loc(pt_all, pt_loc, ui_obj, ui_key)
        name_en = lookup_loc(en_all, en_loc, ui_obj, ui_key)
        if not name_pt and not name_en:
            continue

        grade_raw = str(row.get('item_grade', ''))
        grade = GRADE_LABELS.get(grade_raw, grade_raw.split('::')[-1])
        stat_id = row.get('item_stat_id')
        st = item_stats.get(stat_id) if stat_id and stat_id != 'None' else None

        calc_stats = {}
        defense_stats = {}
        stat_scopes = {}
        attrs = {}
        enchant_max = int(st.get('enchant_level_max') or 0) if st else 0
        is_level_scaled = bool(
            st
            and str(st.get('enchantable', '')) == 'EBool::F'
            and st.get('main_level_stat_id')
            and st.get('main_level_stat_id') != 'None'
        )
        # Nível máximo real oficial do item (limit_level_max em TLItemEquip: ex. 93 p/ Olho do Caos/Arch S1, 90 p/ S1, 75 p/ Calanthia)
        limit_max = int(row.get('limit_level_max') or 0)
        item_level = (
            limit_max if limit_max > 0 else (75 if grade_raw == 'EItemGrade::kAAA' else 90)
        ) if is_level_scaled else 0

        if st:
            # 1. Main stat (base + max enchant OU S1 level stat)
            m_init = main_init_idx.get((st.get('main_stat_base_id'), st.get('main_stat_base_seed')))
            m_ench = (
                main_lvl_idx.get((st.get('main_level_stat_id'), item_level))
                if is_level_scaled
                else (main_ench_idx.get((st.get('main_stat_enchant_id'), enchant_max)) if enchant_max > 0 else None)
            )

            atk_main = (m_init.get('attack_power_main_hand', 0) if m_init else 0) + (m_ench.get('attack_power_main_hand', 0) if m_ench else 0)
            bonus_atk = (m_init.get('bonus_attack_power_main_hand', 0) if m_init else 0) + (m_ench.get('bonus_attack_power_main_hand', 0) if m_ench else 0)
            if slot == 'weapon' and (atk_main > 0 or bonus_atk > 0):
                calc_stats['minWeaponDmg'] = int(bonus_atk + 1)
                calc_stats['maxWeaponDmg'] = int(bonus_atk + atk_main)

            # Outros campos ofensivos que eventualmente venham no main stat
            for sym, (col, scale, target_key) in STAT_SYMBOL_MAP.items():
                val = ((m_init.get(col, 0) if m_init else 0) + (m_ench.get(col, 0) if m_ench else 0)) * scale
                if val:
                    if target_key.startswith('attr:'):
                        ak = target_key.split(':')[1]
                        attrs[ak] = round(attrs.get(ak, 0) + val, 2)
                    else:
                        add_calc(calc_stats, target_key, val)
                        if 'Melee' in sym:
                            stat_scopes[target_key] = 'melee'
                        elif 'Range' in sym:
                            stat_scopes[target_key] = 'ranged'
                        elif 'Magic' in sym:
                            stat_scopes[target_key] = 'magic'

            # 2. Extra fixed stats (1..8) + extra enchant OU S1 extra level stat
            extra_base_id = st.get('extra_stat_base_id')
            extra_ench_row = (
                extra_lvl_idx.get((st.get('extra_level_stat_id'), item_level))
                if is_level_scaled
                else (extra_ench_idx.get((st.get('extra_stat_enchant_id'), enchant_max)) if enchant_max > 0 else None)
            )
            for idx in range(1, 9):
                sym = st.get(f'extra_fixed_stat_id_{idx}')
                seed = st.get(f'extra_fixed_stat_seed_{idx}')
                if not sym or sym == 'None':
                    continue
                if sym in STAT_SYMBOL_MAP:
                    col, scale, target_key = STAT_SYMBOL_MAP[sym]
                    e_init = extra_init_idx.get((extra_base_id, seed))
                    raw_val = (e_init.get(col, 0) if e_init else 0) + (extra_ench_row.get(col, 0) if extra_ench_row else 0)
                    val = raw_val * scale
                    if val:
                        if target_key.startswith('attr:'):
                            ak = target_key.split(':')[1]
                            attrs[ak] = round(attrs.get(ak, 0) + val, 2)
                        else:
                            add_calc(calc_stats, target_key, val)
                            if 'Melee' in sym:
                                stat_scopes[target_key] = 'melee'
                            elif 'Range' in sym:
                                stat_scopes[target_key] = 'ranged'
                            elif 'Magic' in sym:
                                stat_scopes[target_key] = 'magic'
                elif sym in DEFENSE_STAT_MAP:
                    col, scale, d_key = DEFENSE_STAT_MAP[sym]
                    e_init = extra_init_idx.get((extra_base_id, seed))
                    raw_val = (e_init.get(col, 0) if e_init else 0) + (extra_ench_row.get(col, 0) if extra_ench_row else 0)
                    val = raw_val * scale
                    if val:
                        add_calc(defense_stats, d_key, val)

        icon_asset = str((row.get('IconPath') or {}).get('AssetPathName') or '')
        icon_stem = icon_asset.split('/')[-1].split('.')[0] if icon_asset and icon_asset != 'None' else ''
        icon_file = ''
        if icon_stem and icon_stem.lower() in icon_index:
            src_png = icon_index[icon_stem.lower()]
            icon_file = src_png.name

        set_info = item_to_set.get(symbol)
        entry = {
            'uid': uid,
            'symbol': symbol,
            'namePt': name_pt or name_en,
            'nameEn': name_en or name_pt,
            'slot': slot,
            'category': cat[1:] if cat.startswith('k') else cat,
            'grade': grade,
            'enchantMax': enchant_max,
            'icon': icon_file,
            'stats': calc_stats,
            'attributes': attrs,
        }
        if item_level > 0:
            entry['itemLevel'] = item_level
        if defense_stats:
            entry['defenseStats'] = defense_stats
        if stat_scopes:
            entry['statScopes'] = stat_scopes
        if set_info:
            entry['setId'] = set_info[0]
            entry['setNamePt'] = set_info[1]
        rand_slots, rand_opts = build_random_stat_options(st)
        if rand_slots > 0 and rand_opts:
            entry['randomStatSlots'] = rand_slots
            entry['randomStatOptions'] = rand_opts
        tg_id = st.get('trait_group_id') if st else None
        if tg_id and tg_id != 'None' and tg_id in trait_groups_raw:
            entry['traitGroupId'] = tg_id
        full_items.append(entry)

        # Para o catálogo em runtime no app: manter itens relevantes (Raro/Épico/Épico II/Heroico) que tenham nome válido
        if grade_raw in ('EItemGrade::kB', 'EItemGrade::kA', 'EItemGrade::kAA', 'EItemGrade::kAAA'):
            runtime_items.append(entry)
            if tg_id and tg_id != 'None' and tg_id in trait_groups_raw and tg_id not in runtime_trait_groups:
                tg_row = trait_groups_raw[tg_id]
                max_lvl = 3 if grade_raw == 'EItemGrade::kB' else 4
                normal_t = resolve_trait_list(tg_row.get('TraitCandidates') or [], max_lvl)
                unique_t = resolve_trait_list(tg_row.get('UniqueTraitCandidates') or [], max_lvl)
                if normal_t or unique_t:
                    tg_entry = {'normal': normal_t}
                    if unique_t:
                        tg_entry['unique'] = unique_t
                    runtime_trait_groups[tg_id] = tg_entry
            if icon_file and icon_file not in copied_icons:
                shutil.copy2(icon_index[icon_stem.lower()], icon_out_dir / icon_file)
                copied_icons.add(icon_file)

    full_items.sort(key=lambda x: (x['slot'], x['grade'], x['namePt']))
    runtime_items.sort(key=lambda x: (x['slot'], x['grade'], x['namePt']))

    archive_dir = ROOT / 'reference/datamine' / args.build
    archive_dir.mkdir(parents=True, exist_ok=True)
    archive_path = archive_dir / 'equipment-reference.json.gz'
    with gzip.open(archive_path, 'wt', encoding='utf-8') as gz:
        json.dump({'schemaVersion': 1, 'build': args.build, 'count': len(full_items), 'items': full_items}, gz, ensure_ascii=False)

    runtime_path = ROOT / 'src/data/equipmentCatalog.json'
    runtime_path.write_text(
        json.dumps({'schemaVersion': 1, 'build': args.build, 'items': runtime_items}, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )

    traits_path = ROOT / 'src/data/equipmentTraits.json'
    traits_path.write_text(
        json.dumps({'schemaVersion': 1, 'build': args.build, 'groups': runtime_trait_groups}, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )

    sets_path = ROOT / 'src/data/equipmentSets.json'
    sets_path.write_text(
        json.dumps({'schemaVersion': 1, 'build': args.build, 'sets': equipment_sets}, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )

    with_stats = sum(1 for i in runtime_items if i['stats'] or i['attributes'])
    with_icons = sum(1 for i in runtime_items if i['icon'])
    print(f'OK: {len(full_items)} itens no arquivo completo ({archive_path.name}); {len(runtime_items)} itens no catálogo runtime ({with_stats} com stats/atributos, {with_icons} com ícones, {len(copied_icons)} PNGs em public/equip-icons, {len(runtime_trait_groups)} grupos de Traits, {len(equipment_sets)} conjuntos em equipmentSets.json).')
    for sample in [i for i in runtime_items if i['symbol'] in ('bow_a_t2_nomal_001', 'ring_a_t2_addoption_001')]:
        print('  SAMPLE:', sample)


if __name__ == '__main__':
    main()
