"""
Captura 100% dos pacotes de login (server-to-client, SEM truncamento) em login-bundle.jsonl
para datamine offline definitivo de Configurações de Combate, Equipamentos, Artefatos,
Runas, Habilidades/Especializações, Núcleos de Habilidade, Maestrias e Guardião.
"""
import importlib.util
import json
from pathlib import Path
import sys
import time

HERE = Path(__file__).resolve().parent
DEFAULT_OUT = Path.home() / "AppData/Roaming/tier2-command-lab/data/login-bundle.jsonl"
OUT_FILE = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
OUT_FILE.parent.mkdir(parents=True, exist_ok=True)

def load_mod(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m

worker = load_mod("tl_worker", "npcap-overlay-worker.py")
decoder = worker.decoder

# Filtra apenas spam contínuo de movimento/combate/buffs de terceiros no mundo
WORLD_SPAM = {
    0x12347a78, 0x12346f3e, 0x12344474, 0x12344a7b, 0x12344a7c, 0x12344a7d,
    0x12346f6d, 0x12346f68, 0x12346f7c, 0x12344a72, 0x12344a7a, 0x12347a7c,
    0x12347a7b, 0x12346f21, 0x12346f52, 0x12346f7a, 0x12346f36, 0x12347a6a,
    0x12347d83, 0x12347f73, 0x12347f74,
}

out_fh = OUT_FILE.open("w", encoding="utf-8")
packet_count = 0

orig_frames = decoder.frames
def hooked_frames(*args, **kwargs):
    global packet_count
    depth = args[3] if len(args) > 3 else kwargs.get("depth", 0)
    res = list(orig_frames(*args, **kwargs))
    if depth == 0:
        for stamp, opcode, body in res:
            if opcode in WORLD_SPAM:
                continue
            packet_count += 1
            rec = {
                "i": packet_count,
                "t": round(stamp, 3),
                "op": hex(opcode),
                "len": len(body),
                "hex": body.hex(),
            }
            out_fh.write(json.dumps(rec) + "\n")
            out_fh.flush()
            if len(body) >= 80 or opcode in (0x12341e6b, 0x1234683a, 0x12347f79):
                print(f"[{time.strftime('%H:%M:%S')}] #{packet_count} op={hex(opcode)} len={len(body)}", flush=True)
    return res

worker.emit = lambda payload: None
decoder.frames = hooked_frames
print(f"LOGIN_BUNDLE_READY out={OUT_FILE}", flush=True)
worker.live((), follow=True, roster_diagnostic=False)
