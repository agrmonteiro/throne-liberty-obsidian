"""Descobre opcodes de equipamentos, skills e maestrias equipados cruzando pacotes com o catálogo local.

Carrega os UIDs permanentes de:
  - reference/datamine/<build>/equipment-reference.json.gz (itens equipáveis)
  - reference/datamine/<build>/skill-reference.json.gz (habilidades)
  - reference/datamine/<build>/mastery-reference.json.gz (nós de maestria)

Captura frames server-to-client no túnel local do TL (somente leitura) e reporta
quais opcodes contêm UIDs reais de equipamentos, skills ou maestrias e em qual
caminho protobuf eles aparecem. Ideal para rodar por 15-20s enquanto troca uma
peça, altera uma skill ou ativa/desativa um nó de maestria.
"""
import argparse
from collections import Counter, defaultdict
import ctypes as C
import gzip
import importlib.util
import json
from pathlib import Path
import struct
import zlib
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


class PktHdr(C.Structure):
    _fields_ = [('sec', C.c_long), ('usec', C.c_long), ('caplen', C.c_uint), ('len', C.c_uint)]


def load_catalog_uids(build: str):
    base = ROOT / 'reference/datamine' / build
    equip_uids = {}
    skill_uids = {}
    mastery_uids = {}

    eq_path = base / 'equipment-reference.json.gz'
    if eq_path.exists():
        with gzip.open(eq_path, 'rt', encoding='utf-8') as f:
            for item in json.load(f).get('items', []):
                uid = item.get('uid')
                if isinstance(uid, int) and uid >= 10000:
                    equip_uids[uid] = f"{item.get('namePt') or item.get('nameEn')} ({item.get('slot')})"

    sk_path = base / 'skill-reference.json.gz'
    if sk_path.exists():
        with gzip.open(sk_path, 'rt', encoding='utf-8') as f:
            data = json.load(f)
            rows = data.get('skills', data.get('items', [])) if isinstance(data, dict) else data
            if isinstance(rows, dict):
                rows = list(rows.values())
            for row in rows:
                if not isinstance(row, dict):
                    continue
                uid = row.get('skillId') or row.get('uid') or row.get('UID') or row.get('id')
                if isinstance(uid, int) and uid >= 100000:
                    name = row.get('namePt') or row.get('nameEn') or row.get('row') or str(uid)
                    skill_uids[uid] = str(name)

    ma_path = base / 'mastery-reference.json.gz'
    if ma_path.exists():
        with gzip.open(ma_path, 'rt', encoding='utf-8') as f:
            data = json.load(f)
            for rec in data.get('records', []):
                if not isinstance(rec, dict):
                    continue
                payload = rec.get('payload') if isinstance(rec.get('payload'), dict) else {}
                uid = (
                    payload.get('NodeNumber') or payload.get('Uid') or payload.get('uid') or payload.get('UID')
                    or payload.get('NodeUid') or payload.get('num')
                )
                if isinstance(uid, int) and uid >= 10000:
                    name = rec.get('namePt') or rec.get('nameEn') or rec.get('row') or str(uid)
                    mastery_uids[uid] = str(name)

    return equip_uids, skill_uids, mastery_uids


def scan_protobuf_ints(body, prefix='', depth=0):
    if depth > 6:
        return
    try:
        fields = dec.protobuf(body)
    except Exception:
        return
    for k, vals in fields.items():
        path = f'{prefix}.{k}' if prefix else str(k)
        for v in vals:
            if isinstance(v, int):
                if v >= 10000:
                    yield path, v, 'raw'
                zz = dec.zigzag(v)
                if zz >= 10000 and zz != v:
                    yield path, zz, 'zigzag'
            elif isinstance(v, bytes) and 2 <= len(v) <= 262144:
                if len(v) >= 16 and v[0] == 0x78 and v[1] in (0x01, 0x5e, 0x9c, 0xda):
                    try:
                        yield from scan_protobuf_ints(zlib.decompress(v), path + '[zlib]', depth + 1)
                    except Exception:
                        pass
                yield from scan_protobuf_ints(v, path, depth + 1)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--build', default='26231302')
    parser.add_argument('--seconds', type=float, default=12.0)
    parser.add_argument('--dry-run', action='store_true', help='Apenas valida o carregamento dos UIDs do catálogo.')
    parser.add_argument('--out', default=str(ROOT / 'docs/coletas/resultados/2026-12-05-equipped-opcode-discovery.json'))
    args = parser.parse_args()

    equip_uids, skill_uids, mastery_uids = load_catalog_uids(args.build)
    print(f'Catálogo carregado ({args.build}): {len(equip_uids)} equipamentos | {len(skill_uids)} skills | {len(mastery_uids)} maestrias')
    if args.dry_run:
        return

    ep = cap.endpoints()
    loop = [e for e in ep.get('tcp', []) if e['LocalAddress'] == '127.0.0.1' and e['RemoteAddress'] == '127.0.0.1']
    if not loop:
        print('TL não está conectado no túnel loopback no momento; nada para capturar.')
        return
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

    buf = bytearray()
    t0 = time.time()
    hdr = C.c_void_p()
    pkt = C.c_void_p()
    while time.time() - t0 < args.seconds:
        r = api.pcap_next_ex(h, C.byref(hdr), C.byref(pkt))
        if r == 1:
            caplen = C.cast(hdr, C.POINTER(PktHdr)).contents.caplen
            raw = C.string_at(pkt, caplen)
            if len(raw) > 44 and struct.unpack('<I', raw[:4])[0] == 2:
                ihl = (raw[4] & 0x0f) * 4
                off = 4 + ihl
                sp, dp = struct.unpack('!HH', raw[off:off + 4])
                thl = ((raw[off + 12] >> 4) & 0x0f) * 4
                if sp == port:
                    buf.extend(raw[off + thl:])
        else:
            time.sleep(0.01)
    api.pcap_close(h)

    key = None
    for off in range(min(4096, max(0, len(buf) - 16))):
        k = dec.frame_key(buf[off:off + 4096], 0)
        if k is not None:
            key = k
            break
    key = key or dec.FRAME_LENGTH_KEYS[-1]

    hits = defaultdict(lambda: {'equipment': [], 'skill': [], 'mastery': []})
    frames_count = 0
    i = 0
    while i + 8 <= len(buf):
        enc, op = struct.unpack_from('<II', buf, i)
        ln = enc ^ key
        if 8 <= ln <= 1048576 and (op >> 16) == 0x1234 and i + ln <= len(buf):
            frame = bytes(buf[i:i + ln])
            try:
                for _, inner_op, body in dec.frames(frame, Counter(), lambda _: 0, length_key=key):
                    frames_count += 1
                    hex_op = hex(inner_op)
                    for path, uid, enc_mode in scan_protobuf_ints(body):
                        if uid in equip_uids and len(hits[hex_op]['equipment']) < 500:
                            hits[hex_op]['equipment'].append({'path': path, 'uid': uid, 'encoding': enc_mode, 'name': equip_uids[uid]})
                        if uid in skill_uids and len(hits[hex_op]['skill']) < 20:
                            hits[hex_op]['skill'].append({'path': path, 'uid': uid, 'encoding': enc_mode, 'name': skill_uids[uid]})
                        if uid in mastery_uids and len(hits[hex_op]['mastery']) < 20:
                            hits[hex_op]['mastery'].append({'path': path, 'uid': uid, 'encoding': enc_mode, 'name': mastery_uids[uid]})
            except Exception:
                pass
            i += ln
        else:
            i += 1

    out_data = {
        'build': args.build,
        'seconds': args.seconds,
        'frameKey': hex(key),
        'framesDecoded': frames_count,
        'catalogSizes': {'equipment': len(equip_uids), 'skill': len(skill_uids), 'mastery': len(mastery_uids)},
        'matchesByOpcode': dict(hits),
    }
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out_data, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f'Frames decodificados: {frames_count} | Opcodes com UIDs do catálogo: {len(hits)}')
    for op, grp in hits.items():
        print(f"  {op}: equip={len(grp['equipment'])} skill={len(grp['skill'])} mastery={len(grp['mastery'])}")


if __name__ == '__main__':
    main()
