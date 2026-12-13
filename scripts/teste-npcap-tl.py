"""Pré-voo e captura passiva filtrada; sem escrever na rede ou no jogo."""
import argparse
import ctypes as C
import ipaddress
import json
import os
from pathlib import Path
import subprocess
import time
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
SCHEDULE = [(0, 'Parado, alvo selecionado, ataque automático desligado'),
            (15, 'Pressione = uma vez (Luar)'), (16, 'Pressione = novamente, durante a recarga se ativou'),
            (35, 'Pressione - uma vez (Umbral)'), (36, 'Pressione - novamente, durante a recarga se ativou'),
            (55, 'Pressione 4 uma vez (Golpe Sombrio)'), (56, 'Pressione 4 novamente'),
            (75, 'Pressione 6 uma vez (Fenda)'), (76, 'Pressione 6 novamente: pode ser uso consecutivo válido'),
            (95, 'Não pressione mais habilidades'), (100, 'Fim: encerre o log de combate')]


class SockAddr(C.Structure):
    _fields_ = [('sa_family', C.c_ushort), ('sa_data', C.c_ubyte * 14)]


class PcapAddr(C.Structure):
    pass


PcapAddr._fields_ = [
    ('next', C.POINTER(PcapAddr)),
    ('addr', C.POINTER(SockAddr)),
    ('netmask', C.c_void_p),
    ('broadaddr', C.c_void_p),
    ('dstaddr', C.c_void_p),
]


class Interface(C.Structure):
    pass


Interface._fields_ = [('next', C.POINTER(Interface)), ('name', C.c_char_p),
                     ('description', C.c_char_p), ('addresses', C.POINTER(PcapAddr)), ('flags', C.c_uint)]


class Program(C.Structure):
    _fields_ = [('length', C.c_uint), ('instructions', C.c_void_p)]


def load_api():
    folder = Path(os.environ['WINDIR']) / 'System32/Npcap'
    directory = os.add_dll_directory(str(folder))
    api = C.CDLL(str(folder / 'wpcap.dll'))
    specs = {
        'pcap_lib_version': (C.c_char_p, []),
        'pcap_findalldevs': (C.c_int, [C.POINTER(C.POINTER(Interface)), C.c_char_p]),
        'pcap_freealldevs': (None, [C.POINTER(Interface)]),
        'pcap_open_live': (C.c_void_p, [C.c_char_p, C.c_int, C.c_int, C.c_int, C.c_char_p]),
        'pcap_open_dead': (C.c_void_p, [C.c_int, C.c_int]),
        'pcap_close': (None, [C.c_void_p]),
        'pcap_compile': (C.c_int, [C.c_void_p, C.POINTER(Program), C.c_char_p, C.c_int, C.c_uint]),
        'pcap_setfilter': (C.c_int, [C.c_void_p, C.POINTER(Program)]),
        'pcap_freecode': (None, [C.POINTER(Program)]),
        'pcap_setnonblock': (C.c_int, [C.c_void_p, C.c_int, C.c_char_p]),
        'pcap_geterr': (C.c_char_p, [C.c_void_p]),
        'pcap_next_ex': (C.c_int, [C.c_void_p, C.POINTER(C.c_void_p), C.POINTER(C.c_void_p)]),
        'pcap_dump_open': (C.c_void_p, [C.c_void_p, C.c_char_p]),
        'pcap_dump': (None, [C.c_void_p, C.c_void_p, C.c_void_p]),
        'pcap_dump_close': (None, [C.c_void_p]),
        'pcap_dump_flush': (C.c_int, [C.c_void_p]),
    }
    for name, (result, arguments) in specs.items():
        fn = getattr(api, name)
        fn.restype, fn.argtypes = result, arguments
    return api, directory


def interfaces(api):
    head = C.POINTER(Interface)()
    error = C.create_string_buffer(256)
    if api.pcap_findalldevs(C.byref(head), error):
        raise RuntimeError(error.value.decode(errors='replace'))
    result = []
    try:
        pointer = head
        while pointer:
            item = pointer.contents
            ipv4s = []
            addr_ptr = item.addresses
            while addr_ptr:
                addr_item = addr_ptr.contents
                if addr_item.addr and addr_item.addr.contents.sa_family == 2:  # AF_INET
                    raw = bytes(addr_item.addr.contents.sa_data[2:6])
                    ipv4s.append('.'.join(str(b) for b in raw))
                addr_ptr = addr_item.next
            result.append(dict(
                name=item.name.decode(),
                description=(item.description or b'').decode(errors='replace'),
                flags=item.flags,
                ipv4s=ipv4s,
            ))
            pointer = item.next
    finally:
        api.pcap_freealldevs(head)
    return result


def _iphlpapi_tcp_established(pids):
    """Lê conexões TCP IPv4 ESTABLISHED diretamente de iphlpapi.dll (GetExtendedTcpTable).

    O Get-NetTCPConnection (WMI/CIM) pode reportar sockets redirecionados pelo ExitLag
    v5.24+ como Closed mesmo enquanto estão ESTABLISHED e trafegando pacotes no loopback.
    """
    if not pids:
        return []
    import socket
    AF_INET = 2
    TCP_TABLE_OWNER_PID_ALL = 5
    MIB_TCP_STATE_ESTAB = 5

    class MIB_TCPROW_OWNER_PID(C.Structure):
        _fields_ = [
            ('dwState', C.c_uint32),
            ('dwLocalAddr', C.c_uint32),
            ('dwLocalPort', C.c_uint32),
            ('dwRemoteAddr', C.c_uint32),
            ('dwRemotePort', C.c_uint32),
            ('dwOwningPid', C.c_uint32),
        ]

    iphlpapi = C.windll.iphlpapi
    iphlpapi.GetExtendedTcpTable.argtypes = [C.c_void_p, C.POINTER(C.c_uint32), C.c_bool, C.c_uint32, C.c_uint32, C.c_uint32]
    iphlpapi.GetExtendedTcpTable.restype = C.c_uint32

    size = C.c_uint32(0)
    iphlpapi.GetExtendedTcpTable(None, C.byref(size), False, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0)
    if size.value <= 4:
        return []
    buf = C.create_string_buffer(size.value)
    if iphlpapi.GetExtendedTcpTable(buf, C.byref(size), False, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0) != 0:
        return []
    count = C.c_uint32.from_buffer(buf, 0).value
    pid_set = {int(p) for p in pids}
    row_size = C.sizeof(MIB_TCPROW_OWNER_PID)
    estab_loopback_peers = set()
    tl_rows = []
    for i in range(count):
        offset = 4 + i * row_size
        if offset + row_size > size.value:
            break
        row = MIB_TCPROW_OWNER_PID.from_buffer(buf, offset)
        local_ip = socket.inet_ntoa(row.dwLocalAddr.to_bytes(4, 'little'))
        remote_ip = socket.inet_ntoa(row.dwRemoteAddr.to_bytes(4, 'little'))
        local_port = socket.ntohs(row.dwLocalPort & 0xffff)
        remote_port = socket.ntohs(row.dwRemotePort & 0xffff)
        if row.dwState == MIB_TCP_STATE_ESTAB and local_ip == '127.0.0.1' and remote_ip == '127.0.0.1':
            estab_loopback_peers.add((local_port, remote_port))
        if row.dwOwningPid in pid_set:
            tl_rows.append((row.dwState, local_ip, local_port, remote_ip, remote_port))
    rows = []
    for st, local_ip, local_port, remote_ip, remote_port in tl_rows:
        # No ExitLag v5.24+, o lado do TL em 127.0.0.1 pode aparecer como CLOSED (1)
        # enquanto o par reverso no processo do ExitLag está ESTABLISHED (5) e trafegando.
        peer_estab = (
            local_ip == '127.0.0.1'
            and remote_ip == '127.0.0.1'
            and (remote_port, local_port) in estab_loopback_peers
        )
        if st != MIB_TCP_STATE_ESTAB and not peer_estab:
            continue
        rows.append(dict(LocalAddress=local_ip, LocalPort=local_port, RemoteAddress=remote_ip, RemotePort=remote_port))
    return rows


def endpoints():
    script = """
$ErrorActionPreference='Stop'
$taskPids=@(Get-Process -Name TL -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
$taskTcp=@(Get-NetTCPConnection -State Established | Where-Object { $_.OwningProcess -in $taskPids } | Select-Object LocalAddress,LocalPort,RemoteAddress,RemotePort)
$taskUdp=@(Get-NetUDPEndpoint | Where-Object { $_.OwningProcess -in $taskPids } | Select-Object LocalAddress,LocalPort)
@{pids=$taskPids;tcp=$taskTcp;udp=$taskUdp} | ConvertTo-Json -Depth 4 -Compress
"""
    r = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-Command', script], capture_output=True, text=True,
                       creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    data = json.loads(r.stdout)
    pids = data.get('pids') or []
    if isinstance(pids, int):
        pids = [pids]
        data['pids'] = pids
    tcp = data.get('tcp') or []
    if isinstance(tcp, dict):
        tcp = [tcp]
    try:
        native = _iphlpapi_tcp_established(pids)
    except Exception:
        native = []
    seen = {(e['LocalAddress'], int(e['LocalPort']), e['RemoteAddress'], int(e['RemotePort'])) for e in tcp}
    for row in native:
        key = (row['LocalAddress'], int(row['LocalPort']), row['RemoteAddress'], int(row['RemotePort']))
        if key not in seen:
            tcp.append(row)
            seen.add(key)
    data['tcp'] = tcp
    return data


def filter_expression(data):
    terms = []
    for e in data['tcp']:
        remote = ipaddress.ip_address(e['RemoteAddress'].split('%')[0])
        terms.append(f"(tcp and host {remote} and port {int(e['LocalPort'])} and port {int(e['RemotePort'])})")
    for e in data['udp']:
        # UDP: Windows expõe porta local, mas não o destino remoto por processo.
        terms.append(f"(udp and port {int(e['LocalPort'])})")
    if not terms:
        raise RuntimeError('TL sem conexões identificadas; não será usada captura ampla como alternativa.')
    return ' or '.join(sorted(set(terms)))


def utc():
    return datetime.now(timezone.utc).isoformat()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--capture', action='store_true', help='Sem esta opção, somente prepara: não captura pacotes.')
    parser.add_argument('--duration', type=int, default=180, choices=range(110,601), metavar='110..600', help='Janela de captura filtrada, em segundos.')
    parser.add_argument('--device', action='append', help='Nome exato retornado no pré-voo; repetir para várias interfaces.')
    parser.add_argument('--follow-endpoints', action='store_true', help='Atualiza a cada 2 s o filtro com novas conexões do processo TL; útil ao relogar.')
    args = parser.parse_args()
    api, directory = load_api()
    devices = interfaces(api)
    data = endpoints()
    expression = filter_expression(data)
    # Compilar em handle offline verifica a sintaxe sem abrir interface de rede.
    dead = api.pcap_open_dead(1, 65535)
    if not dead:
        raise RuntimeError('Não foi possível criar validador offline.')
    program = Program()
    try:
        if api.pcap_compile(dead, C.byref(program), expression.encode(), 1, 0xffffffff):
            raise RuntimeError(api.pcap_geterr(dead).decode(errors='replace'))
        api.pcap_freecode(C.byref(program))
    finally:
        api.pcap_close(dead)
    out = ROOT / 'capturas_treinamento/npcap_tl' / datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    out.mkdir(parents=True)
    manifest = dict(status='preparado_sem_captura', preparedAtUtc=utc(),
                    npcapVersion=api.pcap_lib_version().decode(), endpoints=data,
                    filter=expression, interfaces=devices, manualScheduleReference=SCHEDULE,
                    captureDurationSec=args.duration, requestedDurationSec=args.duration, macroTriggerUtc=None,
                    followEndpoints=bool(args.follow_endpoints), endpointFilterRefreshes=[],
                    limitations=['Filtro por endpoints, não atribuição perfeita de pacotes por processo.',
                                 'Conexões novas após o pré-voo podem ficar fora do filtro.',
                                 'ExitLag pode encapsular tráfego e impedir sua visibilidade na interface física.',
                                 'Pacotes duplicados entre interfaces não equivalem a eventos duplicados.'])
    path = out / 'manifest.json'
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(output=str(out), status=manifest['status'], interfaces=devices,
                          tcpEndpoints=len(data['tcp']), udpEndpoints=len(data['udp']), filterValidated=True), ensure_ascii=True), flush=True)
    if not args.capture:
        return
    selected = [d for d in devices if d['name'] in args.device] if args.device else [
        d for d in devices if d['flags'] & 2 and (not d['flags'] & 32 or d['flags'] & 1)]
    if not selected or (args.device and len(selected) != len(set(args.device))):
        raise RuntimeError('Interface solicitada não encontrada.')
    opened = []
    error = C.create_string_buffer(256)
    manifest['startedAtUtc'] = utc()
    try:
        for index, d in enumerate(selected):
            handle = api.pcap_open_live(d['name'].encode(), 65535, 0, 100, error)
            if not handle:
                manifest.setdefault('interfaceErrors', []).append(dict(name=d['name'], error=error.value.decode(errors='replace')))
                continue
            try:
                program = Program()
                if api.pcap_compile(handle, C.byref(program), expression.encode(), 1, 0xffffffff):
                    raise RuntimeError(api.pcap_geterr(handle).decode(errors='replace'))
                try:
                    if api.pcap_setfilter(handle, C.byref(program)):
                        raise RuntimeError(api.pcap_geterr(handle).decode(errors='replace'))
                finally:
                    api.pcap_freecode(C.byref(program))
                if api.pcap_setnonblock(handle, 1, error):
                    raise RuntimeError(error.value.decode(errors='replace'))
                file = out / f'interface-{index}.pcap'
                dump = api.pcap_dump_open(handle, os.fsencode(file))
                if not dump:
                    raise RuntimeError(api.pcap_geterr(handle).decode(errors='replace'))
            except Exception:
                api.pcap_close(handle)
                raise
            opened.append(dict(handle=handle, dump=dump, file=file, name=d['name'], packets=0))
        if not opened:
            raise RuntimeError('Nenhuma interface disponível. Não haverá captura sem filtro.')
        manifest['status'] = 'capturando'
        snapshot_path = out / 'endpoint-snapshots.jsonl'
        snapshot_path.write_text(json.dumps(dict(timeUtc=utc(), elapsedSec=0, endpoints=data), ensure_ascii=False)+'\n', encoding='utf-8')
        active_filter = expression

        def update_filter(next_expression):
            for item in opened:
                program = Program()
                if api.pcap_compile(item['handle'], C.byref(program), next_expression.encode(), 1, 0xffffffff):
                    raise RuntimeError(api.pcap_geterr(item['handle']).decode(errors='replace'))
                try:
                    if api.pcap_setfilter(item['handle'], C.byref(program)):
                        raise RuntimeError(api.pcap_geterr(item['handle']).decode(errors='replace'))
                finally:
                    api.pcap_freecode(C.byref(program))

        start = time.monotonic()
        next_endpoint_refresh = start + 2
        markers = []
        print('Captura ativa. Acione a macro Razer uma vez; alinhar o disparo real pelo video.', flush=True)
        while time.monotonic()-start < args.duration:
            now = time.monotonic()
            if args.follow_endpoints and now >= next_endpoint_refresh:
                next_endpoint_refresh = now + 2
                try:
                    next_data = endpoints()
                    if next_data['tcp'] or next_data['udp']:
                        next_expression = filter_expression(next_data)
                        if next_expression != active_filter:
                            update_filter(next_expression)
                            active_filter = next_expression
                            manifest['filter'] = active_filter
                            refresh = dict(timeUtc=utc(), elapsedSec=now-start, endpoints=next_data)
                            manifest['endpointFilterRefreshes'].append(dict(timeUtc=refresh['timeUtc'], elapsedSec=refresh['elapsedSec'], tcp=len(next_data['tcp']), udp=len(next_data['udp'])))
                            with snapshot_path.open('a', encoding='utf-8') as snapshot_file:
                                snapshot_file.write(json.dumps(refresh, ensure_ascii=False)+'\n')
                except Exception as refresh_error:
                    manifest.setdefault('endpointRefreshErrors', []).append(dict(timeUtc=utc(), error=str(refresh_error)))
            for item in opened:
                for _ in range(100):
                    header, payload = C.c_void_p(), C.c_void_p()
                    status = api.pcap_next_ex(item['handle'], C.byref(header), C.byref(payload))
                    if status == 0:
                        break
                    if status != 1:
                        raise RuntimeError(api.pcap_geterr(item['handle']).decode(errors='replace'))
                    api.pcap_dump(item['dump'], header, payload)
                    item['packets'] += 1
                api.pcap_dump_flush(item['dump'])
                if item['file'].stat().st_size > 25*1024*1024:
                    raise RuntimeError('Limite de 25 MiB por interface atingido; coleta encerrada.')
            time.sleep(.01)
        markers.append(dict(elapsedSec=time.monotonic()-start, utc=utc(), cue='Fim da janela de captura; nao e o horario do fim da macro'))
        print(json.dumps(markers[-1], ensure_ascii=True), flush=True)
        manifest.update(status='captura_concluida', markers=markers, elapsedSec=time.monotonic()-start)
    except BaseException as e:
        manifest.update(status='captura_interrompida', error=str(e))
        raise
    finally:
        manifest['endedAtUtc'] = utc()
        manifest['files'] = []
        for item in opened:
            api.pcap_dump_close(item['dump'])
            api.pcap_close(item['handle'])
            manifest['files'].append(dict(name=item['name'], file=str(item['file']), packets=item['packets'], bytes=item['file'].stat().st_size))
        path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
        directory.close()


if __name__ == '__main__':
    main()
