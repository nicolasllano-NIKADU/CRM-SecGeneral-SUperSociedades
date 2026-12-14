# Guía de Despliegue — CRM Secretaría General (SuperSociedades)

Este proyecto utiliza la misma arquitectura contenerizada que **Agente Aurora Supersociedades** (`PostgreSQL 16 + FastAPI + Next.js + Nginx`), usando nombres de contenedores y volúmenes completamente aislados para convivir sin conflictos en el mismo servidor autorizado.

---

## 1. Requisitos previos en el servidor
- Docker y Docker Compose v2 (`docker compose version`).
- Puertos disponibles: por defecto `8080` (HTTP) o `8443` (HTTPS), para no colisionar con el puerto `80` de Agente Aurora.

---

## 2. Preparación de secretos y variables (`.env.prod`)
1. Copia la plantilla:
   ```bash
   cp .env.example .env.prod
   ```
2. Genera las claves criptográficas:
   ```bash
   python3 -c "import secrets; print('CRM_SECRET_KEY=' + secrets.token_urlsafe(48))"
   python3 -c "from cryptography.fernet import Fernet; print('CRM_ENCRYPTION_KEY=' + Fernet.generate_key().decode())"
   ```
3. Configura en `.env.prod`:
   - `POSTGRES_PASSWORD` (contraseña robusta).
   - `SEED_USER_1_*`, `SEED_USER_2_*` y `SEED_USER_3_*` con los nombres, correos y contraseñas iniciales del Secretario General, tú y el colaborador.
   - *(Opcional)* `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_DEPLOYMENT` para habilitar la clasificación inteligente de correos con Azure OpenAI (si se dejan vacíos, el agente usa el motor determinístico local).

---

## 3. Arranque con Docker Compose
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Verifica el estado de los contenedores:
```bash
docker compose -f docker-compose.prod.yml ps
curl -s http://localhost:8080/api/health
```

---

## 4. Habilitar HTTPS para instalación PWA en PC y Celular
Los navegadores (Chrome, Edge, Safari iOS) requieren **HTTPS** para ofrecer la instalación nativa como aplicación (PWA) fuera de `localhost`:
1. Coloca el certificado corporativo (`cert.pem` y `key.pem`) en `deploy/certs/`.
2. Descomenta el bloque `server { listen 443 ssl ... }` en `deploy/nginx.conf`.
3. Descomenta el mapeo de puerto `${CRM_HTTPS_PORT:-8443}:443` y el volumen `./deploy/certs:/etc/nginx/certs:ro` en `docker-compose.prod.yml`.
4. Reinicia Nginx:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d nginx
   ```
   *(Alternativa si ya tienen un proxy inverso / balanceador corporativo adelante: apunten el dominio HTTPS del balanceador al puerto `8080` de este contenedor Nginx.)*

---

## 5. Instalación en PC y Celular (PWA)
- **Windows / macOS (Chrome o Edge):** Al ingresar al CRM por HTTPS, aparecerá el ícono **"Instalar"** en la barra de direcciones o el botón **"Instalar App"** en el banner superior.
- **Android (Chrome):** Tocar el banner **"Instalar App"** o menú `⋮` → **Instalar aplicación**.
- **iPhone / iPad (Safari):** Tocar el botón **Compartir** (`□↑`) → **Añadir a pantalla de inicio**.

---

## 6. Garantía de Correo Institucional (Sin marcar como leídos)
- Cada usuario entra a **Correos → Configurar Mi Correo** y registra su buzón (**IMAP** o **Microsoft 365 Graph API**).
- Las credenciales se cifran con **Fernet (`CRM_ENCRYPTION_KEY`)** antes de guardarse en PostgreSQL.
- **IMAP:** abre la carpeta en modo `readonly=True` (`EXAMINE`) y descarga únicamente con `BODY.PEEK[]`, por lo que nunca cambia el estado de leído/no leído en Outlook/Exchange.
- **Microsoft Graph:** usa `Mail.Read` (`GET /me/mailFolders/inbox/messages`), estrictamente de solo lectura.

---

## 7. Respaldo de Base de Datos
```bash
docker exec crm-secgen-postgres pg_dump -U crm_secgen crm_secgen > backup_crm_$(date +%F).sql
```
