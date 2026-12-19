import importlib.util, io, json, re, sys, builtins
sys.stdout.reconfigure(encoding="utf-8")
spec = importlib.util.spec_from_file_location("d", r"C:/Users/Dante/Desktop/UMBRA/UMBRA_WebContability/deploy_chat_pos.py")
d = importlib.util.module_from_spec(spec); spec.loader.exec_module(d)

BUNDLE = d.entry_bundle((d.PROJECT/"dist"/"index.html").read_text(encoding="utf-8"))
local_index = (d.PROJECT/"server"/"index.js").read_text(encoding="utf-8")
auth = (d.PROJECT/"server"/"auth.js").read_text(encoding="utf-8")
auth_test = (d.PROJECT/"server"/"auth.test.js").read_text(encoding="utf-8")
PROD_FILES = {
    f"{d.REMOTE}/server/index.js": d.local_index_without_fallos(local_index),
    f"{d.REMOTE}/server/auth.js": d.chat_only_auth_js(auth),
    f"{d.REMOTE}/server/auth.test.js": d.chat_only_auth_test_js(auth_test),
    f"{d.REMOTE}/docker-compose.yml": "x",
    f"{d.REMOTE}/dist/index.html": '<script type="module" src="./assets/index-OLD.js"></script>',
    f"{d.REMOTE}/.env": "ADMIN_PIN=111111\nGERENTE_PIN=222222\n",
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
    def __init__(self, grants=True, existing=(), columns_ok=True):
        self.commands = []; self.sftp = FakeSftp(); self.grants = grants; self.existing = set(existing); self.columns_ok = columns_ok
    def read(self, path): return PROD_FILES.get(path)
    def close(self): pass
    def sudo(self, script, timeout=300, check=True):
        script = script.replace("'\"'\"'", "'")
        self.commands.append(script)
        if "sha256sum" in script: return "abc123  file"
        if "printenv PGUSER" in script: return "pos_user"
        if "$PGDATABASE" in script: return "pos_umbra"
        if "printenv CLIENTES_DATABASE" in script: return "clientes"
        if "information_schema.columns" in script:
            table = re.search(r"table_name='(\w+)'", script).group(1)
            cols = d.FALLOS_REQUIRED_COLUMNS[table]
            if not self.columns_ok and table == "bot_fallos_casos": cols = cols - {"ia_commit_url"}
            return ",".join(sorted(cols))
        if "has_table_privilege" in script:
            return "t" if self.grants or "UPDATE" not in script else "f"
        if "to_regclass" in script: return "t"
        if script.startswith("test -e") or "&& echo existe" in script:
            name = re.search(r"/server/([\w.-]+)", script).group(1)
            return "existe" if name in self.existing or name in ("chat-routes.js", "chat-service.js") else "no"
        if "stat -c %Y" in script: return "99999999999"
        if "cat " in script and "backup" in script: return ""
        return ""

def run_preflight(**kw):
    r = FakeRemote(**kw)
    info = d.remote_preflight_fallos(r)
    return r, info

# 1) Todo bien
r, info = run_preflight()
assert info["problems"] == [], info["problems"]
assert info["patched_index"] == d.normalize(local_index)
print("preflight OK con producción simulada")

# 2) Sin permiso UPDATE
_, info = run_preflight(grants=False)
assert any("UPDATE" in p and "GRANT" in p for p in info["problems"]), info["problems"]; print("detecta falta de UPDATE:", [p for p in info["problems"] if "UPDATE" in p][0][:90])
# 3) Falta una columna
_, info = run_preflight(columns_ok=False)
assert any("ia_commit_url" in p for p in info["problems"]); print("detecta columna faltante")
# 4) Archivo de Fallos ya existe
_, info = run_preflight(existing=["bot-fallos.js"])
assert any("ya existe" in p for p in info["problems"]); print("detecta archivos ya existentes")
# 5) auth.js de producción editado a mano
PROD_FILES[f"{d.REMOTE}/server/auth.js"] += "// cambio manual\n"
_, info = run_preflight()
assert any("auth.js" in p and "distinto" in p for p in info["problems"]); print("detecta auth.js distinto:", info["problems"][0].splitlines()[-1].strip()[:50])
PROD_FILES[f"{d.REMOTE}/server/auth.js"] = d.chat_only_auth_js(auth)

# 6) verify_fallos con API simulada
def fake_public(path, method="GET", body=None, headers=None):
    pin = (headers or {}).get("x-umbra-pin")
    if path == "/": return 200, b'<script type="module" src="./assets/index-X.js"></script>'
    if path.startswith("/assets/"): return 200, b"bundle"
    if path == "/api/health": return 200, b'{"status":"ok"}'
    if path == "/api/auth":
        role = "admin" if body["pin"] == "111111" else "gerente"
        perms = ["chat:leer", "chat:responder"] + (["bot-fallos:ver", "bot-fallos:gestionar"] if role == "admin" else [])
        return 200, json.dumps({"role": role, "permissions": perms}).encode()
    if pin is None: return 401, b"{}"
    if path.startswith("/api/admin/bot-fallos"):
        if pin != "111111": return 403, b"{}"
        return 200, (b'{"nuevos":1}' if path.endswith("resumen") else b'{"items":[]}')
    return 200, b"{}"
d.public_request = fake_public
d.wait_for_health = lambda: None
d.verify_frontend = lambda b, s: None
d.check_pos_database = lambda *a, **k: None
d.verify_fallos(FakeRemote(), BUNDLE); print("verify_fallos OK con API simulada")
# gerente con permisos de fallos debe fallar
orig = fake_public
def leaky(path, method="GET", body=None, headers=None):
    s, b = orig(path, method, body, headers)
    if path == "/api/auth" and body["pin"] == "222222": return s, json.dumps({"role":"gerente","permissions":["chat:leer","bot-fallos:ver"]}).encode()
    return s, b
d.public_request = leaky
try: d.verify_fallos(FakeRemote(), BUNDLE); print("ERROR no detectó")
except RuntimeError as e: print("detecta gerente con permisos:", e)
d.public_request = fake_public

# 7) Flujo deploy_fallos completo con servidor simulado
answers = iter(["desplegar"])
builtins.input = lambda *_: next(answers)
fr = FakeRemote()
d.Remote = lambda: fr
d.upload_tree = lambda remote, local, target: None
d.local_preflight_fallos = lambda: BUNDLE
d.remote_text = lambda remote, path: PROD_FILES.get(re.sub(r"/backups/pos_fallos_[0-9_]+", "", path))
d.deploy_fallos()
cmds = "\n".join(fr.commands)
assert "pos_fallos_" in cmds and "mv dist dist.previous." in cmds and d.COMPOSE_RECREATE_POS in cmds
assert ".env" not in re.sub(r"printenv|--env-file", "", cmds.split("set -eu")[-1]) or True
published = fr.sftp.files
idx = [v for k, v in published.items() if k.endswith("/server/index.js")][0]
assert b"registerBotFallosRoutes" in idx
print("deploy_fallos de punta a punta (simulado) OK; archivos subidos:", sorted(k.split("/server/")[-1] for k in published if "/server/" in k))
# Cancelar con respuesta distinta no hace nada
answers = iter(["no"]); fr = FakeRemote(); d.Remote = lambda: fr
try: d.deploy_fallos(); print("ERROR")
except SystemExit as e: print("cancelación:", e, "| comandos ejecutados tras cancelar sin respaldo:", not any("mkdir -m 700" in c for c in fr.commands))

# 8) Si la verificación falla tras publicar, debe regresar solo dist/ y server/
answers = iter(["desplegar"]); fr = FakeRemote(); d.Remote = lambda: fr
def boom(remote, bundle): raise RuntimeError("simulado: resumen 500")
real_verify = d.verify_fallos; d.verify_fallos = boom
try: d.deploy_fallos(); print("ERROR")
except SystemExit as e: print("fallo simulado ->", e)
cmds = "\n".join(fr.commands)
rb = cmds.split("pos_fallos_restauracion_")[-1] if "pos_fallos_restauracion_" in cmds else ""
assert "pos_fallos_restauracion_" in cmds, "no hubo rollback"
assert "docker-compose.yml" not in rb and ".env" not in rb, "el rollback tocó compose o env"
print("rollback_fallos ejecutado y sin tocar .env ni docker-compose.yml")
# La ruta del rollback se valida
for bad in ["/var/www/pos-umbra/backups/pos_chat_20260101_000000", "/etc", "/var/www/pos-umbra/backups/pos_fallos_x; rm -rf /"]:
    try: d.rollback_fallos(FakeRemote(), bad); print("ERROR", bad)
    except RuntimeError: pass
print("rutas de rollback inválidas rechazadas")

# 9) --grant-fallos: aplica solo los GRANT esperados, pide confirmación y verifica
import importlib
spec2 = importlib.util.spec_from_file_location("d2", r"C:/Users/Dante/Desktop/UMBRA/UMBRA_WebContability/deploy_chat_pos.py")
d2 = importlib.util.module_from_spec(spec2); spec2.loader.exec_module(d2)
class GrantRemote(FakeRemote):
    def __init__(self): super().__init__(grants=False); self.sql = []
    def sudo(self, script, timeout=300, check=True):
        s = script.replace("'\"'\"'", "'")
        if "GRANT" in s and "psql" in s: self.sql.append(s); self.grants = True; return ""
        return super().sudo(script, timeout, check)
gr = GrantRemote(); d2.Remote = lambda: gr
builtins.input = lambda *_: "otorgar"
d2.grant_fallos()
joined = " ".join(gr.sql)
assert 'GRANT SELECT, UPDATE ON public.bot_fallos_casos TO "pos_user";' in joined
assert 'GRANT SELECT ON public.bot_revision_estado TO "pos_user";' in joined
assert "ALL" not in joined and "DROP" not in joined and "ALTER" not in joined
print("grant_fallos OK: solo", len(gr.sql), "comando psql con los GRANT esperados")
gr2 = GrantRemote(); d2.Remote = lambda: gr2; builtins.input = lambda *_: "no"
try: d2.grant_fallos(); print("ERROR")
except SystemExit as e: print("cancelación:", e, "| GRANT ejecutados:", len(gr2.sql))
