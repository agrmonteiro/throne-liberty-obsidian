"""Auditoria passiva (somente leitura) de opcodes não mapeados do TL no túnel local.

Coleta frames server-to-client por alguns segundos, descomprime blocos LZ4
(0x12343987), extrai a estrutura protobuf de cada opcode desconhecido e cruza
com entityIds observados nos opcodes já validados para identificar novos dados
de personagens, monstros/bosses, HP/MP, spawns e atributos por entidade.
"""
import argparse
from collections import Counter, defaultdict
import ctypes as C
import importlib.util
import json
from pathlib import Path
import struct
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def load_mod(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


cap = load_mod('tl_capture', 'teste-npcap-tl.py')
dec = load_mod('tl_decoder', 'analisar-npcap-tl.py')
wrk = load_mod('tl_worker', 'npcap-overlay-worker.py')


class PktHdr(C.Structure):
    _fields_ = [('sec', C.c_long), ('usec', C.c_long), ('caplen', C.c_uint), ('len', C.c_uint)]


def extract_strings_and_ints(body, depth=0):
    strings = []
    ints = []
    schema = {}
    try:
        fields = dec.protobuf(body)
    except Exception:
        return strings, ints, schema
    for k, vals in list(fields.items())[:40]:
        types = set()
        for v in vals[:16]:
            if isinstance(v, int):
                types.add('int')
                if 100_000 <= v <= 2**53 - 1:
                    ints.append((k, v))
            elif isinstance(v, bytes):
                if 2 <= len(v) <= 96:
                    try:
                        txt = v.decode('utf-8')
                        if txt.isprintable() and any(ch.isalpha() for ch in txt):
                            strings.append((k, txt))
                            types.add('str')
                            continue
                    except UnicodeDecodeError:
                        pass
                if depth < 2 and 2 <= len(v) <= 2048:
                    sub_s, sub_i, sub_sch = extract_strings_and_ints(v, depth + 1)
                    if sub_sch:
                        types.add('msg')
                        strings.extend((f'{k}.{sk}', sv) for sk, sv in sub_s)
                        ints.extend((f'{k}.{ik}', iv) for ik, iv in sub_i)
                        continue
                types.add(f'bytes({len(v)})')
        schema[str(k)] = sorted(types)
    return strings, ints, schema


def sample_preview(body):
    try:
        fields = dec.protobuf(body)
    except Exception:
        return {'rawHex': body[:48].hex()}
    out = {}
    for k, vals in list(fields.items())[:12]:
        rendered = []
        for v in vals[:4]:
            if isinstance(v, int):
                rendered.append(v)
            elif isinstance(v, bytes):
                try:
                    txt = v.decode('utf-8')
                    if 1 <= len(txt) <= 64 and txt.isprintable():
                        rendered.append(txt)
                        continue
                except UnicodeDecodeError:
                    pass
                rendered.append(f'<{len(v)}B:{v[:16].hex()}>')
        out[str(k)] = rendered
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--seconds', type=float, default=10.0)
    parser.add_argument('--out', type=str, default=str(ROOT / 'docs/coletas/resultados/2026-12-05-entity-opcode-audit.json'))
    args = parser.parse_args()

    ep = cap.endpoints()
    loop = [e for e in ep.get('tcp', []) if e['LocalAddress'] == '127.0.0.1' and e['RemoteAddress'] == '127.0.0.1']
    if not loop:
        raise SystemExit('Nenhum túnel loopback ativo do TL encontrado.')
    port = int(loop[0]['RemotePort'])

    api, _ = cap.load_api()
    err = C.create_string_buffer(256)
    h = api.pcap_open_live(b'\\Device\\NPF_Loopback', 65535, 0, 100, err)
    if not h:
        raise SystemExit(err.value.decode(errors='replace'))
    prog = cap.Program()
    api.pcap_compile(h, C.byref(prog), f'tcp and host 127.0.0.1 and port {port}'.encode(), 1, 0xffffffff)
    api.pcap_setfilter(h, C.byref(prog))
    api.pcap_freecode(C.byref(prog))
    api.pcap_setnonblock(h, 1, err)

    # Reassemble s2c TCP stream by sequence number
    seq_chunks = {}
    base_seq = None
    t0 = time.time()
    hdr = C.c_void_p()
    pkt = C.c_void_p()
    raw_pkts = 0
    while time.time() - t0 < args.seconds:
        r = api.pcap_next_ex(h, C.byref(hdr), C.byref(pkt))
        if r == 1:
            caplen = C.cast(hdr, C.POINTER(PktHdr)).contents.caplen
            raw = C.string_at(pkt, caplen)
            if len(raw) > 44 and struct.unpack('<I', raw[:4])[0] == 2:
                ihl = (raw[4] & 0x0f) * 4
                off = 4 + ihl
                sp, dp, seq = struct.unpack('!HHI', raw[off:off + 8])
                thl = ((raw[off + 12] >> 4) & 0x0f) * 4
                payload = raw[off + thl:]
                if payload and sp == port:
                    raw_pkts += 1
                    if base_seq is None:
                        base_seq = seq
                    rel = (seq - base_seq) & 0xffffffff
                    if rel < 0x80000000:
                        seq_chunks[rel] = payload
        else:
            time.sleep(0.01)
    api.pcap_close(h)

    buf = bytearray()
    cursor_rel = 0
    for rel in sorted(seq_chunks):
        chunk = seq_chunks[rel]
        if rel > cursor_rel:
            # gap — start fresh segment marker
            buf.extend(chunk)
            cursor_rel = rel + len(chunk)
        else:
            overlap = cursor_rel - rel
            if overlap < len(chunk):
                buf.extend(chunk[overlap:])
                cursor_rel = rel + len(chunk)

    # Detect frame key
    key = None
    for off in range(min(4096, max(0, len(buf) - 16))):
        k = dec.frame_key(buf[off:off + 4096], 0)
        if k is not None:
            key = k
            break
    if key is None:
        key = dec.FRAME_LENGTH_KEYS[-1]

    known_ops = wrk.KNOWN_PROTOCOL_OPCODES
    known_entities = set()
    known_counts = Counter()
    unknown_stats = defaultdict(lambda: {
        'count': 0,
        'minBytes': 10**9,
        'maxBytes': 0,
        'schemas': Counter(),
        'strings': Counter(),
        'entityMatches': 0,
        'sampleEntityFields': Counter(),
        'samples': [],
    })

    all_decoded = []
    i = 0
    while i + 8 <= len(buf):
        enc, op = struct.unpack_from('<II', buf, i)
        ln = enc ^ key
        if 8 <= ln <= 1048576 and (op >> 16) == 0x1234 and i + ln <= len(buf):
            frame = bytes(buf[i:i + ln])
            try:
                for _, inner_op, body in dec.frames(frame, Counter(), lambda _: 0, length_key=key):
                    all_decoded.append((inner_op, body))
            except Exception:
                pass
            i += ln
        else:
            i += 1

    # Pass 1: collect known entity IDs from validated opcodes
    for op, body in all_decoded:
        if op in known_ops:
            known_counts[hex(op)] += 1
            if op in (0x1234787f, 0x1234787d):
                p = dec.player_identity(body, op)
                if p:
                    known_entities.add(p['sourceId'])
            elif op == 0x1234444a:
                s = dec.local_player_entity(body)
                if s:
                    known_entities.add(s)
            elif op in (0x12344a7b, 0x12344a7c, 0x12344a7d):
                b = dec.buff_state(op, body)
                if b:
                    known_entities.add(b['sourceId'])
                    known_entities.add(b['targetId'])
            elif op in (0x12346f68, 0x12346f69, 0x12346f6b, 0x12346f18, 0x12346f6d):
                try:
                    f = dec.protobuf(body)
                    for v in f.get(1, []):
                        if isinstance(v, int) and 100_000 <= v < 2**53:
                            known_entities.add(v)
                except Exception:
                    pass

    # Pass 2: analyze unknown opcodes
    for op, body in all_decoded:
        if op in known_ops:
            continue
        hex_op = hex(op)
        st = unknown_stats[hex_op]
        st['count'] += 1
        st['minBytes'] = min(st['minBytes'], len(body))
        st['maxBytes'] = max(st['maxBytes'], len(body))
        strings, ints, schema = extract_strings_and_ints(body)
        if schema:
            st['schemas'][json.dumps(schema, sort_keys=True)] += 1
        for fk, sv in strings[:8]:
            st['strings'][f'{fk}={sv[:40]}'] += 1
        matched_here = False
        for fk, iv in ints:
            if iv in known_entities:
                matched_here = True
                st['sampleEntityFields'][str(fk)] += 1
        if matched_here:
            st['entityMatches'] += 1
        if len(st['samples']) < 3:
            st['samples'].append({'bytes': len(body), 'preview': sample_preview(body)})

    summary = {
        'capturedSeconds': args.seconds,
        'loopbackPort': port,
        'frameKey': hex(key),
        'rawS2CPackets': raw_pkts,
        'totalBytes': len(buf),
        'totalInnerFrames': len(all_decoded),
        'knownEntitiesSeen': len(known_entities),
        'knownOpcodes': dict(known_counts.most_common()),
        'unknownOpcodes': {
            op: {
                'count': st['count'],
                'minBytes': st['minBytes'],
                'maxBytes': st['maxBytes'],
                'entityMatches': st['entityMatches'],
                'entityFields': dict(st['sampleEntityFields'].most_common(6)),
                'topStrings': dict(st['strings'].most_common(8)),
                'topSchemas': [json.loads(s) for s, _ in st['schemas'].most_common(2)],
                'samples': st['samples'],
            }
            for op, st in sorted(unknown_stats.items(), key=lambda kv: (-kv[1]['entityMatches'], -kv[1]['count']))
        },
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding='utf-8')

    print(f'Key={hex(key)} | pkts={raw_pkts} | frames={len(all_decoded)} | knownEntities={len(known_entities)}')
    print('=== TOP KNOWN OPCODES ===')
    for op, c in known_counts.most_common(12):
        print(f'  {op}: {c}')
    print('=== TOP UNKNOWN OPCODES (sorted by entityMatches, count) ===')
    for op, info in list(summary['unknownOpcodes'].items())[:20]:
        print(
            f"  {op}: count={info['count']} bytes={info['minBytes']}..{info['maxBytes']} "
            f"entityMatches={info['entityMatches']} fields={info['entityFields']} strings={list(info['topStrings'].keys())[:3]}"
        )


if __name__ == '__main__':
    main()
