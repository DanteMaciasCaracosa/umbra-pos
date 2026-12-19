# Script para desplegar dist al VPS
$VPS_USER = "admin"
$VPS_IP = "72.62.162.186"
$REMOTE_PATH = "/var/www/pos-umbra"
$LOCAL_DIST = "c:\Users\Dante\Desktop\UMBRA\UMBRA_WebContability\dist"

Write-Host "Iniciando despliegue de dist al VPS..." -ForegroundColor Cyan

# Paso 1: Eliminar carpeta dist antigua en el VPS
Write-Host "Eliminando carpeta dist antigua en el VPS..." -ForegroundColor Yellow
ssh $VPS_USER@$VPS_IP "rm -rf $REMOTE_PATH/dist"

if ($LASTEXITCODE -eq 0) {
    Write-Host "Carpeta dist antigua eliminada" -ForegroundColor Green
} else {
    Write-Host "Error al eliminar carpeta dist antigua" -ForegroundColor Red
    exit 1
}

# Paso 2: Subir la nueva carpeta dist
Write-Host "Subiendo nueva carpeta dist..." -ForegroundColor Yellow
scp -r "$LOCAL_DIST" "$VPS_USER@$VPS_IP`:$REMOTE_PATH/"

if ($LASTEXITCODE -eq 0) {
    Write-Host "Carpeta dist subida correctamente" -ForegroundColor Green
} else {
    Write-Host "Error al subir carpeta dist" -ForegroundColor Red
    exit 1
}

# Paso 3: Verificar que se subió correctamente
Write-Host "Verificando index.html en el VPS..." -ForegroundColor Yellow
ssh $VPS_USER@$VPS_IP "head -5 $REMOTE_PATH/dist/index.html"

Write-Host "Despliegue completado. Ahora ejecuta en el VPS:" -ForegroundColor Cyan
Write-Host "cd $REMOTE_PATH" -ForegroundColor Gray
Write-Host "sudo docker compose down" -ForegroundColor Gray
Write-Host "sudo docker compose build --no-cache" -ForegroundColor Gray
Write-Host "sudo docker compose up -d" -ForegroundColor Gray
