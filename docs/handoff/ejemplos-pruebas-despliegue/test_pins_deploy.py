import importlib.util, io, json, re, sys, builtins, contextlib
sys.stdout.reconfigure(encoding="utf-8")
spec = importlib.util.spec_from_file_location("d", r"C:/Users/Dante/Desktop/UMBRA/UMBRA_WebContability/deploy_chat_pos.py")
d = importlib.util.module_from_spec(spec); spec.loader.exec_module(d)

# PIN FALSOS solo para la simulación (no son los reales).
FAKE_ADMIN, FAKE_GERENTE = "111111", "222222"
BUNDLE = d.entry_bundle((d.PROJECT / "dist" / "index.html").read_text(encoding="utf-8"))
local_index = (d.PROJECT / "server" / "index.js").read_text(encoding="utf-8")

# Producción simulada = index.js local con el bloque viejo de PIN (con PIN falsos) y sin el import nuevo.
new_block = d.PINS_NEW_BLOCK_RE.search(d.normalize(local_index)).group(0)
old_block = (
    "// PIN de administrador para los endpoints del panel (token simple)\n"
    f"const ADMIN_PIN = process.env.ADMIN_PIN || '{FAKE_ADMIN}'\n"
    "// PIN del gerente: mismo panel, pero sin nada relacionado con gastos\n"
    f"const GERENTE_PIN = process.env.GERENTE_PIN || '{FAKE_GERENTE}'\n"
)
prod_index = d.normalize(local_index).replace(new_block, old_block).replace("import { readPinsFromEnv } from './env-pins.js'\n", "")
prod_index = prod_index.replace("import crypto from 'node:crypto'\n", "", 1) + "// funcion vieja solo de produccion\n"
assert "readPinsFromEnv" not in prod_index and FAKE_GERENTE in prod_index
assert d.normalize(prod_index) != d.normalize(local_index)
EXPECTED_PATCHED = prod_index.replace(old_block, new_block).replace(d.PINS_IMPORT_BEFORE, d.PINS_IMPORT_AFTER, 1)

COMPOSE = (
    "services:\n  pos-api:\n    environment:\n"
    "      - PGUSER=pos_user\n"
    f"      - ADMIN_PIN={FAKE_ADMIN}\n"
    "      - PORT=3000\n"
)

def make_prod():
    return {
        f"{d.REMOTE}/server/index.js": prod_index,
        f"{d.REMOTE}/docker-compose.yml": COMPOSE,
        f"{d.REMOTE}/.env": "PGPASSWORD='x'\n",
    }

class FakeFile:
    def __init__(self, store, path): self.store, self.path = store, path
    def write(self, data): self.store[self.path] = data
    def __enter__(self): return self
    def __exit__(self, *a): return False

class FakeSftp:
    def __init__(self): self.files = {}; self.dirs = []
    def mkdir(self, path, mode=None): self.dirs.append(path)
    def put(self, src, dst): self.files[dst] = src
    def open(self, path, mode="r"): return FakeFile(self.files, path)
    def close(self): pass

class FakeRemote:
    def __init__(self, files=None, container="ADMIN_PIN=presente\nGERENTE_PIN=FALTA", existing=()):
        self.commands = []; self.sftp = FakeSftp(); self.files = files if files is not None else make_prod()
        self.container = container; self.existing = set(existing)
    def read(self, path): return self.files.get(path)
    def close(self): pass
    def sudo(self, script, timeout=300, check=True):
        script = script.replace("'\"'\"'", "'")
        self.commands.append(script)
        if "printenv ADMIN_PIN" in script and "IGUALES" in script: return self.container
        if "stat -c '%a %U %G'" in script: return "644 root root"
        if "&& echo existe" in script:
            name = re.search(r"/server/([\w.-]+)", script).group(1)
            return "existe" if name in self.existing else "no"
        return ""

PUBLIC_OK = {"health": 200}
def install_fakes(files):
    d.remote_text = lambda remote, path: (
        d.normalize(files[re.sub(r"/backups/pos_pins_[0-9_]+", "", path)]) if re.sub(r"/backups/pos_pins_[0-9_]+", "", path) in files else None
    )
    d.public_request = lambda path, method="GET", body=None, headers=None: (PUBLIC_OK["health"], b'{"status":"ok"}')
    d.wait_for_health = lambda: None

def captured(fn, *a, **k):
    buf = io.StringIO(); err = None
    with contextlib.redirect_stdout(buf):
        try: fn(*a, **k)
        except SystemExit as e: err = e
    return buf.getvalue(), err

def no_secrets(text):
    assert FAKE_ADMIN not in text and FAKE_GERENTE not in text, "¡se imprimió un PIN!"

# 1) Preflight bueno (contenedor sin GERENTE_PIN)
fr = FakeRemote(); install_fakes(fr.files)
info = d.remote_preflight_pins(fr)
assert info["problems"] == [], info["problems"]
assert info["patched_index"] == d.normalize(EXPECTED_PATCHED)
assert "// funcion vieja solo de produccion" in info["patched_index"] and "import crypto" not in info["patched_index"], "no debe publicar el index local"
nc = info["new_compose"]
assert f"      - GERENTE_PIN={FAKE_GERENTE}\n" in nc and nc.index("ADMIN_PIN") < nc.index("GERENTE_PIN") < nc.index("PORT=3000")
assert nc.replace(f"      - GERENTE_PIN={FAKE_GERENTE}\n", "") == COMPOSE, "el compose cambió algo más"
print("1 preflight OK: solo cambia el bloque de PIN del index real de producción; compose solo gana la línea GERENTE_PIN")

# 2) Contenedor ya tiene ambos -> no toca compose
fr = FakeRemote(container="ADMIN_PIN=presente\nGERENTE_PIN=presente\nIGUALES=no"); install_fakes(fr.files)
info = d.remote_preflight_pins(fr)
assert info["problems"] == [] and info["new_compose"] is None; print("2 si ya llega GERENTE_PIN, el compose no se toca")

# 3) bloque de PIN de producción editado a mano
files = make_prod(); files[f"{d.REMOTE}/server/index.js"] = prod_index.replace("process.env.GERENTE_PIN ||", "process.env.OTRO_PIN ||")
fr = FakeRemote(files); install_fakes(files)
info = d.remote_preflight_pins(fr)
assert any("bloque de PIN esperado" in p for p in info["problems"]), info["problems"]; print("3 detecta bloque de PIN editado a mano")

# 4) Producción ya tiene el cambio
files = make_prod(); files[f"{d.REMOTE}/server/index.js"] = d.normalize(local_index)
fr = FakeRemote(files); install_fakes(files)
assert any("ya tiene el cambio" in p for p in d.remote_preflight_pins(fr)["problems"]); print("4 detecta cambio ya desplegado")

# 5) Compose sin ADMIN_PIN / con GERENTE_PIN ya / .env con GERENTE_PIN / contenedor sin ADMIN
files = make_prod(); files[f"{d.REMOTE}/docker-compose.yml"] = "services:\n  pos-api:\n    environment:\n      - PORT=3000\n"
fr = FakeRemote(files); install_fakes(files)
assert any("ADMIN_PIN=" in p for p in d.remote_preflight_pins(fr)["problems"]); print("5a detecta compose sin ADMIN_PIN")
files = make_prod(); files[f"{d.REMOTE}/docker-compose.yml"] = COMPOSE + "      - GERENTE_PIN=${GERENTE_PIN}\n"
fr = FakeRemote(files); install_fakes(files)
assert any("ya define GERENTE_PIN" in p for p in d.remote_preflight_pins(fr)["problems"]); print("5b detecta GERENTE_PIN ya en compose")
files = make_prod(); files[f"{d.REMOTE}/.env"] = "GERENTE_PIN=999999\n"
fr = FakeRemote(files); install_fakes(files)
assert any(".env define GERENTE_PIN" in p for p in d.remote_preflight_pins(fr)["problems"]); print("5c detecta .env con GERENTE_PIN sin llegar al contenedor")
fr = FakeRemote(container="ADMIN_PIN=FALTA\nGERENTE_PIN=FALTA"); install_fakes(fr.files)
assert any("no tiene ADMIN_PIN" in p for p in d.remote_preflight_pins(fr)["problems"]); print("5d detecta contenedor sin ADMIN_PIN")
fr = FakeRemote(existing=["env-pins.js"]); install_fakes(fr.files)
assert any("ya existe" in p for p in d.remote_preflight_pins(fr)["problems"]); print("5e detecta archivo nuevo ya existente")
PUBLIC_OK["health"] = 503
fr = FakeRemote(); install_fakes(fr.files)
assert any("/api/health respondió 503" in p for p in d.remote_preflight_pins(fr)["problems"]); print("5f no despliega si la API ya está mal")
PUBLIC_OK["health"] = 200

# 6) PIN no numérico no se escribe en compose
try: d.compose_with_gerente_pin(COMPOSE, "abc'; rm -rf /"); print("ERROR")
except RuntimeError as e: print("6 rechaza PIN no numérico:", e)

# 7) Despliegue completo simulado
seen_sha = []
d.verify_pins = lambda remote, bundle, sha_: seen_sha.append(sha_)
(d.PROJECT / "dist" / "index.html").exists()
d.upload_tree = lambda *a: None
fr = FakeRemote(); install_fakes(fr.files); d.Remote = lambda: fr
builtins.input = lambda *_: "desplegar"
out, err = captured(d.deploy_pins)
assert err is None, (out, err); no_secrets(out)
cmds = "\n".join(fr.commands)
assert "pos_pins_" in cmds and "docker compose config -q" in cmds and d.COMPOSE_RECREATE_API in cmds
assert "force-recreate pos-api pos-umbra" not in cmds and "force-recreate pos-api\n" in cmds + "\n", "solo debe recrear pos-api"
assert re.search(r"install -m 644 -o root -g root \S+/docker-compose\.yml docker-compose\.yml", cmds)
assert cmds.index("cp -a /var/www/pos-umbra/docker-compose.yml") < cmds.index("install -m 644 -o root -g root /tmp/umbra_pos_pins")
sent = {k.split("/")[-1]: v for k, v in fr.sftp.files.items()}
assert sent["index.js"].decode() == d.normalize(EXPECTED_PATCHED), "index.js subido != producción + cambio de PIN"
assert b"funcion vieja solo de produccion" in sent["index.js"] and b"import crypto" not in sent["index.js"]
assert f"GERENTE_PIN={FAKE_GERENTE}".encode() in sent["docker-compose.yml"]
assert "env-pins.js" in sent and "env-pins.test.js" in sent
print("7 deploy_pins simulado OK; subió:", sorted(sent), "| nada de PIN en la salida; solo recrea pos-api")
print("   salida:", " | ".join(l for l in out.splitlines() if l.startswith(("✔", "•", "  Para"))) [:420])

# 8) Cancelar
fr = FakeRemote(); install_fakes(fr.files); d.Remote = lambda: fr
builtins.input = lambda *_: "no"
out, err = captured(d.deploy_pins)
assert err and "Cancelado" in str(err) and not any("mkdir -m 700" in c for c in fr.commands); print("8 cancelar no hace nada")

# 9) Falla la verificación -> reversa automática (server/ y compose)
fr = FakeRemote(); install_fakes(fr.files); d.Remote = lambda: fr
builtins.input = lambda *_: "desplegar"
def boom(remote, bundle, sha_): raise RuntimeError("simulado: API no arranca")
d.verify_pins = boom
out, err = captured(d.deploy_pins)
cmds = "\n".join(fr.commands)
assert err and "regreso a la versión anterior" in str(err), (out, err)
assert 'mv "$stage/server" server' in cmds and 'mv "$stage/docker-compose.yml" docker-compose.yml' in cmds
assert cmds.count(d.COMPOSE_RECREATE_API) == 2, "debe recrear al publicar y al regresar"
no_secrets(out); print("9 si falla la verificación regresa server/ y docker-compose.yml:", str(err))

# 10) Fallo ANTES de publicar -> no cambia nada
fr = FakeRemote(); install_fakes(fr.files); d.Remote = lambda: fr
def put_boom(src, dst): raise OSError("sin espacio")
fr.sftp.put = put_boom
out, err = captured(d.deploy_pins)
assert err and "no se cambió" in str(err) and d.COMPOSE_RECREATE_API not in "\n".join(fr.commands); print("10 fallo al subir: no se recrea nada:", err)

# 11) rollback_pins valida la ruta
fr = FakeRemote()
for bad in [f"{d.BACKUPS}/pos_fallos_20261217_193008", f"{d.BACKUPS}/../etc", "/etc/passwd"]:
    try: d.rollback_pins(fr, bad); print("ERROR aceptó", bad)
    except RuntimeError: pass
d.rollback_pins(fr, f"{d.BACKUPS}/pos_pins_20261217_200000")
print("11 rollback_pins rechaza rutas ajenas y acepta pos_pins_*")

# 12) verify_pins real con API simulada
import importlib
d2 = importlib.util.module_from_spec(spec); spec.loader.exec_module(d2)
files = make_prod(); files[f"{d2.REMOTE}/server/index.js"] = d2.normalize(EXPECTED_PATCHED)
files[f"{d2.REMOTE}/docker-compose.yml"] = COMPOSE + f"      - GERENTE_PIN={FAKE_GERENTE}\n"
fr = FakeRemote(files, container="ADMIN_PIN=presente\nGERENTE_PIN=presente\nIGUALES=no")
d2.remote_text = lambda remote, path: d2.normalize(files[path]) if path in files else None
d2.wait_for_health = lambda: None
called = []
d2.verify_fallos = lambda remote, bundle: called.append(bundle)
out, err = captured(d2.verify_pins, fr, BUNDLE, d2.sha(EXPECTED_PATCHED)); assert err is None and called == [BUNDLE], (out, err); print("12a verify_pins OK")
for name, container, idx, expect in [
    ("falta GERENTE", "ADMIN_PIN=presente\nGERENTE_PIN=FALTA", EXPECTED_PATCHED, "ambos PIN"),
    ("iguales", "ADMIN_PIN=presente\nGERENTE_PIN=presente\nIGUALES=si", EXPECTED_PATCHED, "distintos"),
    ("index viejo", "ADMIN_PIN=presente\nGERENTE_PIN=presente\nIGUALES=no", prod_index, "no coincide"),
]:
    files[f"{d2.REMOTE}/server/index.js"] = d2.normalize(idx)
    fr = FakeRemote(files, container=container)
    try: d2.verify_pins(fr, BUNDLE, d2.sha(EXPECTED_PATCHED)); print("ERROR no detectó", name)
    except RuntimeError as e:
        assert expect in str(e), (name, e); print("12 detecta", name, "->", e)
print("TODO OK")
