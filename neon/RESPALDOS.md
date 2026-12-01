# Copias de seguridad

El workflow `.github/workflows/backup.yml` guarda cada noche una copia **cifrada** de la base de datos de Neon
(esquemas `public` y `neon_auth`: negocios, clientes, citas, facturas, planes y usuarios). Cada copia queda disponible
14 días en GitHub → Actions → "Copia de seguridad nocturna" → la corrida → *Artifacts*. Neon además conserva su propio
historial de restauración (ventana según el plan del proyecto).

La app no guarda archivos fuera de la base: el logo y el fondo del negocio viven como imágenes pequeñas dentro de la
tabla `businesses`, así que van incluidos en la copia.

## Configurar (una sola vez)

En GitHub → Settings → Secrets and variables → Actions → *New repository secret*:

| Secret | Qué poner |
|---|---|
| `NEON_DB_URL` | Panel de Neon → proyecto → **Connect** → cadena de conexión (rol con lectura de los esquemas `public` y `neon_auth`). |
| `BACKUP_PASSPHRASE` | Una frase larga que solo tú conozcas. **Guárdala fuera de GitHub**: sin ella las copias no se pueden abrir. |

Después, en Actions → "Copia de seguridad nocturna" → *Run workflow* para probarla.

## Restaurar

1. Descarga el artifact (`gestor-AAAA-MM-DD.dump.gpg`) y descífralo:

   ```bash
   gpg --decrypt --output backup.dump gestor-AAAA-MM-DD.dump.gpg
   ```

2. Revisa qué contiene: `pg_restore --list backup.dump`.
3. Restaura en un proyecto de Neon **nuevo o vacío** (nunca encima del de producción sin una copia previa):

   ```bash
   pg_restore --no-owner --no-privileges --data-only --dbname "CADENA_DEL_PROYECTO_DESTINO" backup.dump
   ```

   Antes de `--data-only`, crea las tablas con `neon/schema.sql` en el proyecto destino (con Neon Auth y la Data API
   activados). Si algo no cuadra, pide ayuda antes de tocar producción.
