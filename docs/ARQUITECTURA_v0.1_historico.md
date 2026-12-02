# NEXORA — Diseño de arquitectura para producción (Etapa 1: diseño)

> Estado: **BORRADOR PARA APROBACIÓN**. No se ha tocado ninguna plataforma. Nada de lo siguiente se ejecuta hasta que apruebes.
> Archivo complementario: `nexora_schema.sql`.

---

## 0. Datos que necesito que confirmes (no los invento)

| # | Pregunta | Por qué importa |
|---|----------|-----------------|
| 1 | Estructura exacta de las Data Tables: columnas y tipos de `NEXORA_PROCESSED_ORDERS` y `NEXORA_AUDIT_LOG` (exporta 2–3 filas de ejemplo) | Mapeo de migración; hoy `orders` guarda el pedido completo en `payload jsonb` y las columnas conocidas son hipótesis |
| 2 | Export del workflow n8n (JSON, sin credenciales) | Prohibiste reconstruir sin analizar: necesito ver nodos, ramas y manejo de errores |
| 3 | Lista de valores reales de eventos/estados en la auditoría (¿DUPLICATE_DETECTED, REJECTED…?) | Alinear el enum `audit_event` con lo que ya existe |
| 4 | ¿Cómo entran hoy los pedidos? (webhook, polling, manual) y qué plataformas reales se integrarán | Diseño de `integrations` / `order_sources` |
| 5 | ¿Qué campos tiene un pedido (cliente, ítems, total, moneda…)? ¿Qué reglas valida hoy? | Columnas normalizadas y reglas de rechazo |
| 6 | ¿Cómo se forma hoy `external_id`: único por plataforma o por tienda? | Define si la clave `(org, source, external_id)` basta o hace falta `store_id` |
| 7 | ¿Un usuario puede pertenecer a varias empresas? | El esquema lo permite; afecta al dashboard (selector de empresa) |
| 8 | ¿n8n es cloud o self-hosted? ¿Versión? ¿Dónde se aloja el dashboard? | Seguridad de red, variables de entorno, despliegue |
| 9 | ¿Los 105 registros son los únicos y no hay otros ambientes? ¿Las 3 órdenes FICT-SHOP tienen `external_id` únicos? | Verificación de la migración |
| 10 | ¿Quién actúa como "super-admin" de la plataforma (tú)? ¿Se facturará por empresa? | `platform_admins`, planes y límites |
| 11 | ¿Requisitos legales (datos personales de clientes finales, retención de auditoría)? | Retención, cifrado, región del proyecto Supabase |

---

## 1. Diagnóstico arquitectónico

**Lo que sabemos:** prototipo funcional en n8n con Data Tables, detección de duplicados, validación, clasificación de rechazos, auditoría, `external_id` y `run_id`. Datos de prueba FICT-SHOP.

**Riesgos del estado actual (inferidos de un modelo basado en Data Tables; a validar con el export del workflow):**

1. **Duplicados por "buscar y luego insertar"**: si la detección es un nodo de búsqueda seguido de inserción, dos ejecuciones simultáneas pueden insertar el mismo pedido (condición de carrera). Solo una restricción UNIQUE lo evita de verdad.
2. **Sin aislamiento por empresa**: las Data Tables no tienen RLS ni roles.
3. **Auditoría mutable**: cualquiera con acceso a n8n puede editar o borrar filas.
4. **Sin modelo de usuarios/roles** ni dashboard.
5. **Reintentos sin estado**: no hay cola de fallos recuperable.
6. **Datos de prueba y reales mezclables** sin marca explícita.

**Decisiones de diseño principales:**

- **La base de datos es la autoridad** (idempotencia, permisos, inmutabilidad); n8n pasa a ser orquestador sin lógica de integridad crítica.
- **Un único proyecto Supabase por ambiente** (staging y producción separados) y **multi-tenencia por `organization_id` + RLS** (no una base por empresa).
- **Un duplicado no es una fila de `orders`**: es un evento `DUPLICATE_DETECTED` en `audit_log` que referencia el pedido original.
- **Escrituras del pipeline solo mediante funciones RPC** `SECURITY DEFINER`, ejecutables únicamente por `service_role`. El dashboard solo lee (más gestión de miembros y `request_retry`).
- **Secretos jamás en tablas ni frontend**: `service_role` vive solo en n8n y en Edge Functions.

---

## 2. Diagrama entidad-relación

```mermaid
erDiagram
    organizations ||--o{ organization_members : tiene
    profiles ||--o{ organization_members : pertenece
    auth_users ||--|| profiles : "1:1"
    organizations ||--o{ integrations : configura
    organizations ||--o{ order_sources : define
    integrations ||--o{ order_sources : alimenta
    organizations ||--o{ orders : posee
    order_sources ||--o{ orders : "(org,source_key)"
    orders ||--o{ audit_log : genera
    organizations ||--o{ audit_log : posee
    orders ||--o{ failed_orders : "puede fallar"
    organizations ||--o{ failed_orders : posee

    organizations { uuid id PK; text slug UK; bool is_test }
    profiles { uuid id PK_FK; text email }
    organization_members { uuid organization_id PK_FK; uuid user_id PK_FK; enum role }
    integrations { uuid id PK; uuid organization_id FK; text provider; text secret_ref }
    order_sources { uuid id PK; uuid organization_id FK; text source_key }
    orders { uuid id PK; uuid organization_id FK; text source; text external_id; enum status; jsonb payload }
    audit_log { bigint id PK; uuid organization_id FK; uuid order_id FK; enum event_type; text run_id }
    failed_orders { uuid id PK; uuid organization_id FK; uuid order_id FK; enum status; int retry_count }
```

---

## 3. Diseño de tablas (resumen; DDL completo en `nexora_schema.sql`)

| Tabla | Propósito | Claves e índices clave |
|---|---|---|
| `organizations` | Empresas cliente. `is_test` marca la organización de pruebas | PK `id`; UNIQUE `slug` |
| `profiles` | Perfil 1:1 con `auth.users` (creado por trigger) | PK/FK `id → auth.users` |
| `platform_admins` | Super-administradores de Nexora (fuera de cualquier empresa) | PK `user_id` |
| `organization_members` | Usuario ↔ empresa con rol (`admin`/`operator`/`auditor`) y estado | PK `(organization_id, user_id)`; índice `user_id` |
| `integrations` | Conexiones externas; solo config no sensible + `secret_ref` | UNIQUE `(organization_id, name)` |
| `order_sources` | Canales de recepción (`source_key`, p. ej. `FICT-SHOP`) | UNIQUE `(organization_id, source_key)` |
| `orders` | Pedido recibido/procesado; `payload` original intacto | **UNIQUE `(organization_id, source, external_id)`**; FK compuesta a `order_sources`; índices por `(org, status, fecha)` |
| `audit_log` | Historial append-only; `legacy_id`/`legacy_data` conservan el dato original | PK identity; UNIQUE parcial `(org, legacy_id)`; índices por org+fecha, order, evento, `run_id` |
| `failed_orders` | Cola de fallos y reintentos con backoff | UNIQUE parcial: un fallo abierto por pedido |

**Máquina de estados de `orders`:** `received → validated → processing → processed`; `received → rejected`; cualquier etapa → `failed → (reintento) validated/processing`. Transiciones validadas dentro de `set_order_status`.

---

## 4. Seguridad y roles

| Capacidad | Admin | Operador | Auditor | Platform admin |
|---|:-:|:-:|:-:|:-:|
| Ver pedidos de su empresa | ✔ | ✔ | ✔ | ✔ (vía soporte) |
| Ver auditoría | ✔ | ✖ | ✔ | ✔ |
| Ver fallos | ✔ | ✔ | ✔ | ✔ |
| Solicitar reintento | ✔ | ✔ | ✖ | — |
| Gestionar usuarios y roles | ✔ | ✖ | ✖ | ✔ |
| Gestionar integraciones/fuentes | ✔ | ver | ✖ | ✔ |
| Crear/eliminar empresas | ✖ | ✖ | ✖ | ✔ |

**Aislamiento entre empresas:** todas las políticas filtran por `has_org_role(organization_id, …)`, que consulta `organization_members` con `auth.uid()`. Las funciones auxiliares son `SECURITY DEFINER` con `search_path = ''`, para evitar recursión de RLS y secuestro de esquema.

**Credenciales:** `anon` sin privilegios sobre tablas; `authenticated` solo `SELECT` (+ escrituras acotadas en miembros/integraciones/fuentes). `service_role` y la clave secreta **solo** en n8n y Edge Functions; el frontend usa únicamente la clave pública y el JWT del usuario.

**Estrategia de autenticación:**
- Supabase Auth con email + contraseña, **MFA (TOTP) obligatorio para admins**, política de contraseñas y verificación de email.
- Altas por **invitación**: un admin invita desde el dashboard → Edge Function (con service role, validando que quien invita es admin de esa empresa) crea la invitación y la fila en `organization_members`.
- Rol y empresa activa **no se confían del JWT editable por el cliente**: se verifican en RLS contra la tabla. (Opcional más adelante: *Custom Access Token Hook* para incrustar claims como optimización, nunca como única fuente.)
- Evitar dejar una empresa sin admin (trigger, pendiente de implementar en etapa 2).

**Pruebas de aislamiento obligatorias:** ver sección 9.

---

## 5. Prevención de duplicados (idempotencia real)

1. Restricción `orders_idem_uq UNIQUE (organization_id, source, external_id)`.
2. `ingest_order()` ejecuta `INSERT … ON CONFLICT ON CONSTRAINT orders_idem_uq DO NOTHING RETURNING id` en una sola sentencia atómica: si dos procesos envían el mismo pedido a la vez, PostgreSQL deja pasar a uno y el otro recibe "sin fila".
3. Si no hubo inserción → se busca el pedido original y se escribe **`DUPLICATE_DETECTED`** en `audit_log` con `order_id` = original, `run_id` del intento, y `details = {original_order_id, same_payload}` (`same_payload=false` alerta de un mismo ID con contenido distinto, a revisar en el dashboard).
4. n8n recibe `outcome = created | duplicate` y **detiene la rama** en caso de duplicado.
5. Los reintentos reutilizan el mismo `orders.id`: nunca se reinserta, por lo que recuperar un fallo no puede duplicar.

> Punto abierto (pregunta 6): si el `external_id` de una plataforma no es único globalmente, se añade `store_id` a la clave.

---

## 6. Auditoría y errores

- **Eventos:** `ORDER_RECEIVED`, `ORDER_VALIDATED`, `ORDER_REJECTED`, `DUPLICATE_DETECTED`, `ORDER_PROCESSING`, `ORDER_PROCESSED`, `ERROR`, `RETRY_REQUESTED/STARTED/SUCCEEDED/EXHAUSTED`, gestión de miembros, `LEGACY_IMPORT`.
- **Append-only:** triggers que bloquean `UPDATE`, `DELETE` y `TRUNCATE` incluso para `service_role`; los usuarios solo tienen `SELECT`. FK con `ON DELETE RESTRICT` para que borrar una empresa o pedido no arrastre la auditoría.
- **Cada evento escrito en la misma transacción** que el cambio de estado (dentro de las funciones), de modo que no pueda existir un cambio sin su rastro.
- **Fallos:** `record_failure()` crea un único registro abierto por pedido, con backoff exponencial (`next_retry_at`) y `max_retries`; al agotarse pasa a `abandoned` y requiere reintento manual autorizado (`request_retry`).
- **Retención:** definir política (pregunta 11); si hace falta archivar, particionar `audit_log` por mes en una fase posterior.

---

## 7. Integración con n8n

**Paso previo obligatorio (no hecho):** analizar el export del workflow actual y mapear nodo por nodo. Lo que sigue es el patrón objetivo, a ajustar tras ese análisis.

| Etapa Nexora actual | Cambio propuesto | Se conserva |
|---|---|---|
| Recepción | Igual; añade `organization_id` y `source` (resueltos por webhook/credencial de la empresa) | Trigger y formato |
| Búsqueda de duplicados | **Se reemplaza** por llamada a RPC `ingest_order` (atómica). Se elimina la búsqueda previa como mecanismo de garantía | Salida "duplicado" y su rama |
| Validación | Mismo nodo/lógica; el resultado se persiste con `set_order_status(validated / rejected, motivo)` | Reglas |
| Clasificación de rechazos | Mismo código; el motivo va a `rejection_reason` | Clasificación |
| Procesamiento | `set_order_status(processing)` → trabajo → `set_order_status(processed)` | Lógica de negocio |
| Auditoría | Ya la escriben las funciones; el nodo de auditoría manual desaparece o queda solo para eventos extra | `run_id` en cada llamada |
| Errores | Error Trigger/rama de error → `record_failure()` | Rama existente |
| **Nuevo:** reintentos | Workflow programado: lee `failed_orders` con `status in (pending,retry_requested)` y `next_retry_at <= now()`, marca `retrying`, reejecuta desde la etapa fallida (idempotente) | — |

**Cómo conecta:** nodos HTTP Request a `POST /rest/v1/rpc/<función>` de Supabase con credencial `service_role` almacenada en el gestor de credenciales de n8n (nunca en el JSON del workflow). Alternativa: conexión Postgres directa con un rol dedicado de mínimos privilegios — a decidir según versión/hosting de n8n (pregunta 8).

**Multiempresa en n8n:** un workflow parametrizado por `organization_id` (preferible a clonar uno por empresa), con las integraciones y secretos resueltos por empresa vía `integrations.secret_ref`.

---

## 8. Dashboard

Stack sugerido: **Next.js + supabase-js (SSR) + Tailwind/shadcn**, desplegado en Vercel o equivalente. Todo acceso a datos con el JWT del usuario (RLS); operaciones privilegiadas únicamente en Edge Functions / rutas de servidor.

| Módulo | Contenido | Roles |
|---|---|---|
| Resumen / estadísticas | Pedidos por estado y día, tasa de rechazo, duplicados, tiempos de procesamiento, fallos abiertos | todos |
| Pedidos | Listado filtrable, detalle con payload y línea de tiempo de eventos | todos |
| Duplicados | Eventos `DUPLICATE_DETECTED` con enlace al original; marca de contenido distinto | admin, auditor, operador (solo lectura pedidos) |
| Rechazados | Por motivo, exportable | todos |
| Auditoría | Búsqueda por `run_id`, `external_id`, evento, fecha; exportación CSV | admin, auditor |
| Errores y reintentos | Cola de `failed_orders`, botón "Reintentar" (→ `request_retry`) | admin, operador |
| Usuarios y roles | Invitar, cambiar rol, suspender | admin |
| Integraciones / fuentes | Estado y configuración (sin mostrar secretos) | admin |
| Empresas | Alta/baja de empresas | solo platform admin (vista separada) |

Filtro global "mostrar datos de prueba" apagado por defecto en empresas reales.

---

## 9. Migración (Data Tables n8n → Supabase)

**Principios:** los 105 registros no se modifican ni se borran en el origen; el origen queda intacto hasta cerrar el proyecto.

1. **Respaldo previo (solo lectura):** exportar ambas Data Tables a CSV/JSON, calcular **SHA-256** de cada archivo y guardar copia fuera de n8n (2 ubicaciones). Anotar conteos: `PROCESSED_ORDERS = 3`, `AUDIT_LOG = 105`.
2. **Staging aislado:** crear proyecto Supabase *staging* (no producción). Cargar los CSV en un esquema `legacy_import` con tablas crudas (todo `text`), sin transformar.
3. **Organización de pruebas:** crear `organizations` con `is_test = true` (p. ej. slug `nexora-fict-test`) y `order_sources.source_key = 'FICT-SHOP'`. Todo registro migrado lleva `is_test = true`.
4. **Transformación controlada (SQL, re-ejecutable):**
   - 3 pedidos → `orders` (`is_test=true`, `payload` = fila original completa).
   - 105 eventos → `audit_log` con `legacy_id` = id original, `legacy_data` = fila original en `jsonb`, evento `event_type` mapeado desde el valor original (tabla de equivalencias a aprobar con tus datos reales), `created_at` = fecha original. Además **un** evento `LEGACY_IMPORT` por lote, que no cuenta entre los 105.
   - El índice único parcial sobre `legacy_id` hace la carga **idempotente**: repetirla no duplica.
5. **Verificaciones (todas deben pasar):**
   - `count(audit_log where legacy_id is not null) = 105` y `count(orders) = 3`.
   - `0` grupos con `(org, source, external_id)` repetido.
   - `0` filas huérfanas (FK) y `0` valores de evento sin mapear.
   - Comparación fila a fila: hash de `legacy_data` vs. fila original.
   - Todas las filas con `is_test = true` y fuente `FICT-SHOP`.
6. **Corrida de ensayo → aprobación → corrida definitiva** en el entorno de producción, con el mismo script.
7. **Reversión:** como solo se inserta, revertir = borrar por `legacy_id`/lote… pero `audit_log` es inmutable. Por eso: el ensayo se hace en *staging* (descartable); en producción la carga va dentro de una transacción con verificaciones antes de `COMMIT` (si falla, `ROLLBACK`). Tras el commit, el origen n8n sigue intacto y el respaldo permite reconstruir. Si se quiere poder retirar un lote ya confirmado, se habilita temporalmente un mecanismo controlado (rol de migración + trigger con bandera) solo durante la ventana de migración, documentado y aprobado.
8. **Cutover:** n8n se apunta a Supabase solo cuando staging pase todas las pruebas; el workflow antiguo se desactiva (no se borra) y las Data Tables se conservan en solo lectura.

---

## 10. Plan de pruebas

| Área | Pruebas |
|---|---|
| **Aislamiento (RLS)** | Con usuarios de dos empresas: A no ve pedidos/auditoría/miembros de B (SELECT, y UPDATE/DELETE/INSERT desde cliente deben fallar). Usuario sin membresía: 0 filas. `anon`: 0 acceso |
| **Roles** | Matriz de la sección 4, caso por caso: operador no lee auditoría, auditor no reintenta, nadie escala su propio rol |
| **Idempotencia** | 50 llamadas concurrentes a `ingest_order` con el mismo `external_id` → 1 fila en `orders`, 49 eventos `DUPLICATE_DETECTED`. Mismo `external_id` en otra empresa u otra fuente → permitido |
| **Auditoría** | `UPDATE`/`DELETE`/`TRUNCATE` sobre `audit_log` fallan con `service_role` y con admin |
| **Estados** | Transiciones inválidas rechazadas; cada transición genera su evento en la misma transacción |
| **Fallos/reintentos** | Fallo forzado → un solo `failed_orders` abierto; reintentos incrementan contador; al `max_retries` pasa a `abandoned`; reintento exitoso no crea pedido nuevo |
| **Migración** | Verificaciones de la sección 9, ensayo repetido dos veces con resultado idéntico |
| **n8n E2E** | Flujo feliz, rechazo, duplicado, error y reintento con datos FICT-SHOP en staging |
| **Seguridad** | Revisión de que ninguna clave `service_role` está en el bundle del frontend ni en workflows exportados; escaneo de secretos; MFA admin |
| **Carga básica** | Ráfagas de pedidos y consultas del dashboard con volumen simulado; revisar planes de consulta (`EXPLAIN`) |

---

## 11. Plan de despliegue

1. **Etapa 1 – Diseño (actual):** esta entrega; esperas tu aprobación y respuestas a la sección 0.
2. **Etapa 2 – Staging:** crear proyecto Supabase de staging, aplicar SQL (como migraciones versionadas con Supabase CLI), correr pruebas de RLS/idempotencia.
3. **Etapa 3 – Migración de ensayo** en staging con los respaldos, verificaciones completas.
4. **Etapa 4 – n8n:** analizar el workflow exportado, adaptar en una copia apuntando a staging, pruebas E2E.
5. **Etapa 5 – Dashboard:** MVP (pedidos, auditoría, errores, usuarios), pruebas por rol.
6. **Etapa 6 – Producción:** proyecto Supabase de producción (plan con backups/PITR), migraciones idénticas a las de staging, migración de datos con transacción y verificaciones, cutover de n8n, monitoreo (alertas por fallos abiertos, errores de n8n), plan de rollback documentado.
7. **Etapa 7 – Endurecimiento comercial:** MFA, límites por plan, políticas de retención, documentación de soporte, alta de la primera empresa real.

**Puertas de aprobación:** tú apruebas al terminar cada etapa antes de pasar a la siguiente. No se implementa nada sin tu visto bueno.

---

## Limitaciones de este borrador

- El SQL no ha sido ejecutado ni probado; está pensado para revisarse y probarse en staging.
- Los nombres de eventos, columnas de `orders` y mapeos de migración son hipótesis hasta recibir los datos de la sección 0.
- Falta diseñar: trigger "no dejar empresa sin admin", planes/facturación, y el flujo exacto de invitaciones (Edge Function).
