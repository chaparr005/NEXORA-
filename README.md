# NEXORA

Plataforma SaaS multiempresa para **gestionar, monitorear, rastrear y controlar automatizaciones** (hoy: procesamiento de pedidos) orquestadas con **n8n** sobre **Supabase/PostgreSQL**. Código abierto (MIT).

> **Estado (v0.2, Fase 0/1):** diseño completo + esquema SQL + interfaz funcional sobre **datos simulados**. La conexión real a Supabase **aún no está escrita ni probada**. El SQL **no se ha ejecutado** contra ninguna base.

## Qué hay aquí
| Ruta | Contenido |
|---|---|
| `docs/ARQUITECTURA_v0.2.md` | Diseño (22 problemas, roles, alertas, métricas, pruebas, criterios de aceptación) |
| `supabase/migrations/…_nexora_schema_v0_2.sql` | Esquema, RLS y funciones (la base es la autoridad) |
| `src/` | Interfaz React 19 + TypeScript estricto + Vite (solo `react` y `react-dom`) |
| `src/data/client.ts` | Contrato único UI↔datos (`NexoraClient`) |
| `src/data/mock/` | Datos simulados que replican las reglas del SQL |
| `tests/` | 45 pruebas de reglas de negocio (`node:test`) |
| `AGENTS.md` | Guía para agentes de IA (estándar agents.md); `CLAUDE.md` apunta a él |

## Uso
```bash
npm install
npm run dev        # http://localhost:5173 con datos simulados
npm test           # reglas de negocio
npm run build      # tsc + vite build
```
Para conectar Supabase (pendiente): copie `.env.example` a `.env.local`, ponga **solo** URL y clave *anon*. Nunca la `service_role` en el frontend.

## Verificado y no verificado
- ✔ 45 pruebas de lógica pasan; el código TSX empaqueta con esbuild y navega sin errores en Chromium (escritorio y móvil, datos simulados).
- ✘ `tsc` sobre los `.tsx` y `vite build` no se ejecutaron (sin acceso a npm en el entorno de creación): corren en CI.
- ✘ El SQL no se ejecutó. ✘ No hay `SupabaseClient` todavía. ✘ No se ha tocado n8n ni Dropi.

## Compatibilidad con otras IAs
Todo está en archivos planos y estándar: `AGENTS.md`, `docs/`, tipos que espejan el SQL, un único contrato de datos y pruebas ejecutables. Cualquier agente puede continuar leyendo `AGENTS.md` primero.

Licencia MIT. Seguridad: ver `SECURITY.md`.
