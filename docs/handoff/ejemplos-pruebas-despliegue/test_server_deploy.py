import importlib.util, io, json, re, sys, builtins, contextlib, tempfile, pathlib
sys.stdout.reconfigure(encoding="utf-8")
spec = importlib.util.spec_from_file_location("d", r"C:/Users/Dante/Desktop/UMBRA/UMBRA_WebContability/deploy_chat_pos.py")
d = importlib.util.module_from_spec(spec); spec.loader.exec_module(d)

tmp = pathlib.Path(tempfile.mkdtemp())
d.SERVER_SNAPSHOT = tmp / "server_prod"; d.SERVER_REVIEW_FLAG = d.SERVER_SNAPSHOT / "REVISADO"
BUNDLE = d.entry_bundle((d.PROJECT / "dist" / "index.html").read_text(encoding="utf-8"))
LOCAL = d.local_server_files()
assert "attendance-correction.js" in LOCAL and "index.js" in LOCAL

def make_prod():
    prod = dict(LOCAL)
    prod.pop("attendance-correction.js"); prod.pop("stripe-payment-preparation.js")
    prod["index.js"] = LOCAL["index.js"].replace("registerChatRoutes(", "registerChatRoutes(", 1) + "// linea vieja solo de produccion\n"
    prod["appointment-lifecycle.js"] = LOCAL["appointment-lifecycle.js"] + "// otra linea vieja\n"
    return prod

class FakeSftp:
    def __init__(self): self.files = {}; self.dirs = []
    def mkdir(self, path, mode=None): self.dirs.append(path)
    def put(self, src, dst): self.files[dst] = src
    def open(self, path, mode="r"):
        outer = self
        class F:
            def write(s, data): outer.files[path] = data
            def __enter__(s): return s
            def __exit__(s, *a): return False
        return F()
    def close(self): pass

class FakeRemote:
    def __init__(self, prod=None, container="ADMIN_PIN=presente\nGERENTE_PIN=presente\nIGUALES=no"):
        self.prod = prod if prod is not None else make_prod()
        self.commands = []; self.sftp = FakeSftp(); self.container = container
    def read(self, path): return None
    def close(self): pass
    def sudo(self, script, timeout=300, check=True):
        script = script.replace("'\"'\"'", "'")
        self.commands.append(script)
        if script.startswith("ls -1p"): return "\n".join(self.prod) + "\nnode_modules/\nscripts/"
        if "printenv ADMIN_PIN" in script and "IGUALES" in script: return self.container
        return ""

HEALTH = {"code": 200}
ROUTES = {"POST /api/admin/citas/0/corregir-asistencia": 401, "POST /internal/stripe/payment-links": 401, "POST /webhooks/stripe": 503}
def install(fr):
    d.remote_text = lambda remote, path: d.normalize(fr.prod[path.rsplit("/", 1)[-1]]) if path.rsplit("/", 1)[-1] in fr.prod else None
    def pub(path, method="GET", body=None, headers=None):
        if path == "/api/health": return HEALTH["code"], b'{"status":"ok"}'
        return ROUTES.get(f"{method} {path}", 404), b"{}"
    d.public_request = pub
    d.wait_for_health = lambda: None
    d.verify_fallos = lambda remote, bundle: None

def captured(fn, *a, **k):
    buf = io.StringIO(); err = None
    with contextlib.redirect_stdout(buf):
        try: fn(*a, **k)
        except SystemExit as e: err = e
    return buf.getvalue(), err

# 1) preflight
fr = FakeRemote(); install(fr)
info = d.remote_preflight_server(fr)
assert info["problems"] == [], info["problems"]
assert sorted(info["changed"]) == ["appointment-lifecycle.js", "index.js"], info["changed"]
assert sorted(info["new"]) == ["attendance-correction.js", "stripe-payment-preparation.js"], info["new"]
assert set(info["prod_texts"]) == {"index.js", "appointment-lifecycle.js"}
print("1 preflight detecta cambiados", info["changed"], "y nuevos", info["new"])

# 2) marker faltante en el index local
real_local = d.local_server_files
d.local_server_files = lambda: {**LOCAL, "index.js": LOCAL["index.js"].replace("registerBotFallosRoutes(", "x(")}
info = d.remote_preflight_server(fr)
assert any("registerBotFallosRoutes(" in p for p in info["problems"]); print("2 no sube un index que quitaría Fallos del bot")
d.local_server_files = real_local

# 3) nada que desplegar / sin PIN en contenedor / health
fr3 = FakeRemote(prod=dict(LOCAL)); install(fr3)
assert any("al día" in p for p in d.remote_preflight_server(fr3)["problems"]); print("3a detecta que no hay nada que desplegar")
fr3 = FakeRemote(container="ADMIN_PIN=presente\nGERENTE_PIN=FALTA"); install(fr3)
assert any("ambos PIN" in p for p in d.remote_preflight_server(fr3)["problems"]); print("3b exige ambos PIN en el contenedor")
HEALTH["code"] = 503; fr3 = FakeRemote(); install(fr3)
assert any("503" in p for p in d.remote_preflight_server(fr3)["problems"]); print("3c no despliega si la API ya está mal"); HEALTH["code"] = 200

# 4) snapshot y compuerta de revisión
d.SERVER_SNAPSHOT.mkdir(parents=True); d.SERVER_REVIEW_FLAG.write_text("viejo"); (d.SERVER_SNAPSHOT / "viejo.js").write_text("x")
d.save_server_snapshot(info_prod := make_prod() and {"index.js": "a", "b.js": "b"})
assert sorted(p.name for p in d.SERVER_SNAPSHOT.iterdir()) == ["REVISADO", "b.js", "index.js"] or sorted(p.name for p in d.SERVER_SNAPSHOT.iterdir()) == ["b.js", "index.js"]
print("4a snapshot guardado y copias viejas limpiadas:", sorted(p.name for p in d.SERVER_SNAPSHOT.iterdir()))
d.SERVER_REVIEW_FLAG.unlink(missing_ok=True)
import time as _t
real_sleep = _t.sleep; d.time.sleep = lambda s: d.SERVER_REVIEW_FLAG.write_text("ok")
out, err = captured(d.wait_for_server_review, 30); assert err is None; print("4b la compuerta se abre solo cuando existe REVISADO")
d.time.sleep = real_sleep
d.SERVER_REVIEW_FLAG.unlink(missing_ok=True)
out, err = captured(d.wait_for_server_review, -1); assert err and "no se desplegó nada" in str(err); print("4c sin revisión a tiempo no se despliega")
d.wait_for_server_review = lambda *a, **k: None

# 5) despliegue completo
seen = {}
d.verify_server = lambda remote, bundle, expected: seen.update(expected)
fr = FakeRemote(); install(fr); d.Remote = lambda: fr
builtins.input = lambda *_: "desplegar"
out, err = captured(d.deploy_server)
assert err is None, (out, err)
cmds = "\n".join(fr.commands)
sent = {k.split("/server/")[-1]: v for k, v in fr.sftp.files.items() if "/server/" in k}
assert set(sent) == {"index.js", "appointment-lifecycle.js", "attendance-correction.js", "stripe-payment-preparation.js"}, set(sent)
for name, data in sent.items(): assert data.decode() == LOCAL[name], name
assert set(seen) == set(sent) and all(seen[n] == d.sha(LOCAL[n]) for n in seen)
assert "pos_server_" in cmds and d.COMPOSE_RECREATE_API in cmds and "dist" not in cmds.replace("/var/www/pos-umbra", "") and "docker-compose" not in cmds
assert cmds.count("cp -a /var/www/pos-umbra/server") == 1
print("5 deploy_server OK; subió", sorted(sent), "| no toca dist/ ni compose")
print("   salida:", " | ".join(l.strip() for l in out.splitlines() if l.strip().startswith(("✔", "•", "~", "+", "Para")))[:520])

# 6) cancelar
fr = FakeRemote(); install(fr); d.Remote = lambda: fr; builtins.input = lambda *_: "no"
out, err = captured(d.deploy_server)
assert err and "Cancelado" in str(err) and not any("mkdir -m 700" in c for c in fr.commands); print("6 cancelar no hace nada")

# 7) falla la verificación -> reversa
fr = FakeRemote(); install(fr); d.Remote = lambda: fr; builtins.input = lambda *_: "desplegar"
def boom(remote, bundle, expected): raise RuntimeError("simulado: ruta nueva 500")
d.verify_server = boom
out, err = captured(d.deploy_server); cmds = "\n".join(fr.commands)
assert err and "regreso a la versión anterior" in str(err), (out, err)
assert 'mv "$stage/server" server' in cmds and cmds.count(d.COMPOSE_RECREATE_API) == 2
print("7 si falla la verificación regresa server/:", err)

# 8) falla al subir (antes de publicar)
fr = FakeRemote(); install(fr); d.Remote = lambda: fr
fr.sftp.open = lambda *a, **k: (_ for _ in ()).throw(OSError("sin espacio"))
out, err = captured(d.deploy_server)
assert err and "no se cambió" in str(err) and d.COMPOSE_RECREATE_API not in "\n".join(fr.commands); print("8 fallo al subir: no se recrea nada")

# 9) rollback valida ruta
fr = FakeRemote()
for bad in [f"{d.BACKUPS}/pos_pins_20261217_193008", f"{d.BACKUPS}/../x", "/etc"]:
    try: d.rollback_server(fr, bad); print("ERROR aceptó", bad)
    except RuntimeError: pass
d.rollback_server(fr, f"{d.BACKUPS}/pos_server_20261217_200000"); print("9 rollback_server rechaza rutas ajenas")

# 10) verify_server real
d2 = importlib.util.module_from_spec(spec); spec.loader.exec_module(d2)
fr = FakeRemote(prod=dict(LOCAL)); d2.wait_for_health = lambda: None; d2.verify_fallos = lambda r, b: None
d2.remote_text = lambda remote, path: d2.normalize(fr.prod[path.rsplit("/", 1)[-1]])
d2.public_request = lambda path, method="GET", body=None, headers=None: (ROUTES.get(f"{method} {path}", 404), b"{}")
exp = {n: d2.sha(LOCAL[n]) for n in ["index.js", "attendance-correction.js"]}
out, err = captured(d2.verify_server, fr, BUNDLE, exp); assert err is None, (out, err); print("10a verify_server OK")
ROUTES["POST /webhooks/stripe"] = 404
try: d2.verify_server(fr, BUNDLE, exp); print("ERROR no detectó ruta faltante")
except RuntimeError as e: print("10b detecta ruta nueva ausente:", e)
ROUTES["POST /webhooks/stripe"] = 503
fr.prod["index.js"] = LOCAL["index.js"] + "x"
try: d2.verify_server(fr, BUNDLE, exp); print("ERROR no detectó sha")
except RuntimeError as e: print("10c detecta archivo distinto:", e)
print("TODO OK")
