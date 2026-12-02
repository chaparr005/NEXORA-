# Contribuir
1. Lea `AGENTS.md` y `docs/ARQUITECTURA_v0.2.md`.
2. Ninguna pantalla importa el mock ni Supabase: use `useClient()`.
3. Los nombres de campos y valores espejan el SQL; no los renombre.
4. Cambios de reglas de negocio → pruebas en `tests/`. Verifique con `npm test` y `npm run build`.
5. Jamás incluya credenciales, claves ni datos personales reales (ni en pruebas ni en capturas).
6. Distinga en documentos lo existente, lo propuesto y lo pendiente; no declare probado lo que no lo está.
