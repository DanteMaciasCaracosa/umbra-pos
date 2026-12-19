# Revierte el frontend a la version ANTERIOR (la que estaba antes del ultimo deploy).
# Usa el respaldo "dist_prev" que deploy.ps1 guarda automaticamente en el VPS.
#
# Uso:  .\rollback.ps1

$ErrorActionPreference = 'Stop'

$remote     = 'admin@72.62.162.186'
$remotePath = '/var/www/pos-umbra'

Write-Host '==> Revirtiendo a la version anterior del frontend...' -ForegroundColor Yellow

ssh -t $remote "cd $remotePath && if [ -d dist_prev ]; then rm -rf dist && cp -r dist_prev dist && sudo docker compose up -d --build pos-umbra && echo '=== ROLLBACK OK ==='; else echo '=== NO HAY VERSION ANTERIOR GUARDADA (dist_prev no existe) ==='; fi"

Write-Host ''
Write-Host 'Si viste "ROLLBACK OK", haz hard refresh (Ctrl+Shift+R).' -ForegroundColor Green
