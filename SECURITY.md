# Política de seguridad

## Reporte de vulnerabilidades
No abras un issue público. Escribe de forma privada al mantenedor del repositorio (usa «Report a vulnerability» en la pestaña *Security* de GitHub).

## Principios del proyecto
- Ninguna credencial se guarda en el repositorio, el frontend ni tablas de configuración.
- `service_role` vive solo en n8n y en Edge Functions.
- Las credenciales de integraciones van a Supabase Vault; el frontend solo ve «credencial configurada».
- Toda escritura pasa por funciones `SECURITY DEFINER` que validan rol y MFA.
- Si encuentras un secreto en el historial de git, **rótalo primero** y avisa después.

## Estado
El SQL v0.2 **no ha sido ejecutado ni probado** contra un Postgres real. No lo uses en producción antes de pasar el plan de pruebas (`docs/ARQUITECTURA_v0.2.md` §19).
