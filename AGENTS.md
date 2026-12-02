# AGENTS.md — guía para cualquier asistente de IA o contribuidor

Este archivo es el estándar abierto [agents.md](https://agents.md): lo leen Claude Code, Codex, Cursor, Copilot, Gemini CLI, Aider, Windsurf y la mayoría de agentes. Si eres una persona, también te sirve.

## Qué es NEXORA
Plataforma SaaS multiempresa para **gestionar, monitorear, trazar y controlar automatizaciones** (hoy: procesamiento de pedidos desde n8n hacia Supabase). Frontend React + TypeScript; backend PostgreSQL/Supabase; orquestación n8n.

**Fuente de verdad del diseño:** `docs/ARQUITECTURA_v0.2.md` (producto, seguridad, métricas, UX) y `supabase/migrations/*.sql` (esquema). Si algo contradice a esos archivos, gana el documento; si el documento no dice algo, **pregunta o deja un `TODO`, no lo inventes**.

## Comandos
```bash
npm install          # instala dependencias
npm run dev          # servidor de desarrollo (Vite)
npm run build        # typecheck + build de producción
npm test             # pruebas de la lógica de negocio (node:test + tsx)
npm run typecheck    # tsc --noEmit
```

## Mapa del código
| Ruta | Qué contiene |
|---|---|
| `src/data/types.ts` | Enumeraciones y entidades (espejo del SQL). **No renombrar** campos ni valores. |
| `src/data/client.ts` | Interfaz `NexoraClient`: **única** puerta de la UI hacia los datos. |
| `src/data/mock/` | `MockClient` con datos de demostración **y las reglas reales del negocio** (idempotencia, máquina de estados, permisos). |
| `src/data/supabase/` | `SupabaseClient`: esqueleto tipado, **no conectado**. |
| `src/lib/` | Lógica pura y probada: métricas, CSV, formato, permisos, mapa de estados. |
| `src/features/` | Pantallas por módulo. |
| `src/components/` | Componentes reutilizables. |
| `tests/` | Pruebas de `src/lib` y `src/data`. |

## Reglas que NO se negocian
1. **Ningún secreto en el frontend, el repo o el estado.** Solo `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (públicas). Nunca `service_role`.
2. La UI **no escribe en tablas**: solo llama funciones listadas en `docs/ARQUITECTURA_v0.2.md` §7.2.
3. Los componentes **no importan** el mock ni Supabase: usan `useClient()`.
4. Toda consulta lleva `organizationId` (también en las claves de caché). Cambiar de empresa vacía el caché.
5. Toda cifra mostrada sale de las definiciones de `docs/ARQUITECTURA_v0.2.md` §15 y de `src/lib/metrics.ts`. Sin KPIs inventados; sin datos → vacío o `—`.
6. Nada se borra en la UI (pedidos, intentos, duplicados, auditoría). Solo desactivar/resolver con nota.
7. El superadministrador **nunca** ve datos de pedidos.
8. Texto de interfaz en `src/i18n/es.ts`, no en el JSX.
9. Honestidad: no afirmes que algo está probado si no lo ejecutaste. Lista lo no verificado en el PR.

## Antes de abrir un PR
`npm run typecheck && npm test && npm run build`. Si tocaste el SQL, indica qué pruebas del plan (`docs/ARQUITECTURA_v0.2.md` §19) corriste en staging.

## Estilo
TypeScript estricto, funciones puras para lógica, sin dependencias nuevas sin justificarlas, accesibilidad (foco visible, `aria-*`, contraste AA).
