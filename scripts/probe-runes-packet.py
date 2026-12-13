"""Captura passiva temporária de opcodes para identificar pacotes de Runas e Artefatos."""
import ctypes as C
import importlib.util
import json
from pathlib import Path
import struct
import sys
import time

HERE = Path(__file__).resolve().parent
OUT_FILE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "rune_probe.jsonl"

def load_mod(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m

worker = load_mod("tl_worker", "npcap-overlay-worker.py")
decoder = worker.decoder
capture = worker.capture

# Ignora opcodes de spam de combate/movimento/buff para deixar o log cristalino
NOISE_OPCODES = {
    0x12344a7b, 0x12344a7c, 0x12344a7d, 0x12344a63, 0x12344a70, 0x12344a7f,
    0x12346f6d, 0x12346f68, 0x12346f18, 0x12346f69, 0x12346f6b, 0x1234446c,
    0x1234444a, 0x1234787f, 0x1234787d, 0x12347a78, 0x12346f7c, 0x12344a72,
    0x12344a78, 0x12346f79,
}

def summarize_pb(data, depth=0):
    if depth > 4 or not data:
        return {}
    out = {}
    try:
        fields = decoder.protobuf(data)
    except Exception:
        return {}
    for k, vals in fields.items():
        svals = []
        for v in vals[:12]:
            if isinstance(v, int):
                svals.append(v)
            elif isinstance(v, (bytes, bytearray)):
                sub = summarize_pb(bytes(v), depth + 1)
                if sub:
                    svals.append(sub)
                else:
                    svals.append(f"bytes({len(v)}):{bytes(v[:16]).hex()}")
        if svals:
            out[str(k)] = svals if len(svals) > 1 else svals[0]
    return out

out_fh = OUT_FILE.open("w", encoding="utf-8")

orig_frames = decoder.frames
def hooked_frames(*args, **kwargs):
    depth = args[3] if len(args) > 3 else kwargs.get("depth", 0)
    res = list(orig_frames(*args, **kwargs))
    if depth == 0:
        for stamp, opcode, body in res:
            if opcode in NOISE_OPCODES:
                continue
            is_rune_or_inv = (opcode >> 8) in (0x123471, 0x12347f, 0x12347e) or len(body) >= 300
            if not is_rune_or_inv:
                continue
            rec = {
                "t": round(stamp, 3),
                "op": hex(opcode),
                "len": len(body),
                "hex": body.hex() if (opcode >> 8) == 0x123471 else None,
                "pb": summarize_pb(body) if len(body) <= 65536 else {"big_bytes": len(body), "head_pb": summarize_pb(body[:4096])},
            }
            out_fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
            out_fh.flush()
            print(f"[{time.strftime('%H:%M:%S')}] op={hex(opcode)} len={len(body)}", flush=True)
    return res

worker.emit = lambda payload: None
decoder.frames = hooked_frames
print(f"PROBE_READY out={OUT_FILE}", flush=True)
worker.live((), follow=True, roster_diagnostic=False)
