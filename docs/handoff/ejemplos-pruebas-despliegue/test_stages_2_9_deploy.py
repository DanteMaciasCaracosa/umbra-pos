import builtins
import contextlib
import importlib.util
import io
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("deploy", ROOT / "deploy_chat_pos.py")
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)
VERIFY_STAGES_2_9 = deploy.verify_stages_2_9
REMOTE_TEXT = deploy.remote_text

SOURCES = deploy.stage_2_9_sources()
SNAPSHOT = ROOT / "deploy_remote_snapshot" / "server_prod"
OLD_HTML = (ROOT / "dist" / "index.html").read_text(encoding="utf-8")


class FakeFile:
    def __init__(self, store, path):
        self.store, self.path = store, path

    def write(self, data):
        self.store[self.path] = data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class FakeSftp:
    def __init__(self):
        self.files = {}
        self.dirs = []

    def mkdir(self, path, mode=None):
        self.dirs.append((path, mode))

    def put(self, source, destination):
        self.files[destination] = Path(source).read_bytes()

    def open(self, path, mode="r"):
        return FakeFile(self.files, path)

    def close(self):
        pass


class FakeAuthTransport:
    def __init__(self, prompts, accept=True):
        self.prompts = prompts
        self.accept = accept
        self.authenticated = False
        self.answers = None
        self.keepalive = None

    def is_active(self):
        return True

    def is_authenticated(self):
        return self.authenticated

    def auth_interactive(self, username, handler):
        self.answers = handler("SSH", "", self.prompts)
        if not self.accept:
            raise deploy.paramiko.AuthenticationException("rechazo simulado")
        self.authenticated = True

    def set_keepalive(self, seconds):
        self.keepalive = seconds


class FakeAuthClient:
    def __init__(self, transport):
        self.transport = transport
        self.closed = False
        self.sftp = FakeSftp()
        self.connect_kwargs = None

    def set_missing_host_key_policy(self, _policy):
        pass

    def connect(self, *args, **kwargs):
        self.connect_kwargs = kwargs
        raise deploy.paramiko.AuthenticationException("password auth rechazado")

    def get_transport(self):
        return self.transport

    def open_sftp(self):
        return self.sftp

    def close(self):
        self.closed = True


class FakeRemote:
    def __init__(self, changed_index=False):
        self.sftp = FakeSftp()
        self.commands = []
        self.files = {}
        for path in SNAPSHOT.iterdir():
            if path.is_file() and path.suffix in deploy.SERVER_DEPLOY_SUFFIXES:
                self.files[f"{deploy.REMOTE}/server/{path.name}"] = deploy.normalize(
                    path.read_text(encoding="utf-8")
                )
        base = deploy.subprocess.run(
            ["git", "show", "HEAD:server/Dockerfile"],
            cwd=ROOT, capture_output=True, check=True,
        ).stdout.decode("utf-8")
        self.files[f"{deploy.REMOTE}/server/Dockerfile"] = deploy.normalize(base)
        if changed_index:
            key = f"{deploy.REMOTE}/server/index.js"
            self.files[key] += "// modificación simulada\n"

    def read(self, path):
        return self.files.get(path)

    def close(self):
        pass

    def sudo(self, script, timeout=300, check=True):
        self.commands.append(script)
        if script.startswith("ls -1p"):
            return "\n".join(
                path.rsplit("/", 1)[-1]
                for path in self.files
                if "/server/" in path
            )
        if "printenv ADMIN_PIN" in script:
            return "ADMIN_PIN=presente\nGERENTE_PIN=presente\nIGUALES=no"
        if "CHAT_SEND_ALLOWLIST" in script:
            return "prueba"
        if "SELECT 1" in script:
            return "1"
        if "for name in " in script:
            return "\n".join(f"{name}=ausente" for name in deploy.STAGE_2_9_OPTIONAL_ENV)
        if "sha256sum" in script:
            return "a" * 64 + "  bundle.js"
        return ""


def install_fakes(remote):
    deploy.public_request = lambda *args, **kwargs: (200, b'{"status":"ok"}')
    deploy.wait_for_health = lambda: None
    deploy.verify_frontend = lambda *args, **kwargs: None
    deploy.Remote = lambda: remote


def captured(function, *args, **kwargs):
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        try:
            function(*args, **kwargs)
        except SystemExit as error:
            return output.getvalue(), error
    return output.getvalue(), None


def test_interactive_password_fallback(prompts, accept=True):
    transport = FakeAuthTransport(prompts, accept=accept)
    client = FakeAuthClient(transport)
    original_factory = deploy.paramiko.SSHClient
    deploy.paramiko.SSHClient = lambda: client
    instance = deploy.Remote.__new__(deploy.Remote)
    instance.password = "credencial-falsa-de-prueba"
    try:
        try:
            instance._connect()
        except Exception as error:
            return instance, client, transport, error
    finally:
        deploy.paramiko.SSHClient = original_factory
    return instance, client, transport, None


def approve_d10_waiver():
    responses = iter(["AUTORIZO OMITIR D10", "desplegar"])
    builtins.input = lambda *_: next(responses)


# 0. Paramiko puede usar el reto de contraseña de OpenSSH sin imprimirla.
instance, client, transport, error = test_interactive_password_fallback([("Password:", False)])
assert error is None
assert client.connect_kwargs["allow_agent"] is False
assert client.connect_kwargs["look_for_keys"] is False
assert transport.authenticated and transport.answers == ["credencial-falsa-de-prueba"]
assert transport.keepalive == 15 and instance.sftp is client.sftp
print("0 fallback keyboard-interactive simulado acepta un único reto de contraseña")

# Un reto múltiple (p. ej. OTP) no recibe la contraseña y cierra la sesión.
_instance, client, _transport, error = test_interactive_password_fallback(
    [("Password:", False), ("OTP:", False)]
)
assert isinstance(error, deploy.paramiko.AuthenticationException) and client.closed
print("0b fallback rechaza retos múltiples sin revelar credenciales")

# La autenticación fallida muestra un mensaje claro y no inicia el preflight.
original_remote = deploy.Remote
original_candidate_tests = deploy.test_stage_2_9_candidate
def auth_failure():
    raise deploy.paramiko.AuthenticationException("fallo simulado")
deploy.Remote = auth_failure
deploy.test_stage_2_9_candidate = lambda: (215, 214, 1)
output, error = captured(deploy.deploy_stages_2_9)
deploy.Remote = original_remote
deploy.test_stage_2_9_candidate = original_candidate_tests
assert error and "no se ejecutó el preflight remoto" in str(error)
assert "Backups" not in output and "pos_stages_2_9_" not in output
print("0c autenticación fallida aborta antes de cualquier operación remota")

# 1. Preflight válido: solo los archivos del candidato y el Dockerfile.
remote = FakeRemote()
install_fakes(remote)
info = deploy.remote_preflight_stages_2_9(remote, SOURCES)
assert info["problems"] == [], info["problems"]
assert len(info["updates"]) == 42, len(info["updates"])
assert not any("stripe" in name.lower() for name in info["updates"])
print("1 preflight detecta el candidato exacto y excluye Stripe")

# 2. Producción divergente: aborta antes de subir cualquier archivo.
remote = FakeRemote(changed_index=True)
install_fakes(remote)
info = deploy.remote_preflight_stages_2_9(remote, SOURCES)
assert any("index.js cambió" in problem for problem in info["problems"])
assert "index.js" not in info["updates"]
print("2 preflight aborta si index.js difiere del snapshot")

# 3. Cancelación: no crea respaldo ni sube archivos.
remote = FakeRemote()
install_fakes(remote)
deploy.test_stage_2_9_candidate = lambda: (215, 214, 1)
builtins.input = lambda *_: "no"
output, error = captured(deploy.deploy_stages_2_9)
assert error and "Cancelado" in str(error)
assert not any("pg_dump" in command for command in remote.commands)
assert not remote.sftp.files
print("3 cancelar no respalda ni modifica producción")

# 4. Publicación simulada: respaldo BD/código y conjunto acotado de archivos.
remote = FakeRemote()
install_fakes(remote)
approve_d10_waiver()
deploy.upload_tree = lambda *_: None
seen = {}
deploy.verify_stages_2_9 = lambda _remote, bundle, hashes: seen.update(hashes)
output, error = captured(deploy.deploy_stages_2_9)
assert error is None, (output, error)
commands = "\n".join(remote.commands)
assert "pg_dump -U postgres -Fc -d pos_umbra" in commands
assert "docker exec -i stack-postgres-1 pg_restore --list < " in commands
assert "pg_restore --list - <" not in commands
assert "pg_restore --list /var/www/pos-umbra/backups/" not in commands
assert "docker compose up -d --no-deps --build --force-recreate pos-api pos-umbra" in commands
assert "n8n" not in commands.lower()
assert "docker compose up" not in commands.lower().replace(
    "docker compose up -d --no-deps --build --force-recreate pos-api pos-umbra", ""
)
assert "http://chatwoot" not in commands.lower()
assert len(seen) == 42
assert "pos_stages_2_9_" in output
print("4 publicación simulada respalda pos_umbra y recrea solo pos-api/pos-umbra")

# 5. Verificación de rutas: sin PIN y con PIN falso deben rechazar.
remote = FakeRemote()
install_fakes(remote)
info = deploy.remote_preflight_stages_2_9(remote, SOURCES)
assert info["problems"] == [], info["problems"]
remote.files.update({
    f"{deploy.REMOTE}/server/{name}": text
    for name, text in info["updates"].items()
})
expected = {name: deploy.sha(text) for name, text in info["updates"].items()}
probe_calls = []
def protected_request(path, method="GET", body=None, headers=None):
    probe_calls.append((path, method, headers))
    return 401, b""
deploy.public_request = protected_request
deploy.verify_stages_2_9 = VERIFY_STAGES_2_9
with contextlib.redirect_stdout(io.StringIO()):
    deploy.verify_stages_2_9(remote, deploy.entry_bundle(OLD_HTML), expected)
assert len(probe_calls) == 2 * len(deploy.STAGE_2_9_ROUTE_PROBES), (
    len(probe_calls), len(deploy.STAGE_2_9_ROUTE_PROBES), probe_calls
)
assert sum(bool(headers) for _, _, headers in probe_calls) == len(deploy.STAGE_2_9_ROUTE_PROBES)
print("5 verificación exige 401 sin PIN y con PIN inválido")

# 6. Reversa: conserva el dump y no restaura ni modifica la base.
remote = FakeRemote()
install_fakes(remote)
backup = f"{deploy.BACKUPS}/pos_stages_2_9_20261218_120000"
deploy.remote_text = lambda _remote, path: OLD_HTML if path.endswith("/dist/index.html") else None
with contextlib.redirect_stdout(io.StringIO()):
    deploy.rollback_stages_2_9(remote, backup)
restore = remote.commands[-1]
assert 'test -s "$backup/pos_umbra.dump"' in restore
assert "pg_restore" not in restore and "psql" not in restore
assert 'mv "$backup' not in restore
print("6 reversa restaura código/dist y conserva los datos actuales")

# 7. Si la verificación post-publicación falla, ejecuta la reversa automáticamente.
remote = FakeRemote()
install_fakes(remote)
def deployment_remote_text(instance, path):
    if "/backups/pos_stages_2_9_" in path and path.endswith("/dist/index.html"):
        return OLD_HTML
    text = instance.read(path)
    return None if text is None else deploy.normalize(text)
deploy.remote_text = deployment_remote_text
approve_d10_waiver()
deploy.upload_tree = lambda *_: None
deploy.verify_stages_2_9 = lambda *_: (_ for _ in ()).throw(RuntimeError("fallo simulado"))
output, error = captured(deploy.deploy_stages_2_9)
assert error and "Se verificó la reversa" in str(error), (output, error)
commands = "\n".join(remote.commands)
assert commands.count(deploy.COMPOSE_RECREATE_POS) == 2
assert "pg_dump -U postgres -Fc -d pos_umbra" in commands
assert "pg_restore --list" in commands
assert "pg_restore -d " not in commands and "pg_restore --dbname" not in commands
print("7 falla la verificación y revierte código/dist sin restaurar la base")

# 8. Rechaza rutas de respaldo ajenas.
try:
    deploy.rollback_stages_2_9(remote, f"{deploy.BACKUPS}/pos_fallos_20261218_120000")
    raise AssertionError("aceptó un respaldo con prefijo ajeno")
except RuntimeError:
    pass
print("8 la reversa valida estrictamente el nombre del respaldo")
