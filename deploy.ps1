# Despliega UMBRA POS al VPS.
#
# Uso:
#   .\deploy.ps1          -> sube SOLO el frontend (lo mas comun)
#   .\deploy.ps1 -Full    -> sube frontend + backend (server/) + docker-compose.yml
#
param([switch]$Full)

$ErrorActionPreference = 'Stop'

$proj       = 'c:\Users\Dante\Desktop\UMBRA\UMBRA_WebContability'
$remote     = 'admin@72.62.162.186'
$remotePath = '/var/www/pos-umbra'

Set-Location $proj

Write-Host '==> 1/3 Compilando frontend (npm run build)...' -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Host 'ERROR: el build fallo. No se sube nada.' -ForegroundColor Red
    exit 1
}

Write-Host '==> 2/3 Subiendo archivos al VPS (respaldando version anterior)...' -ForegroundColor Cyan
# Guarda la version actual como dist_prev antes de reemplazarla (para poder revertir)
ssh $remote "cd $remotePath && rm -rf dist_prev && (cp -r dist dist_prev 2>/dev/null || true) && rm -rf dist"
scp -r dist "${remote}:${remotePath}/"

if ($Full) {
    Write-Host '    (modo Full) subiendo server/ y docker-compose.yml...' -ForegroundColor Cyan
    scp -r server "${remote}:${remotePath}/"
    scp docker-compose.yml "${remote}:${remotePath}/"
}

Write-Host '==> 3/3 Reconstruyendo en el VPS...' -ForegroundColor Cyan
if ($Full) {
    # Reconstruye todo (frontend + API). No interrumpe Postgres.
    ssh -t $remote "cd $remotePath && sudo docker compose up -d --build"
} else {
    # Solo el frontend. La API y la base de datos siguen corriendo.
    ssh -t $remote "cd $remotePath && sudo docker compose up -d --build pos-umbra"
}

Write-Host ''
Write-Host 'LISTO. Abre la app y haz un hard refresh (Ctrl+Shift+R).' -ForegroundColor Green
