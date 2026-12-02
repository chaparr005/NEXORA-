// Espejo del esquema SQL v0.2 (supabase/migrations). No renombrar campos ni valores.

export type OrgRole = 'admin' | 'operator' | 'auditor';
export type MemberStatus = 'invited' | 'active' | 'suspended';
export type OrderStatus =
  | 'received' | 'validated' | 'rejected' | 'processing' | 'processed' | 'failed' | 'discarded';
export type FailedStatus = 'pending' | 'retry_requested' | 'retrying' | 'resolved' | 'abandoned';
export type ErrorClass = 'transient' | 'permanent' | 'unknown';
export type AttemptTrigger = 'initial' | 'auto' | 'manual';
export type AttemptOutcome = 'in_progress' | 'failed' | 'succeeded';
export type HealthStatus = 'unknown' | 'healthy' | 'degraded' | 'down' | 'inactive';
export type AlertType =
  | 'error_accumulation' | 'integration_inactive' | 'order_stuck' | 'retries_exhausted'
  | 'repeated_error' | 'connection_problem' | 'duplicate_conflict';
export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical';
export type AlertStatus = 'open' | 'acknowledged' | 'resolved' | 'auto_resolved';
export type AbandonedReason = 'max_retries' | 'permanent_error';
export type ResolutionType = 'retry_completed' | 'manually_processed' | 'discarded';
export type ActorType = 'system' | 'n8n' | 'user' | 'platform_admin' | 'scheduler';

export type AuditEventType =
  | 'ORDER_RECEIVED' | 'ORDER_VALIDATED' | 'ORDER_REJECTED' | 'DUPLICATE_DETECTED'
  | 'ORDER_PROCESSING' | 'ORDER_PROCESSED' | 'ERROR'
  | 'RETRY_REQUESTED' | 'RETRY_STARTED' | 'RETRY_SUCCEEDED' | 'RETRY_EXHAUSTED'
  | 'FAILURE_RESOLVED_MANUALLY'
  | 'ALERT_RAISED' | 'ALERT_ACKNOWLEDGED' | 'ALERT_RESOLVED' | 'ALERT_RULE_UPDATED'
  | 'USER_ROLE_CHANGED' | 'MEMBER_INVITED' | 'MEMBER_ADDED' | 'MEMBER_REMOVED'
  | 'MEMBER_SUSPENDED' | 'MEMBER_REACTIVATED'
  | 'ORG_CREATED' | 'ORG_UPDATED' | 'ORG_SUSPENDED' | 'ORG_REACTIVATED'
  | 'INTEGRATION_CREATED' | 'INTEGRATION_UPDATED' | 'INTEGRATION_ACTIVATED'
  | 'INTEGRATION_DEACTIVATED' | 'INTEGRATION_SECRET_ROTATED'
  | 'SOURCE_CREATED' | 'SOURCE_UPDATED'
  | 'DATA_EXPORTED' | 'PAYLOAD_PURGED' | 'LEGACY_IMPORT';

export interface Organization {
  id: string; name: string; slug: string; is_test: boolean; is_active: boolean; timezone: string;
}

export interface Membership {
  organization_id: string; name: string; slug: string; role: OrgRole;
  member_status: MemberStatus; org_active: boolean; is_test: boolean;
}

export interface Member {
  organization_id: string; user_id: string; email: string; full_name: string | null;
  role: OrgRole; status: MemberStatus; invitation_expires_at: string | null; created_at: string;
}

export interface Integration {
  id: string; organization_id: string; provider: string; name: string;
  config: Record<string, unknown>; has_secret: boolean; is_active: boolean;
  expected_interval_minutes: number | null; health_status: HealthStatus;
  last_activity_at: string | null; last_received_at: string | null;
  last_error_at: string | null; last_error_message: string | null;
  consecutive_errors: number; created_at: string;
}

export interface OrderSource {
  id: string; organization_id: string; integration_id: string | null;
  source_key: string; name: string; is_active: boolean;
}

export interface ValidationResult {
  passed: boolean;
  checks: { rule: string; passed: boolean; message?: string }[];
}

export interface Order {
  id: string; organization_id: string; source: string; external_id: string; status: OrderStatus;
  rejection_code: string | null; rejection_reason: string | null;
  validation_result: ValidationResult | null;
  payload: Record<string, unknown>; normalized: Record<string, unknown> | null;
  payload_hash: string; payload_purged_at: string | null; run_id: string | null; is_test: boolean;
  received_at: string; validated_at: string | null; processing_started_at: string | null;
  processed_at: string | null; status_changed_at: string;
  duplicate_count: number; last_duplicate_at: string | null; has_conflicting_duplicate: boolean;
}

export interface DuplicateAttempt {
  id: number; organization_id: string; order_id: string; source: string; external_id: string;
  run_id: string | null; payload_hash: string; same_payload: boolean;
  payload: Record<string, unknown> | null; received_at: string;
}

export interface FailedOrder {
  id: string; organization_id: string; order_id: string; stage: string; error_class: ErrorClass;
  error_code: string | null; error_message: string | null; status: FailedStatus;
  retry_count: number; max_retries: number; next_retry_at: string | null;
  abandoned_reason: AbandonedReason | null; retry_requested_by: string | null;
  first_error_at: string; last_error_at: string; resolved_at: string | null;
  resolved_by: string | null; resolution_type: ResolutionType | null; resolution_note: string | null;
}

export interface FailedAttempt {
  id: number; organization_id: string; failed_order_id: string; attempt_no: number;
  trigger_type: AttemptTrigger; stage: string; outcome: AttemptOutcome;
  error_class: ErrorClass | null; error_code: string | null; error_message: string | null;
  run_id: string | null; requested_by: string | null; started_at: string; finished_at: string | null;
}

export interface Alert {
  id: string; organization_id: string; alert_type: AlertType; severity: AlertSeverity;
  status: AlertStatus; title: string; description: string | null;
  entity_type: string | null; entity_id: string | null; occurrence_count: number;
  suppressed_count: number; suggested_action: string | null; details: Record<string, unknown>;
  first_seen_at: string; last_seen_at: string; assigned_to: string | null;
  acknowledged_by: string | null; acknowledged_at: string | null;
  resolved_by: string | null; resolved_at: string | null; resolution_note: string | null;
}

export interface AuditEvent {
  id: number; organization_id: string; order_id: string | null; event_type: AuditEventType;
  source: string | null; external_id: string | null; run_id: string | null;
  actor_type: ActorType; actor_user_id: string | null; actor_email: string | null;
  entity_type: string | null; entity_id: string | null; details: Record<string, unknown>;
  is_test: boolean; created_at: string;
}

export interface TimelineEntry {
  event_at: string; event_type: AuditEventType; run_id: string | null; actor_type: ActorType;
  actor_label: string; details: Record<string, unknown>; ms_since_previous: number | null;
}

/** Resultado de dashboard_summary (ver docs/ARQUITECTURA_v0.2.md §15.2). */
export interface DashboardSummary {
  received: number; processed: number; rejected: number; failed: number; discarded: number;
  pending: number; duplicates: number; conflicting_duplicates: number;
  success_rate: number | null; rejection_rate: number | null;
  avg_processing_seconds: number | null; p95_processing_seconds: number | null;
  open_failures: number; active_alerts: number;
}

export interface TimeseriesPoint {
  bucket: string; received: number; processed: number; rejected: number; failed: number;
  avg_processing_seconds: number | null;
}

export interface RejectionReasonRow {
  rejection_code: string; reason_sample: string; total: number; pct: number;
}

/** Sesión del usuario actual. `aal` = nivel de garantía de autenticación (aal2 = pasó MFA). */
export interface Session {
  user_id: string; email: string; aal: 'aal1' | 'aal2'; is_platform_admin: boolean;
}

export interface OrderFilters {
  from: string; to: string; statuses?: OrderStatus[]; source?: string; integrationId?: string;
  query?: string; onlyWithDuplicates?: boolean; onlyConflicting?: boolean; onlyOpenFailure?: boolean;
  includeTest?: boolean;
}
