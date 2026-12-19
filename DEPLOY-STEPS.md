# Guía de Despliegue - UMBRA POS React + Vite en Docker

## ✅ Paso 1: Verificación Local (YA COMPLETADO)

- ✅ `index.html` tiene estructura correcta con `<div id="root"></div>`
- ✅ `npm run build` ejecutado exitosamente
- ✅ `dist/index.html` contiene referencias a `./assets/...` (rutas relativas)
- ✅ NO contiene "Hola Mundo"
- ✅ `Dockerfile` actualizado con permisos correctos
- ✅ `docker-compose.yml` sin volúmenes conflictivos

## 🚀 Paso 2: Subir dist al VPS (DESDE TU MÁQUINA LOCAL)

### Opción A: Usar el script PowerShell (RECOMENDADO)

```powershell
# Navega a la carpeta del proyecto
cd c:\Users\Dante\Desktop\UMBRA\UMBRA_WebContability

# Ejecuta el script de despliegue
.\deploy-dist.ps1
```

### Opción B: Ejecutar comandos manualmente en PowerShell

```powershell
# 1. Eliminar dist antigua
ssh admin@72.62.162.186 "rm -rf /var/www/pos-umbra/dist"

# 2. Subir nueva dist
scp -r "c:\Users\Dante\Desktop\UMBRA\UMBRA_WebContability\dist" admin@72.62.162.186:/var/www/pos-umbra/

# 3. Verificar que se subió correctamente
ssh admin@72.62.162.186 "head -5 /var/www/pos-umbra/dist/index.html"
```

## 🐳 Paso 3: Reconstruir Docker en el VPS

Conéctate al VPS y ejecuta:

```bash
ssh admin@72.62.162.186

# En el VPS:
cd /var/www/pos-umbra

# Detener contenedor actual
sudo docker compose down

# Reconstruir imagen (sin cache para asegurar que use la nueva dist)
sudo docker compose build --no-cache

# Iniciar contenedor
sudo docker compose up -d

# Ver logs para verificar que inició sin errores
sudo docker compose logs -f pos-umbra
```

## ✔️ Paso 4: Verificación Final

### En el VPS:

```bash
# Verificar que index.html es el correcto (NO "Hola Mundo")
sudo docker exec pos-umbra head -5 /usr/share/nginx/html/index.html

# Debe mostrar:
# <!DOCTYPE html>
# <html lang="es">
#   <head>
#     <meta charset="UTF-8" />
#     <link rel="icon" type="image/png" href="./logos/Logo-transparente-letras-negras.png" />

# Verificar logs de Nginx
sudo docker exec pos-umbra tail -20 /var/log/nginx/access.log
sudo docker exec pos-umbra tail -20 /var/log/nginx/error.log

# Verificar salud del contenedor
sudo docker ps | grep pos-umbra
```

### En tu navegador:

Abre una ventana de **incógnito** y ve a:
```
https://admin.umbrabarbershop.com
```

La aplicación React debería cargar correctamente. Verifica:
- ✅ Aparece la interfaz UMBRA POS
- ✅ Sin errores en la consola (F12 → Console)
- ✅ Sin errores de MIME type en la consola
- ✅ Los estilos se cargan correctamente (Caja Hoy, Historial, Dashboard)

## 🔧 Solución de Problemas

### Si sigue mostrando "Hola Mundo":

1. Verifica que la dist se subió correctamente:
   ```bash
   sudo docker exec pos-umbra ls -la /usr/share/nginx/html/
   ```

2. Verifica el contenido del index.html en el contenedor:
   ```bash
   sudo docker exec pos-umbra cat /usr/share/nginx/html/index.html
   ```

3. Si aún muestra "Hola Mundo", significa que hay una carpeta dist anterior. Elimina todo:
   ```bash
   sudo docker compose down
   sudo docker system prune -f
   rm -rf /var/www/pos-umbra/dist
   # Luego sube la nueva dist y reconstruye
   ```

### Si aparece "Cannot GET /" o pantalla en blanco:

1. Verifica que nginx.conf tiene la configuración correcta:
   ```bash
   sudo docker exec pos-umbra cat /etc/nginx/nginx.conf | grep -A 5 "try_files"
   ```

2. Revisa los logs de Nginx:
   ```bash
   sudo docker exec pos-umbra tail -50 /var/log/nginx/error.log
   ```

### Si hay errores de permisos:

Verifica que los permisos en el contenedor son correctos:
```bash
sudo docker exec pos-umbra ls -la /usr/share/nginx/html/ | head -10
```

Deben ser propiedad de `nginx:nginx` con permisos `755`.

## 📋 Checklist Final

- [ ] `npm run build` ejecutado sin errores
- [ ] `dist/index.html` NO contiene "Hola Mundo"
- [ ] Script `deploy-dist.ps1` ejecutado o comandos manuales completados
- [ ] `docker compose down` ejecutado en el VPS
- [ ] `docker compose build --no-cache` completado
- [ ] `docker compose up -d` iniciado
- [ ] Verificación de `head -5 index.html` muestra HTML correcto
- [ ] Navegador muestra aplicación React (no "Hola Mundo")
- [ ] Consola del navegador sin errores MIME type

---

Si todo está bien, ¡la aplicación debe estar funcionando correctamente! 🎉
