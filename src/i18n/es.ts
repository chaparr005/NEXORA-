// Todo el texto de la interfaz vive aquí (no en el JSX).
import type {
  AlertSeverity, AlertStatus, AlertType, AuditEventType, ErrorClass, FailedStatus, HealthStatus,
  OrderStatus, OrgRole,
} from '../data/types';

export const orderStatusLabel: Record<OrderStatus, string> = {
  received: 'Recibido', validated: 'Validado', processing: 'Procesando', processed: 'Procesado',
  rejected: 'Rechazado', failed: 'Fallido', discarded: 'Descartado',
};
export const failedStatusLabel: Record<FailedStatus, string> = {
  pending: 'Pendiente', retry_requested: 'Reintento solicitado', retrying: 'Reintentando',
  resolved: 'Resuelto', abandoned: 'Abandonado',
};
export const errorClassLabel: Record<ErrorClass, string> = {
  transient: 'Transitorio', permanent: 'Permanente', unknown: 'Desconocido',
};
export const severityLabel: Record<AlertSeverity, string> = {
  low: 'Baja', medium: 'Media', high: 'Alta', critical: 'Crítica',
};
export const alertStatusLabel: Record<AlertStatus, string> = {
  open: 'Abierta', acknowledged: 'Tomada', resolved: 'Atendida', auto_resolved: 'Resuelta automáticamente',
};
export const alertTypeLabel: Record<AlertType, string> = {
  error_accumulation: 'Acumulación de errores', integration_inactive: 'Integración inactiva',
  order_stuck: 'Pedidos estancados', retries_exhausted: 'Reintentos agotados',
  repeated_error: 'Error repetitivo', connection_problem: 'Problema de conexión',
  duplicate_conflict: 'Duplicado con contenido distinto',
};
export const healthLabel: Record<HealthStatus, string> = {
  healthy: 'Saludable', degraded: 'Degradada', down: 'Caída', unknown: 'Sin datos', inactive: 'Inactiva',
};
export const roleLabel: Record<OrgRole, string> = {
  admin: 'Administrador', operator: 'Operador', auditor: 'Auditor',
};
export const abandonedLabel = {
  max_retries: 'Reintentos agotados', permanent_error: 'Error permanente',
} as const;

export const eventLabel: Record<AuditEventType, string> = {
  ORDER_RECEIVED: 'Pedido recibido', ORDER_VALIDATED: 'Pedido validado', ORDER_REJECTED: 'Pedido rechazado',
  DUPLICATE_DETECTED: 'Duplicado detectado', ORDER_PROCESSING: 'Procesamiento iniciado',
  ORDER_PROCESSED: 'Pedido procesado', ERROR: 'Error', RETRY_REQUESTED: 'Reintento solicitado',
  RETRY_STARTED: 'Reintento iniciado', RETRY_SUCCEEDED: 'Reintento exitoso',
  RETRY_EXHAUSTED: 'Reintentos agotados', FAILURE_RESOLVED_MANUALLY: 'Fallo resuelto manualmente',
  ALERT_RAISED: 'Alerta generada', ALERT_ACKNOWLEDGED: 'Alerta tomada', ALERT_RESOLVED: 'Alerta atendida',
  ALERT_RULE_UPDATED: 'Regla de alerta actualizada', USER_ROLE_CHANGED: 'Rol cambiado',
  MEMBER_INVITED: 'Miembro invitado', MEMBER_ADDED: 'Miembro incorporado', MEMBER_REMOVED: 'Miembro quitado',
  MEMBER_SUSPENDED: 'Miembro suspendido', MEMBER_REACTIVATED: 'Miembro reactivado',
  ORG_CREATED: 'Empresa creada', ORG_UPDATED: 'Empresa actualizada', ORG_SUSPENDED: 'Empresa suspendida',
  ORG_REACTIVATED: 'Empresa reactivada', INTEGRATION_CREATED: 'Integración creada',
  INTEGRATION_UPDATED: 'Integración actualizada', INTEGRATION_ACTIVATED: 'Integración activada',
  INTEGRATION_DEACTIVATED: 'Integración desactivada', INTEGRATION_SECRET_ROTATED: 'Credencial rotada',
  SOURCE_CREATED: 'Fuente creada', SOURCE_UPDATED: 'Fuente actualizada', DATA_EXPORTED: 'Datos exportados',
  PAYLOAD_PURGED: 'Contenido purgado', LEGACY_IMPORT: 'Importación histórica',
};

export const actorLabel: Record<string, string> = {
  system: 'Sistema', n8n: 'n8n', scheduler: 'Programador', platform_admin: 'Superadmin',
};

export const es = {
  brand: 'NEXORA',
  demoBanner: 'Datos de demostración: nada de lo que ves es real ni se envía a ningún servidor.',
  nav: {
    overview: 'Resumen', orders: 'Pedidos', errors: 'Centro de errores', alerts: 'Alertas',
    integrations: 'Integraciones', reports: 'Reportes', audit: 'Auditoría', team: 'Equipo',
    settings: 'Configuración', platform: 'Plataforma', more: 'Más',
  },
  header: {
    search: 'Buscar pedidos, errores, alertas…', alerts: 'Alertas', theme: 'Cambiar tema',
    live: 'En vivo', updated: 'Actualizado', demoControls: 'Controles de demostración',
  },
  common: {
    loading: 'Cargando…', retry: 'Reintentar', cancel: 'Cancelar', confirm: 'Confirmar', close: 'Cerrar',
    clear: 'Limpiar filtros', copy: 'Copiar', copied: 'Copiado', none: '—', all: 'Todos',
    export: 'Exportar CSV', noData: 'Aún no hay datos', noResults: 'Los filtros no devuelven resultados',
    forbidden: 'No tiene acceso a esta sección', forbiddenHelp: 'Su rol actual no incluye este permiso.',
    mfaRequired: 'Esta acción requiere verificación en dos pasos (MFA).',
    errorTitle: 'No se pudo cargar', next: 'Siguiente', prev: 'Anterior', page: 'Página',
    of: 'de', rows: 'filas', test: 'Datos de prueba', comingSoon: 'Disponible en una fase posterior',
    comingSoonHelp: 'Está diseñado en docs/ARQUITECTURA_v0.2.md pero aún no se construye.',
    notFound: 'No encontrado', backToOverview: 'Volver al Resumen',
  },
  overview: {
    title: 'Resumen', attention: 'Requiere atención', allGood: 'Sin elementos que requieran atención.',
    ranges: { '24h': 'Últimas 24 h', '7d': 'Últimos 7 días', '30d': 'Últimos 30 días' },
    vsPrevious: 'vs. periodo anterior', instantHelp: 'Instantánea actual: no depende del rango de fechas.',
    kpi: {
      received: 'Recibidos', processed: 'Procesados', rejected: 'Rechazados', duplicates: 'Duplicados',
      pending: 'Pendientes', failed: 'Fallidos', successRate: 'Tasa de éxito', rejectionRate: 'Tasa de rechazo',
      avgTime: 'Tiempo promedio', p95: 'p95',
    },
    series: 'Evolución de pedidos', byStatus: 'Estado actual de los pedidos recibidos',
    topRejections: 'Principales motivos de rechazo', integrations: 'Salud de integraciones',
    openFailures: 'fallos abiertos', activeAlerts: 'alertas activas', recent: 'Actividad reciente',
    successHelp: 'procesados ÷ (procesados + rechazados + fallidos + descartados). Excluye pendientes.',
    showTest: 'Mostrar datos de prueba', source: 'Fuente', integration: 'Integración',
  },
  orders: {
    title: 'Pedidos', search: 'Buscar por ID externo, run ID o ID interno',
    cols: { external: 'ID externo', source: 'Fuente', status: 'Estado', received: 'Recibido', time: 'Tiempo', flags: 'Marcas' },
    onlyDuplicates: 'Con duplicados', onlyConflicting: 'Con contenido distinto', onlyOpenFailure: 'Con fallo abierto',
    conflictFlag: 'Duplicado con contenido distinto', failureFlag: 'Fallo abierto', duplicatesFlag: 'duplicados',
  },
  order: {
    internalId: 'ID interno', externalId: 'ID externo', source: 'Fuente', integration: 'Integración',
    runId: 'Run ID', received: 'Recibido', totalTime: 'Tiempo total', inProgress: 'En curso',
    tabs: { summary: 'Resumen', payload: 'Payload original', normalized: 'Normalizado', validations: 'Validaciones',
      errors: 'Errores y reintentos', duplicates: 'Duplicados', audit: 'Auditoría' },
    timeline: 'Línea de tiempo', noNormalized: 'Aún no hay datos normalizados.',
    purged: 'Contenido eliminado por la política de retención. Se conserva el hash.',
    noValidations: 'Este pedido todavía no tiene validaciones registradas.',
    noFailure: 'Este pedido no tiene fallos registrados.', noDuplicates: 'Este pedido no ha recibido duplicados.',
    conflictWarning: 'Este pedido volvió a llegar con contenido distinto. El contenido original NO se modificó.',
    original: 'Original', duplicateAttempt: 'Intento duplicado', same: 'Mismo contenido que el original',
    differs: 'Contenido distinto', hash: 'Hash del contenido', failedTime: 'Tiempo en fallo',
    stepFromPrev: 'desde el evento anterior', reason: 'Motivo', rule: 'Regla', result: 'Resultado',
    passed: 'Cumple', notPassed: 'No cumple',
  },
  errors: {
    title: 'Centro de errores',
    tabs: { retrying: 'Reintentando', pending: 'Pendientes', abandoned: 'Agotados / Permanentes', resolved: 'Resueltos' },
    cols: { order: 'Pedido', stage: 'Etapa', cls: 'Clase', code: 'Código', attempts: 'Intentos', next: 'Próximo reintento', last: 'Último error' },
    retryOne: 'Reintentar', retryBulk: 'Reintentar seleccionados', resolve: 'Resolver manualmente',
    alreadyRetrying: 'Ya hay un reintento en curso o solicitado.', readOnly: 'Su rol solo permite consultar.',
    groupBySignature: 'Agrupar por firma de error', history: 'Historial de intentos',
    retryConfirmTitle: 'Reintentar este pedido',
    retryConfirmBody: 'Se solicitará un reintento. NO se creará un pedido nuevo.',
    extraAttempt: 'El caso agotó sus reintentos: se concederá un intento adicional.',
    bulkTitle: 'Reintento masivo', bulkBody: 'Se solicitará el reintento de {n} casos. Se escalonarán 2 segundos entre cada uno para no saturar el sistema destino.',
    bulkSameCause: 'Los casos seleccionados comparten la misma firma de error: revise la causa antes de reintentar en masa.',
    bulkMax: 'Máximo 100 casos por solicitud.', bulkDone: '{n} reintentos solicitados',
    resolveTitle: 'Resolver manualmente', resolveManual: 'Procesado manualmente', resolveDiscard: 'Descartar pedido',
    noteLabel: 'Nota (obligatoria, mínimo 5 caracteres)', discardTypeWord: 'DESCARTAR',
    discardHelp: 'Escriba DESCARTAR para confirmar. El pedido quedará descartado y no podrá reprocesarse.',
    empty: 'No hay casos en este estado.', attemptsOf: 'Intento {n} de {m}', nextIn: 'Próximo reintento',
    backoffHelp: 'Espera 5 min × 2ⁿ (tope 6 h, ±10 %). El servidor decide el momento real.',
    triggers: { initial: 'Inicial', auto: 'Automático', manual: 'Manual' },
    outcomes: { in_progress: 'En curso', failed: 'Falló', succeeded: 'Exitoso' },
    requestedBy: 'Solicitado por', resolvedBy: 'Resuelto por', resolution: 'Resolución',
    resolutions: { retry_completed: 'Reintento completado', manually_processed: 'Procesado manualmente', discarded: 'Descartado' },
  },
  alerts: {
    title: 'Alertas', active: 'Activas', closed: 'Cerradas', empty: 'No hay alertas en esta vista.',
    take: 'Tomar', resolve: 'Marcar atendida', occurred: 'Ocurrió {n} veces', suggested: 'Acción sugerida',
    assignedTo: 'Responsable', note: 'Nota de atención', handledBy: 'Atendida por', takenBy: 'Tomada por',
    dedupeHelp: 'Las alertas repetidas se agrupan y las recurrencias recientes se suprimen temporalmente.',
    external: 'Notificaciones externas — próximamente', entity: 'Entidad relacionada',
  },
  integrations: {
    title: 'Integraciones', provider: 'Proveedor', lastReceived: 'Última recepción', lastActivity: 'Última actividad',
    lastError: 'Último error', secretOk: 'Credencial configurada', secretMissing: 'Sin credencial',
    active: 'Activa', inactive: 'Inactiva', sources: 'Fuentes', noSources: 'Sin fuentes asociadas',
    readOnlyNote: 'Pantalla de solo lectura en esta fase. La gestión (crear, desactivar, rotar credencial) llega en la Fase 2.',
    noSecretsNote: 'Las credenciales nunca se muestran en la interfaz.', expected: 'Intervalo esperado', minutes: 'min',
  },
  audit: {
    title: 'Auditoría', immutable: 'La auditoría es inmutable.', cols: { date: 'Fecha', event: 'Evento', actor: 'Actor', order: 'Pedido', run: 'Run ID' },
    filterEvent: 'Evento', search: 'Buscar por ID externo o run ID', exportNote: 'Cada exportación queda registrada.',
  },
  team: {
    title: 'Equipo', cols: { member: 'Miembro', role: 'Rol', status: 'Estado' },
    status: { active: 'Activo', invited: 'Invitado', suspended: 'Suspendido' } as const,
    expired: 'Invitación vencida', readOnlyNote: 'La gestión de miembros (invitar, cambiar rol, suspender) llega en la Fase 3.',
  },
  org: { select: 'Seleccione una empresa', suspended: 'Empresa suspendida', suspendedHelp: 'El acceso está bloqueado. Contacte al soporte de NEXORA.', test: 'Pruebas' },
  demo: { role: 'Rol de demostración', mfa: 'MFA verificado (aal2)', platform: 'Superadministrador', note: 'Solo con datos simulados.' },
  search: { placeholder: 'Buscar por ID externo, run ID…', minChars: 'Escriba al menos 2 caracteres.', noResults: 'Sin resultados.', hint: 'Ctrl/⌘ + K' },
} as const;

export type Es = typeof es;
