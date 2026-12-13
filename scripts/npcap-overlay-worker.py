"""Fluxo de dano somente leitura para o overlay; não envia pacotes."""
import argparse
from collections import Counter, deque
import ctypes as C
import importlib.util
import json
from pathlib import Path
import struct
import time
import zlib
from threading import Event, Thread
from uuid import uuid4

HERE = Path(__file__).resolve().parent


def module(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE/file)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


decoder = module('tl_decoder', 'analisar-npcap-tl.py')
capture = module('tl_capture', 'teste-npcap-tl.py')
login_decoder = module('tl_login_decoder', 'login_account_decoder.py') if (HERE / 'login_account_decoder.py').is_file() else None
_LAST_LOGIN_7F79 = None
_LAST_PRESETS_683A = None
HEALING_EFFECTS = {'963250776': {'group': 'Continuous_Heal'}, '939538607': {'group': 'Instant_Heal'}}
HEALING_SKILLS = {963905802, 963351634, 939721573}


def load_healing_reference(file):
    global HEALING_EFFECTS, HEALING_SKILLS
    data = json.loads(Path(file).read_text(encoding='utf-8'))
    if data.get('schemaVersion') != 1 or not isinstance(data.get('effects'), dict) or not isinstance(data.get('skillIds'), list):
        raise ValueError('Referência de cura inválida.')
    if not all(isinstance(row, dict) and row.get('group') in ('Continuous_Heal', 'Intervallic_Heal', 'Instant_Heal') for row in data['effects'].values()):
        raise ValueError('Classificação de efeitos de cura inválida.')
    HEALING_EFFECTS = data['effects']
    HEALING_SKILLS = {uid for uid in data['skillIds'] if isinstance(uid, int) and 0 < abs(uid) < 2**53}


_local_healing_reference = HERE.parent/'src/data/overlayHealingEffects.json'
if _local_healing_reference.is_file():
    load_healing_reference(_local_healing_reference)

EQUIPMENT_UIDS = set()
_local_equip_catalog = HERE.parent/'src/data/equipmentCatalog.json'
if _local_equip_catalog.is_file():
    try:
        EQUIPMENT_UIDS = {
            int(row['uid'])
            for row in json.loads(_local_equip_catalog.read_text(encoding='utf-8')).get('items', [])
            if isinstance(row.get('uid'), int) and row['uid'] > 0
        }
    except Exception:
        EQUIPMENT_UIDS = set()


def mastery_presets_packet(body):
    """Decodifica 0x12341e6b: todos os presets de Maestria do personagem (nodeNumber -> nível 1..10)."""
    if not body:
        return None
    try:
        top = decoder.protobuf(body)
    except Exception:
        return None
    presets = []
    for raw_pr in top.get(1, []):
        if not isinstance(raw_pr, (bytes, bytearray)):
            continue
        pr = decoder.protobuf(bytes(raw_pr))
        pid = pr.get(1, [0])[0] if pr.get(1) and isinstance(pr.get(1)[0], int) else 0
        raw_name = pr.get(2, [b''])[0] if pr.get(2) else b''
        name = bytes(raw_name).decode('utf-8', 'ignore').strip() if isinstance(raw_name, (bytes, bytearray)) else ''
        weapons = {}
        for raw_w in pr.get(3, []):
            if not isinstance(raw_w, (bytes, bytearray)):
                continue
            w = decoder.protobuf(bytes(raw_w))
            wid = w.get(1, [0])[0] if w.get(1) and isinstance(w.get(1)[0], int) else 0
            nodes = {}
            for raw_n in w.get(2, []):
                if not isinstance(raw_n, (bytes, bytearray)):
                    continue
                n = decoder.protobuf(bytes(raw_n))
                nnum = n.get(1, [0])[0] if n.get(1) and isinstance(n.get(1)[0], int) else 0
                raw_lvl = n.get(2, [0])[0] if n.get(2) and isinstance(n.get(2)[0], int) else 0
                lvl = raw_lvl >> 1
                if 10000 <= nnum <= 11000 and 1 <= lvl <= 10:
                    nodes[str(nnum)] = lvl
            if wid > 0 and nodes:
                weapons[str(wid)] = nodes
        unified_nodes = []
        for raw_u in pr.get(4, []):
            if not isinstance(raw_u, (bytes, bytearray)):
                continue
            u = decoder.protobuf(bytes(raw_u))
            unum = u.get(2, [0])[0] if u.get(2) and isinstance(u.get(2)[0], int) else 0
            if 30000 <= unum <= 31000:
                unified_nodes.append(unum)
        if weapons:
            presets.append({'id': pid, 'name': name or f'Preset {pid}', 'weapons': weapons, 'unifiedNodes': unified_nodes})
    return {'presets': presets} if presets else None


def build_presets_packet(body):
    """Decodifica 0x1234683a: presets de Build (nome, pontos de atributo, sockets de runa)."""
    if not body:
        return None
    try:
        top = decoder.protobuf(body)
    except Exception:
        return None
    active_idx = top.get(1, [0])[0] if top.get(1) and isinstance(top.get(1)[0], int) else 0
    presets = []
    for idx, raw_pr in enumerate(top.get(2, [])):
        if not isinstance(raw_pr, (bytes, bytearray)):
            continue
        pr = decoder.protobuf(bytes(raw_pr))
        raw_name = pr.get(2, [b''])[0] if pr.get(2) else b''
        name = bytes(raw_name).decode('utf-8', 'ignore').strip() if isinstance(raw_name, (bytes, bytearray)) else ''
        rune_sockets = []
        for raw_rs in pr.get(31, []):
            if not isinstance(raw_rs, (bytes, bytearray)):
                continue
            rs = decoder.protobuf(bytes(raw_rs))
            slot_id = rs.get(1, [0])[0] if rs.get(1) and isinstance(rs.get(1)[0], int) else 0
            sock_idx = rs.get(2, [0])[0] if rs.get(2) and isinstance(rs.get(2)[0], int) else 0
            color_id = rs.get(3, [0])[0] if rs.get(3) and isinstance(rs.get(3)[0], int) else 0
            inst_id = None
            if rs.get(4) and isinstance(rs.get(4)[0], (bytes, bytearray)):
                sub4 = decoder.protobuf(bytes(rs.get(4)[0]))
                if sub4.get(1) and isinstance(sub4.get(1)[0], int):
                    inst_id = str(sub4.get(1)[0])
            rune_sockets.append({'slot': slot_id, 'socket': sock_idx, 'color': color_id, 'instanceId': inst_id})
        presets.append({
            'index': idx,
            'name': name or f'Preset {idx + 1}',
            'runeSocketsCount': len(rune_sockets),
            'runeSockets': rune_sockets,
        })
    return {'activeIndex': active_idx, 'presets': presets} if presets else None


def inventory_items(opcode, body):
    """Detecta itens de equipamento na Bolsa/Armazém em pacotes de login ou movimentação (ex.: 0x12347e50)."""
    if not EQUIPMENT_UIDS or not body:
        return None
    found = set()

    def walk(data, depth=0):
        if depth > 6 or not data:
            return
        try:
            fields = decoder.protobuf(data)
        except (ValueError, TypeError, IndexError):
            return
        for values in fields.values():
            for value in values:
                if isinstance(value, int):
                    if value in EQUIPMENT_UIDS:
                        found.add(value)
                    zz = decoder.zigzag(value)
                    if zz != value and zz in EQUIPMENT_UIDS:
                        found.add(zz)
                elif isinstance(value, bytes) and 2 <= len(value) <= 262144:
                    if len(value) >= 16 and value[0] == 0x78 and value[1] in (0x01, 0x5e, 0x9c, 0xda):
                        try:
                            walk(zlib.decompress(value), depth + 1)
                        except Exception:
                            pass
                    walk(value, depth + 1)

    walk(body)
    min_needed = 1 if opcode in (0x12347e50, 0x12347f79) else 2
    if len(found) < min_needed:
        return None
    return dict(opcode=hex(opcode), itemUids=sorted(found))


def emit(value):
    print(json.dumps(value, ensure_ascii=True), flush=True)


def is_loopback(address):
    """Reconhece os dois formatos que o Windows expõe para loopback.

    O ExitLag normalmente usa 127.0.0.1, mas algumas instalações expõem ::1.
    O decodificador atual é IPv4; ainda assim, reconhecer ::1 evita declarar a
    captura como ausente e deixa o diagnóstico útil para o próximo fallback.
    """
    return str(address).split('%')[0] in ('127.0.0.1', '::1')


def is_ipv4(value):
    if not value or ':' in str(value):
        return False
    parts = str(value).split('.')
    return len(parts) == 4 and all(p.isdigit() and 0 <= int(p) <= 255 for p in parts)


def endpoint_layers(snapshot):
    """Separa presença do jogo, túnel local e rota direta IPv4 sem inspecionar tráfego amplo."""
    tcp = snapshot.get('tcp') or []
    if isinstance(tcp, dict):
        tcp = [tcp]
    loopback = [row for row in tcp if is_loopback(row.get('LocalAddress')) and is_loopback(row.get('RemoteAddress'))]
    ipv4_loopback = [row for row in loopback if row.get('LocalAddress') == row.get('RemoteAddress') == '127.0.0.1']
    # Conexões diretas IPv4 do TL.exe (sem ExitLag); ignora HTTP/HTTPS (80/443) de launcher/telemetria.
    direct = [
        row for row in tcp
        if row not in loopback
        and is_ipv4(row.get('LocalAddress'))
        and is_ipv4(row.get('RemoteAddress'))
        and int(row.get('RemotePort', 0)) not in (80, 443)
    ]
    return loopback, ipv4_loopback, direct


def readiness_message(pids, loopback, ipv4_loopback, direct, capture_mode='loopback'):
    if not pids:
        return 'Aguardando o Throne and Liberty abrir.'
    if capture_mode == 'loopback' and ipv4_loopback:
        return 'Conectado ao jogo (via ExitLag / túnel local). Aguardando combate ou login.'
    if capture_mode == 'direct' and direct:
        return 'Conectado ao jogo (conexão direta). Aguardando combate ou login.'
    if loopback:
        return 'Túnel local IPv6 detectado; aguardando o fallback compatível de captura.'
    if direct:
        return 'Conexão direta do TL detectada. Preparando leitura…'
    return 'TL aberto, aguardando entrar no servidor do jogo.'


def extract_ipv4_packet(frame, link_type):
    """Extrai o payload IPv4 de frames DLT_NULL (0 = Loopback) ou DLT_EN10MB (1 = Ethernet/Wi-Fi)."""
    if link_type == 0:
        return frame[4:] if len(frame) >= 24 else None
    if link_type == 1:
        if len(frame) < 34:
            return None
        ethertype = struct.unpack_from('!H', frame, 12)[0]
        offset = 14
        if ethertype == 0x8100 and len(frame) >= 38:
            ethertype = struct.unpack_from('!H', frame, 16)[0]
            offset = 18
        if ethertype != 0x0800:
            return None
        return frame[offset:]
    return None


def select_capture_device(devices, ipv4_loopback, direct):
    """Escolhe automaticamente Loopback (ExitLag) ou placa física (conexão direta)."""
    loopback_dev = next((d for d in devices if 'Loopback' in d['name']), None)
    if ipv4_loopback:
        if not loopback_dev:
            raise ValueError('Driver Npcap sem suporte a Loopback. Reinstale o Npcap marcando "Support loopback traffic".')
        return 'loopback', loopback_dev, ipv4_loopback
    if direct:
        local_ips = {str(e['LocalAddress']) for e in direct if e.get('LocalAddress')}
        direct_dev = next(
            (d for d in devices if 'Loopback' not in d['name'] and any(ip in (d.get('ipv4s') or ()) for ip in local_ips)),
            None,
        )
        if direct_dev:
            matched = [e for e in direct if str(e.get('LocalAddress')) in (direct_dev.get('ipv4s') or ())]
            return 'direct', direct_dev, matched or direct
    if loopback_dev:
        return 'loopback', loopback_dev, []
    # Sem Loopback instalado, tenta a primeira placa física com IPv4 válido (ex.: aguardando TL abrir direto)
    fallback_dev = next(
        (d for d in devices if any(not ip.startswith('127.') and not ip.startswith('169.254.') for ip in (d.get('ipv4s') or ()))),
        None,
    )
    if fallback_dev:
        return 'direct', fallback_dev, []
    raise ValueError('Nenhuma interface de rede Npcap disponível. Verifique a instalação do Npcap.')


def player_identity(body, opcode=0x1234787f):
    return decoder.player_identity(body, opcode)


def packet_details(opcode, body, server_to_client):
    """Dados brutos locais; inteiros grandes permanecem strings no JSON."""
    def fields(data, depth=0):
        try:
            parsed = decoder.protobuf(data)
        except (ValueError, TypeError, IndexError):
            return {}
        result = {}
        for key, values in list(parsed.items())[:128]:
            items = []
            for value in values[:32]:
                if isinstance(value, int):
                    items.append(value if abs(value) <= 2**53-1 else str(value))
                else:
                    item = dict(hex=value[:256].hex(), bytes=len(value), hexTruncated=len(value)>256)
                    if depth < 3 and 0 < len(value) <= 4096:
                        nested = fields(value, depth+1)
                        if nested: item['fields'] = nested
                    items.append(item)
            result[str(key)] = items
        return result
    return dict(opcode=hex(opcode), bytes=len(body), bodyHex=body[:16384].hex(), truncated=len(body)>16384,
                direction='server-to-client' if server_to_client else 'client-to-server', fields=fields(body[:16384]))


# O diagnóstico de roster é opt-in e propositalmente não conserva corpo bruto.
# Ele serve apenas para encontrar um futuro decoder que una entidade e nome.
KNOWN_PROTOCOL_OPCODES = {
    0x12346e77, 0x12347e7d, 0x12347e7f, 0x123444dd, 0x12344437,
    0x12344a7b, 0x12344a7c, 0x12344a7d, 0x12346f6d, 0x12346f18,
    0x12346f69, 0x12346f6b, 0x12346f68, 0x1234446c, 0x1234444a,
    0x1234787f, 0x1234787d, 0x12344a63, 0x12344a70, 0x12344a7f,
    0x12344a62,
}


def roster_observation(opcode, body):
    """Resumo limitado de pacote candidato a roster, sem bodyHex nem valores binários.

    Um candidato exige pelo menos um inteiro no intervalo de entidade e um texto
    curto tipo nome. Isto não confirma semântica de roster; somente orienta uma
    coleta controlada e não deve rotular uma origem no medidor.
    """
    try:
        ids, names = set(), set()
        def walk(data, depth=0):
            if depth > 3 or len(data) > 4096 or len(ids) >= 32 or len(names) >= 8:
                return
            for values in decoder.protobuf(data).values():
                for value in values[:32]:
                    if isinstance(value, int):
                        if 0 < value < 2**53: ids.add(value)
                    elif isinstance(value, bytes) and value:
                        if len(value) <= 96:
                            try:
                                text = value.decode('utf-8')
                            except UnicodeDecodeError:
                                text = ''
                            # Exclui controle, frases e blobs; ainda aceita nomes Unicode do jogo.
                            if 2 <= len(text) <= 64 and text == text.strip() and text.isprintable() and ' ' not in text and any(char.isalpha() for char in text):
                                names.add(text)
                        if len(value) <= 4096:
                            try: walk(value, depth+1)
                            except (ValueError, TypeError, IndexError): pass
        walk(body)
        if not ids or not names:
            return None
        return dict(opcode=hex(opcode), bytes=len(body), entityIds=sorted(ids)[:32], names=sorted(names)[:8])
    except (ValueError, TypeError, IndexError):
        return None


def entity_state(body):
    """Delta da entidade. Estado 2 + campo 5 vazio é um candidato de morte, ainda experimental."""
    try:
        f = decoder.protobuf(body)
        if len(f.get(1, [])) != 1 or not isinstance(f[1][0], int) or not 0 < f[1][0] < 2**53:
            return None
        if len(f.get(2, [])) != 1 or not isinstance(f[2][0], bytes):
            return None
        delta = decoder.protobuf(f[2][0])
        state = None
        if len(delta.get(4, [])) == 1 and isinstance(delta[4][0], bytes):
            code = decoder.protobuf(delta[4][0]).get(1, [])
            if len(code) == 1 and isinstance(code[0], int): state = code[0]
        return dict(targetId=f[1][0], stateCode=state,
                    deathCandidate=state == 2 and delta.get(5) == [b''])
    except (ValueError, TypeError, IndexError, KeyError):
        return None


def damage_life_signal(fields):
    """Flag 7=1: acerto fatal observado em NPCs e na morte informada de 31/10.

    O campo 9 positivo só rearma após um novo acerto contra o personagem;
    não expõe HP como métrica validada nem estima cura efetiva.
    """
    alive = False
    values = fields.get(9, [])
    if len(values) == 1 and isinstance(values[0], bytes) and values[0]:
        try:
            nested = decoder.protobuf(values[0]).get(1, [])
            alive = len(nested) == 1 and isinstance(nested[0], int) and 0 < decoder.zigzag(nested[0]) < 2**53
        except (ValueError, TypeError, IndexError):
            pass
    dead = fields.get(7) == [1]
    return dict(deathCandidate=dead, aliveCandidate=alive and not dead)


def npc_identity(body):
    """Spawn 0x12346f68: entidade em 3; UID de template duplicado em 4/32 (zigzag)."""
    try:
        fields = decoder.protobuf(body)
        if any(key not in fields or len(fields[key]) != 1 or not isinstance(fields[key][0], int) for key in (3, 4, 32)):
            return None
        source, uid = fields[3][0], decoder.zigzag(fields[4][0])
        if not 0 < source < 2**53 or not 0 < uid < 2**53 or decoder.zigzag(fields[32][0]) != uid:
            return None
        return dict(sourceId=source, npcId=uid)
    except (ValueError, TypeError, IndexError, KeyError):
        return None


def periodic_healing(body):
    """Cura periódica bruta; origem e alvo são preservados separadamente."""
    fields = decoder.protobuf(body)
    if any(key not in fields or len(fields[key]) != 1 or not isinstance(fields[key][0], int) for key in (1, 2, 3, 4, 5)):
        return None
    effect = decoder.zigzag(fields[1][0])
    skill = decoder.zigzag(fields[5][0])
    amount = decoder.zigzag(fields[3][0])
    if HEALING_EFFECTS.get(str(effect), {}).get('group') not in ('Continuous_Heal', 'Intervallic_Heal') or skill not in HEALING_SKILLS or amount <= 0:
        return None
    source, target = fields[4][0], fields[2][0]
    if not 0 < source < 2**53 or not 0 < target < 2**53:
        return None
    return dict(healing=amount, effectId=effect, skillId=skill, sourceId=source, targetId=target,
                coverage='self-periodic' if source == target else 'external-periodic')


def effect_observation(body, opcode):
    """Conserva efeitos sem classificação, sem somá-los como cura ou dano."""
    f = decoder.protobuf(body)
    source_key, amount_key, skill_key = (4, 3, 5) if opcode == 0x12344a63 else (3, 5, 10)
    keys = (1, 2, source_key, amount_key, skill_key)
    if any(len(f.get(k, [])) != 1 or not isinstance(f[k][0], int) for k in keys):
        return None
    if not 0 < f[source_key][0] < 2**53 or not 0 < f[2][0] < 2**53:
        return None
    return dict(sourceId=f[source_key][0], targetId=f[2][0], effectId=decoder.zigzag(f[1][0]),
                skillId=decoder.zigzag(f[skill_key][0]), observedAmount=decoder.zigzag(f[amount_key][0]))


def vampiric_healing(body):
    """Cura instantânea, incluindo vampirismo: valor observado, sem estimar dano."""
    fields = decoder.protobuf(body)
    if any(key not in fields or len(fields[key]) != 1 or not isinstance(fields[key][0], int) for key in (1, 2, 3, 5, 10)):
        return None
    effect = decoder.zigzag(fields[1][0])
    skill = decoder.zigzag(fields[10][0])
    amount = decoder.zigzag(fields[5][0])
    if HEALING_EFFECTS.get(str(effect), {}).get('group') != 'Instant_Heal' or skill not in HEALING_SKILLS or amount <= 0:
        return None
    source, target = fields[3][0], fields[2][0]
    if not 0 < source < 2**53 or not 0 < target < 2**53 or (effect == 939538607 and source != target):
        return None
    return dict(healing=amount, effectId=effect, skillId=skill, sourceId=source, targetId=target,
                coverage='external-instant' if source != target else 'self-lifesteal' if effect == 939538607 else 'self-instant')


class Stream:
    def __init__(self, connection_id=None, server_to_client=False, roster_diagnostic=False):
        self.connection_id = connection_id
        self.server_to_client = server_to_client
        self.expected = None
        self.pending = {}
        self.buffer = bytearray()
        self.aligned = False
        self.length_key = None
        self.gap_since = None
        self.roster_diagnostic = roster_diagnostic
        self.roster_budget = 128

    def feed(self, sequence, payload, now):
        global _LAST_LOGIN_7F79, _LAST_PRESETS_683A
        # TCP usa sequência de 32 bits; manter continuidade após o contador dar a volta.
        if self.expected is not None:
            sequence = self.expected + ((sequence - self.expected + 2**31) % 2**32) - 2**31
        self.expected = sequence if self.expected is None else self.expected
        if sequence+len(payload) <= self.expected:
            return
        self.pending[sequence] = payload
        for seq in sorted(list(self.pending)):
            if seq > self.expected:
                break
            chunk = self.pending.pop(seq)
            self.buffer.extend(chunk[max(0,self.expected-seq):])
            self.expected = max(self.expected, seq+len(chunk))
        if self.pending:
            if self.gap_since is None:
                self.gap_since = now
            if now-self.gap_since > 2:
                raise ValueError('Lacuna na captura TCP. Reinicie a leitura para evitar dados incompletos.')
        else:
            self.gap_since = None
        if len(self.buffer) > 2*1024*1024:
            raise ValueError('Buffer do protocolo excedeu o limite.')
        if not self.aligned:
            # A captura pode começar no meio de uma mensagem.
            for offset in range(max(0,len(self.buffer)-7)):
                key = decoder.frame_key(self.buffer, offset)
                if key is not None:
                    del self.buffer[:offset]
                    self.aligned = True
                    self.length_key = key
                    break
            if not self.aligned:
                if len(self.buffer) > 1048584:
                    raise ValueError('Protocolo local não reconhecido nesta conexão.')
                return
        while len(self.buffer) >= 8:
            encoded, opcode = struct.unpack_from('<II', self.buffer)
            length = encoded ^ self.length_key
            if not 8 <= length <= 1048576 or opcode >> 16 != 0x1234:
                raise ValueError('Mudança de formato no fluxo local. Captura interrompida.')
            if len(self.buffer) < length:
                break
            frame = bytes(self.buffer[:length]); del self.buffer[:length]
            for stamp,opcode,body in decoder.frames(frame,Counter(),lambda _:now, length_key=self.length_key):
                if self.roster_diagnostic and self.server_to_client and self.roster_budget and opcode not in KNOWN_PROTOCOL_OPCODES:
                    observation = roster_observation(opcode, body)
                    if observation:
                        self.roster_budget -= 1
                        emit(dict(type='roster-observation', time=stamp, connectionId=self.connection_id, **observation))
                if opcode in (0x12346e77, 0x12347e7d, 0x12347e7f, 0x123444dd, 0x12344437) and self.server_to_client:
                    stats = decoder.character_stats(opcode, body)
                    if stats:
                        emit(dict(type='character-stats', time=stamp, connectionId=self.connection_id, **stats,
                                  raw=packet_details(opcode, body, self.server_to_client)))
                if opcode in (0x12344a7b, 0x12344a7c, 0x12344a7d) and self.server_to_client:
                    buff = decoder.buff_state(opcode, body)
                    if buff:
                        emit(dict(type='buff', event=dict(time=stamp, connectionId=self.connection_id, **buff),
                                  raw=packet_details(opcode, body, self.server_to_client)))
                    continue
                if opcode == 0x12346f6d and self.server_to_client:
                    state = entity_state(body)
                    if state:
                        emit(dict(type='entity-state', time=stamp, connectionId=self.connection_id, **state,
                                  raw=packet_details(opcode, body, self.server_to_client)))
                    equip = decoder.entity_equipment(opcode, body)
                    if equip:
                        emit(dict(type='entity-equipment', time=stamp, connectionId=self.connection_id, **equip))
                    continue
                if opcode == 0x12346f79 and self.server_to_client:
                    equip = decoder.entity_equipment(opcode, body)
                    if equip:
                        emit(dict(type='entity-equipment', time=stamp, connectionId=self.connection_id, **equip))
                    continue
                if self.server_to_client and opcode == 0x12341e6b:
                    mp = mastery_presets_packet(body)
                    if mp:
                        emit(dict(type='mastery-presets', time=stamp, connectionId=self.connection_id, **mp))
                    continue
                if self.server_to_client and opcode == 0x1234683a:
                    if login_decoder:
                        _LAST_PRESETS_683A = login_decoder.decode_presets_683a(decoder, body)
                        if _LAST_PRESETS_683A:
                            resolved = login_decoder.resolve_build_presets(_LAST_LOGIN_7F79, _LAST_PRESETS_683A)
                            emit(dict(type='build-presets', time=stamp, connectionId=self.connection_id, activeIndex=_LAST_PRESETS_683A.get('activeIndex', 0), presets=resolved))
                    else:
                        bp = build_presets_packet(body)
                        if bp:
                            emit(dict(type='build-presets', time=stamp, connectionId=self.connection_id, **bp))
                    continue
                if self.server_to_client and opcode == 0x12347f79 and login_decoder:
                    new_login = login_decoder.decode_login_7f79(decoder, body)
                    if new_login:
                        prev_name = (_LAST_LOGIN_7F79 or {}).get('playerName') or ''
                        new_name = new_login.get('playerName') or ''
                        if new_name and prev_name and new_name != prev_name:
                            _LAST_PRESETS_683A = None
                        _LAST_LOGIN_7F79 = new_login
                        if _LAST_LOGIN_7F79.get('ownedUids'):
                            emit(dict(
                                type='inventory-items',
                                time=stamp,
                                connectionId=self.connection_id,
                                opcode='0x12347f79',
                                itemUids=_LAST_LOGIN_7F79['ownedUids'],
                            ))
                        if _LAST_LOGIN_7F79.get('itemDetails'):
                            emit(dict(
                                type='item-details',
                                time=stamp,
                                connectionId=self.connection_id,
                                playerName=new_name,
                                itemDetails=_LAST_LOGIN_7F79['itemDetails'],
                                skillCoreSets=_LAST_LOGIN_7F79.get('skillCoreSets', []),
                            ))
                        if _LAST_PRESETS_683A:
                            resolved = login_decoder.resolve_build_presets(_LAST_LOGIN_7F79, _LAST_PRESETS_683A)
                            emit(dict(type='build-presets', time=stamp, connectionId=self.connection_id, activeIndex=_LAST_PRESETS_683A.get('activeIndex', 0), presets=resolved))
                    continue
                if opcode in (0x12346f18, 0x12346f69, 0x12346f6b) and self.server_to_client:
                    f = decoder.protobuf(body)
                    entity = f.get(1, [])
                    if len(entity) == 1 and isinstance(entity[0], int) and 0 < entity[0] < 2**53:
                        emit(dict(type='entity-state', time=stamp, connectionId=self.connection_id, targetId=entity[0],
                                  raw=packet_details(opcode, body, self.server_to_client)))
                    continue
                if opcode == 0x12346f68 and self.server_to_client:
                    npc = npc_identity(body)
                    if npc:
                        emit(dict(type='npc', time=stamp, connectionId=self.connection_id, **npc))
                    continue
                if opcode == 0x1234446c and self.server_to_client:
                    transition = decoder.combat_transition(body)
                    if transition:
                        emit(dict(type='combat-state', time=stamp, connectionId=self.connection_id, **transition,
                                  raw=packet_details(opcode, body, self.server_to_client)))
                    continue
                if opcode == 0x1234444a and self.server_to_client:
                    source = decoder.local_player_entity(body)
                    if source is not None:
                        emit(dict(type='local-player', sourceId=source, time=stamp, connectionId=self.connection_id,
                                  raw=packet_details(opcode, body, self.server_to_client)))
                    continue
                if opcode in (0x1234787f, 0x1234787d) and self.server_to_client:
                    identity = player_identity(body, opcode)
                    if identity:
                        emit(dict(type='identity', time=stamp, connectionId=self.connection_id, **identity))
                    continue
                if opcode == 0x12344a63 and self.server_to_client:
                    healing = periodic_healing(body)
                    if healing:
                        emit(dict(type='healing', event=dict(time=stamp, **healing), connectionId=self.connection_id,
                                  raw=packet_details(opcode, body, self.server_to_client)))
                    else:
                        observation = effect_observation(body, opcode)
                        if observation:
                            emit(dict(type='effect-observation', event=dict(time=stamp, **observation), connectionId=self.connection_id,
                                      raw=packet_details(opcode, body, self.server_to_client)))
                    continue
                if opcode == 0x12344a70 and self.server_to_client:
                    healing = vampiric_healing(body)
                    if healing:
                        emit(dict(type='healing', event=dict(time=stamp, **healing), connectionId=self.connection_id,
                                  raw=packet_details(opcode, body, self.server_to_client)))
                    else:
                        observation = effect_observation(body, opcode)
                        if observation:
                            emit(dict(type='effect-observation', event=dict(time=stamp, **observation), connectionId=self.connection_id,
                                      raw=packet_details(opcode, body, self.server_to_client)))
                    continue
                if opcode not in (0x12344a7f,0x12344a62):
                    continue
                # A mesma família de opcode contém variantes de estado que não
                # obedecem ao payload protobuf de dano. Elas aparecem no meio
                # do fluxo normal e não podem invalidar a conexão inteira.
                # Só uma mensagem cuja estrutura de dano foi comprovada gera
                # evento; as demais são descartadas individualmente.
                try:
                    fields = decoder.protobuf(body)
                    if opcode == 0x12344a7f and all(k in fields for k in (2,3,5,15)):
                        amount = decoder.protobuf(fields[5][0])
                        if 1 not in amount:
                            continue
                        event = dict(time=stamp,damage=decoder.zigzag(amount[1][0]),
                                     skillId=decoder.zigzag(fields[15][0]), sourceId=fields[3][0], targetId=fields[2][0],
                                     criticalCandidate=fields.get(6,[None])[0] == 6,
                                     heavyCandidate=fields.get(19,[0])[0])
                    elif opcode == 0x12344a62 and all(k in fields for k in (2,3,4,7)):
                        event = dict(time=stamp,damage=decoder.zigzag(fields[3][0]),
                                     skillId=decoder.zigzag(fields[7][0]),sourceId=fields[4][0],targetId=fields[2][0],
                                     criticalCandidate=False,heavyCandidate=0)
                    else:
                        continue
                except (ValueError, IndexError, KeyError, TypeError):
                    continue
                life = damage_life_signal(fields) if opcode == 0x12344a7f and self.server_to_client else {}
                emit(dict(type='damage' if event['damage'] > 0 else 'combat-observation',event=event, connectionId=self.connection_id, **life,
                          raw=packet_details(opcode, body, self.server_to_client)))


class PendingConnections:
    """Retém o início do túnel até o inventário confirmar que a porta cliente pertence ao TL."""
    def __init__(self, server_ports, limit=2*1024*1024):
        self.server_ports = set(server_ports)
        self.rows = {}
        self.size = 0
        self.limit = limit

    def offer(self, a, b, seq, payload, at):
        if not payload or (self.server_ports and a not in self.server_ports and b not in self.server_ports): return
        pair = ((b, a) if a in self.server_ports else (a, b)) if self.server_ports else tuple(sorted((a,b)))
        if pair not in self.rows and len(self.rows) >= 16 or self.size+len(payload) > self.limit:
            raise ValueError('Início de conexão excedeu o buffer de validação do TL.')
        self.rows.setdefault(pair, []).append((a,b,seq,payload,at))
        self.size += len(payload)

    def drain(self, pair):
        rows = self.rows.pop(pair if self.server_ports else tuple(sorted(pair)), [])
        self.size -= sum(len(row[3]) for row in rows)
        return rows

    def expire(self, at):
        for pair, rows in list(self.rows.items()):
            if rows and at-rows[0][4] > 5: self.drain(pair)


def live(reference_server_ports=(), follow=False, roster_diagnostic=False):
    api,directory = capture.load_api()
    api.pcap_datalink.restype = C.c_int
    api.pcap_datalink.argtypes = [C.c_void_p]
    devices = capture.interfaces(api)
    data = capture.endpoints()
    local, decodable_local, direct = endpoint_layers(data)
    capture_mode, device, active_rows = select_capture_device(devices, decodable_local, direct)
    if capture_mode == 'loopback':
        if follow and not reference_server_ports and active_rows:
            reference_server_ports = tuple(sorted({int(e['RemotePort']) for e in active_rows}))
        if not active_rows and not reference_server_ports and not follow:
            raise ValueError('Conexão do TL não encontrada. Abra o jogo para iniciar a captura.')
        if reference_server_ports and not all(isinstance(port, int) and 0 < port < 65536 for port in reference_server_ports):
            raise ValueError('Porta de referência inválida.')
        expression = ('tcp and host 127.0.0.1 and ('+' or '.join(f'port {port}' for port in reference_server_ports)+')') if reference_server_ports else 'tcp and host 127.0.0.1' if follow else capture.filter_expression(dict(tcp=local,udp=[]))
    else:
        reference_server_ports = tuple(sorted({int(e['RemotePort']) for e in active_rows})) if active_rows else ()
        expression = capture.filter_expression(dict(tcp=active_rows, udp=[])) if active_rows else 'tcp and port 0'
    error = C.create_string_buffer(256)
    handle = api.pcap_open_live(device['name'].encode(),65535,0,100,error)
    if not handle:
        raise ValueError(error.value.decode(errors='replace'))
    try:
        program = capture.Program()
        if api.pcap_compile(handle,C.byref(program),expression.encode(),1,0xffffffff):
            raise ValueError(api.pcap_geterr(handle).decode(errors='replace'))
        try:
            if api.pcap_setfilter(handle,C.byref(program)):
                raise ValueError('Falha ao filtrar conexões do TL.')
        finally:
            api.pcap_freecode(C.byref(program))
        if api.pcap_setnonblock(handle,1,error):
            raise ValueError(error.value.decode(errors='replace'))
        link = api.pcap_datalink(handle)
        if link not in (0, 1):
            raise ValueError(f'Formato de interface não suportado: {link}')
        streams = {}
        pending_connections = PendingConnections(reference_server_ports)
        connections = {(int(e['LocalPort']), int(e['RemotePort'])): uuid4().hex for e in active_rows}
        # Nem toda conexão local pertencente ao processo é o fluxo de jogo.
        # Um canal de autenticação/telemetria pode parecer um frame no meio da
        # captura e não deve encerrar o leitor de dano inteiro.
        stream_failures = {}
        rejected_streams = set()
        game_pids = tuple(sorted(data['pids']))
        last_packet_signal = 0.0
        updates = deque(maxlen=1)
        stop_watch = Event()
        def watch_connections():
            while not stop_watch.wait(2):
                try:
                    snapshot = capture.endpoints()
                    watched_local, watched_decodable, watched_direct = endpoint_layers(snapshot)
                    updates.append((tuple(sorted(snapshot['pids'])), watched_local, watched_decodable, watched_direct))
                except Exception:
                    # O encerramento real também é detectado por FIN/RST; repetir o inventário.
                    continue
        Thread(target=watch_connections, daemon=True).start()
        def retire(pair):
            connection = connections.pop(pair, None)
            streams.pop(pair, None); streams.pop(pair[::-1], None)
            for stream_key in (pair, pair[::-1]):
                stream_failures.pop(stream_key, None)
                rejected_streams.discard(stream_key)
            if connection:
                emit(dict(type='connection-closed', connectionId=connection, time=time.time()))
        def consume(a, b, seq, payload, at):
            nonlocal last_packet_signal
            server_to_client = (b,a) in connections
            pair = (b,a) if server_to_client else (a,b)
            connection = connections.get(pair)
            stream_key = (a,b)
            if connection and payload and stream_key not in rejected_streams:
                # O primeiro pacote do túnel é um gatilho de saúde, não uma
                # prova de dano. Isso separa "túnel existe" de "protocolo
                # decodificado" e permite que a interface tente as próximas
                # estratégias de identidade sem depender de um botão manual.
                if at - last_packet_signal >= 1:
                    last_packet_signal = at
                    emit(dict(type='capture-traffic', time=at, connectionId=connection,
                              direction='server-to-client' if server_to_client else 'client-to-server', bytes=len(payload)))
                try:
                    streams.setdefault(stream_key,Stream(connection, server_to_client, roster_diagnostic)).feed(seq,payload,at)
                except ValueError as error:
                    failures = stream_failures.get(stream_key, 0) + 1
                    stream_failures[stream_key] = failures
                    # Uma única falha pode ser a captura ter iniciado no meio de
                    # uma mensagem: reinicia só o parser daquela direção. Após
                    # a segunda, o canal é ignorado até fechar/reconectar.
                    streams.pop(stream_key, None)
                    if failures >= 2:
                        rejected_streams.add(stream_key)
                    emit(dict(type='capture-channel-rejected', connectionId=connection, time=at,
                              attempts=failures, message='Canal ignorado: formato não reconhecido pelo protocolo do TL.'))
        tunnel_ready = bool(active_rows)
        emit(dict(type='status', state='live' if tunnel_ready else 'starting',
                  message=readiness_message(game_pids, local, decodable_local, direct, capture_mode)))
        while True:
            if updates:
                refreshed_pids, refreshed_local, refreshed_loopback, refreshed_direct = updates.pop()
                # Se o jogador alternar entre conexão direta e ExitLag (ou abrir o jogo sem ExitLag enquanto estávamos esperando no Loopback),
                # reinicia o worker limpo para abrir o adaptador correto.
                if (capture_mode == 'loopback' and not refreshed_loopback and refreshed_direct) or (capture_mode == 'direct' and refreshed_loopback):
                    raise ValueError('Modo de conexão alterado; reconectando captura…')
                refreshed = refreshed_loopback if capture_mode == 'loopback' else [
                    e for e in refreshed_direct if str(e.get('LocalAddress')) in (device.get('ipv4s') or ())
                ]
                if capture_mode == 'direct' and refreshed_direct and not refreshed:
                    raise ValueError('Modo de conexão alterado; reconectando captura…')
                refreshed_ports = tuple(sorted({int(e['RemotePort']) for e in refreshed}))
                changed_process = refreshed_pids != game_pids
                discovering = follow and not reference_server_ports
                changed_tunnel = bool(refreshed_ports and (reference_server_ports or follow) and refreshed_ports != tuple(reference_server_ports))
                if changed_process or changed_tunnel:
                    for pair in list(connections): retire(pair)
                    streams.clear()
                    game_pids = refreshed_pids
                    if (reference_server_ports or follow) and refreshed_ports: reference_server_ports = refreshed_ports
                    # Outro PID com a mesma porta pode já ter enviado o início
                    # do fluxo. Só drenar após validar o novo par no inventário.
                    if changed_tunnel and not discovering:
                        pending_connections = PendingConnections(reference_server_ports)
                pairs = {(int(e['LocalPort']), int(e['RemotePort'])) for e in refreshed}
                valid_streams = pairs | {pair[::-1] for pair in pairs}
                rejected_streams.intersection_update(valid_streams)
                for stream_key in list(stream_failures):
                    if stream_key not in valid_streams: stream_failures.pop(stream_key, None)
                now_tunnel_ready = bool(refreshed)
                if now_tunnel_ready != tunnel_ready or changed_process:
                    tunnel_ready = now_tunnel_ready
                    emit(dict(type='status', state='live' if tunnel_ready else 'starting',
                              message=readiness_message(refreshed_pids, refreshed_local, refreshed_loopback, refreshed_direct, capture_mode)))
                if pairs != set(connections) or changed_process or changed_tunnel:
                    for pair in list(connections):
                        if pair not in pairs:
                            retire(pair)
                    if not refreshed and not reference_server_ports and not follow:
                        raise ValueError('Conexão local do TL não encontrada. Aguardando reconexão.')
                    if capture_mode == 'direct':
                        expression = capture.filter_expression(dict(tcp=refreshed, udp=[])) if refreshed else 'tcp and port 0'
                    elif not reference_server_ports or changed_tunnel:
                        expression = ('tcp and host 127.0.0.1 and ('+' or '.join(f'port {port}' for port in reference_server_ports)+')') if reference_server_ports else capture.filter_expression(dict(tcp=refreshed, udp=[]))
                    else:
                        expression = None
                    if expression:
                        program = capture.Program()
                        if api.pcap_compile(handle, C.byref(program), expression.encode(), 1, 0xffffffff):
                            raise ValueError(api.pcap_geterr(handle).decode(errors='replace'))
                        try:
                            if api.pcap_setfilter(handle, C.byref(program)):
                                raise ValueError('Falha ao atualizar conexões do TL.')
                        finally:
                            api.pcap_freecode(C.byref(program))
                    for pair in pairs:
                        connections.setdefault(pair, uuid4().hex)
                        for buffered in pending_connections.drain(pair): consume(*buffered)
                    if discovering and reference_server_ports:
                        pending_connections = PendingConnections(reference_server_ports)
            header,pointer = C.c_void_p(),C.c_void_p()
            result = api.pcap_next_ex(handle,C.byref(header),C.byref(pointer))
            if result == 0:
                time.sleep(.01)
                continue
            if result != 1:
                raise ValueError(api.pcap_geterr(handle).decode(errors='replace'))
            # pcap_pkthdr Windows: timeval com dois longs de 32 bits, seguido de caplen.
            seconds, micros, size, _wire = struct.unpack('<IIII',C.string_at(header,16))
            if not 4 <= size <= 65535:
                raise ValueError('Cabeçalho Npcap incompatível.')
            raw = extract_ipv4_packet(C.string_at(pointer, size), link)
            if not raw or len(raw) < 20 or raw[0] >> 4 != 4 or raw[9] != 6:
                continue
            if struct.unpack_from('!H',raw,6)[0] & 0x3fff:
                continue
            tcp = raw[(raw[0]&15)*4:struct.unpack_from('!H',raw,2)[0]]
            if len(tcp) < 20:
                continue
            a,b,seq = struct.unpack_from('!HHI',tcp)
            if capture_mode == 'loopback' and (reference_server_ports or follow) and raw[12:20] != b'\x7f\x00\x00\x01'*2:
                continue
            server_to_client = (b, a) in connections
            pair = (b, a) if server_to_client else (a, b)
            if reference_server_ports and tcp[13] & 2 and not tcp[13] & 16:
                candidate_pair = (b,a) if a in reference_server_ports else (a,b)
                pending_connections.drain(candidate_pair)
                if candidate_pair in connections: retire(candidate_pair)
                pair = candidate_pair
            connection = connections.get(pair)
            if not connection:
                if reference_server_ports or follow:
                    pending_connections.expire(seconds+micros/1e6)
                    if tcp[13] & 5:
                        pending_connections.drain((b,a) if a in reference_server_ports else (a,b))
                    else:
                        try: pending_connections.offer(a,b,seq,tcp[(tcp[12]>>4)*4:],seconds+micros/1e6)
                        except ValueError:
                            if reference_server_ports: raise
                continue
            payload = tcp[(tcp[12]>>4)*4:]
            consume(a,b,seq,payload,seconds+micros/1e6)
            if tcp[13] & 5:
                retire(pair)
    finally:
        if 'stop_watch' in locals():
            stop_watch.set()
        api.pcap_close(handle)
        directory.close()


def replay(path, speed):
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    events = sorted(data.get('damageCandidates',[]),key=lambda e:e['time'])
    # Análises v1 tinham atacante/alvo invertidos; não reproduzir atribuição errada.
    if data.get('damageSchemaVersion', 1) < 2:
        if any('targetId' not in event for event in events):
            raise ValueError('Captura antiga sem ID do atacante. Reanalise o PCAP antes de reproduzir.')
        events = [dict(event, sourceId=event['targetId'], targetId=event['sourceId']) for event in events]
    if not events:
        raise ValueError('Arquivo sem damageCandidates para reproduzir.')
    emit(dict(type='status',state='replay',message='Reprodução de captura; não é dano ao vivo.'))
    emit(dict(type='sources',ids=sorted(set(e['sourceId'] for e in events)),time=events[0]['time']))
    for identity in data.get('identities', []):
        emit(dict(type='identity', sourceId=identity.get('sourceId'), name=identity.get('name')))
    time.sleep(3)
    previous = events[0]['time']
    for event in events:
        time.sleep(max(0,event['time']-previous)/speed)
        previous = event['time']
        emit(dict(type='damage',event=event))
    emit(dict(type='status',state='stopped',message='Reprodução concluída.'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--replay')
    parser.add_argument('--speed',type=float,default=1)
    parser.add_argument('--healing-reference', type=Path)
    parser.add_argument('--follow-loopback-server', action='store_true')
    parser.add_argument('--roster-diagnostic', action='store_true')
    args = parser.parse_args()
    try:
        if args.healing_reference:
            load_healing_reference(args.healing_reference)
        if args.replay:
            if not .1 <= args.speed <= 1000:
                raise ValueError('Velocidade de reprodução inválida.')
            replay(args.replay,args.speed)
        else:
            ports = tuple(sorted({int(e['RemotePort']) for e in capture.endpoints()['tcp'] if e['LocalAddress'] == e['RemoteAddress'] == '127.0.0.1'})) if args.follow_loopback_server else ()
            live(ports, follow=args.follow_loopback_server, roster_diagnostic=args.roster_diagnostic)
    except KeyboardInterrupt:
        pass
    except Exception as error:
        emit(dict(type='status',state='error',message=str(error)))
        raise SystemExit(1)
