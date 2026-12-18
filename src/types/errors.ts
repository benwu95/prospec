/**
 * Prospec Error hierarchy
 *
 * All custom errors extend ProspecError and carry:
 * - message: user-readable error description
 * - code: machine-readable error code (UPPER_SNAKE_CASE)
 * - suggestion: actionable fix recommendation
 */

import type { CircuitBreakerState, EscalationFailureDetails } from './cascade.js';
import type { AbandonFailureDetails } from './abandon.js';
import type { HistoryFailureDetails } from './history.js';
import { ALWAYS_ESCALATE_CATEGORIES, MAX_TEST_TIMEOUT_MS, PAUSE_AT_ENV_VAR, PAUSE_AT_NONE, PAUSE_STATIONS } from './config.js';
import { TEST_GATE_NOT_ADJUDICATED, scopedTestGateRemediation, testGateRemediation, type TestGateEntrance } from './station.js';

export class ProspecError extends Error {
  readonly code: string;
  readonly suggestion: string;

  constructor(
    message: string,
    code: string,
    suggestion: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ProspecError';
    this.code = code;
    this.suggestion = suggestion;
  }
}

export interface MetadataWriteFailure {
  metadataPath: string;
  claimPath: string;
  metadata_published: boolean;
}

export class MetadataWriteError extends ProspecError {
  constructor(readonly details: MetadataWriteFailure, cause: unknown) {
    super(`Metadata publication incomplete (metadata_published=${details.metadata_published}): ${cause instanceof Error ? cause.message : String(cause)}`,
      'METADATA_WRITE_FAILED',
      `Inspect current metadata at ${details.metadataPath} and claim ${details.claimPath}. Retry against current state after the active writer completes. If the claim remains, confirm no writer owns it before manual removal; do not automatically unlock or replay a published update.`,
      { cause });
    this.name = 'MetadataWriteError';
  }
}

export interface SignoffWriteFailure {
  metadataPath: string;
  decisionPath?: string;
  decision_published: boolean;
  metadata_recorded: boolean;
}

export class SignoffWriteError extends ProspecError {
  constructor(readonly details: SignoffWriteFailure, cause: unknown) {
    super(`Sign-off publication incomplete (decision_published=${details.decision_published}, metadata_recorded=${details.metadata_recorded}): ${cause instanceof Error ? cause.message : String(cause)}`,
      'SIGNOFF_WRITE_FAILED',
      `Inspect current metadata at ${details.metadataPath}${details.decisionPath ? ` and decision at ${details.decisionPath}` : ''}; run prospec status before retrying against current inputs. Published files are retained.`,
      { cause });
    this.name = 'SignoffWriteError';
  }
}

export class AbandonError extends ProspecError {
  constructor(readonly details: AbandonFailureDetails, cause: unknown) {
    super(`Abandonment incomplete during ${details.phase}: ${String(cause)}`,
      'ABANDON_INCOMPLETE',
      `Inspect source ${details.sourceDir}, abandoned destination ${details.archiveDir}, and preservation ${details.preservationDir}.${details.stagingDir ? ` Staging: ${details.stagingDir}; operation: ${details.operationPath}.` : ''} Compare retained entries and reconcile before retrying. Do not overwrite either copy.`,
      { cause });
    this.name = 'AbandonError';
  }
}

export class HistoryError extends ProspecError {
  constructor(message: string, readonly details: HistoryFailureDetails, cause?: unknown) {
    super(`Terminal history incomplete during ${details.phase}: ${message}`, 'HISTORY_INCOMPLETE',
      `Inspect source ${details.sourceDir}, staging ${details.stagingDir}, final ${details.finalDir}, and operation ${details.operationPath}. Retain all copies and reconcile before retrying.`, { cause });
    this.name = 'HistoryError';
  }
}

/** Shared typed refusal/partial outcome; the CLI renders the service's decision. */
export class EscalationError extends ProspecError {
  readonly details: EscalationFailureDetails;

  constructor(message: string, suggestion: string, details: EscalationFailureDetails, cause?: unknown) {
    super(message, 'ESCALATION_REFUSED', suggestion, { cause });
    this.name = 'EscalationError';
    this.details = details;
  }
}

// --- Config errors ---

export class ConfigNotFound extends ProspecError {
  constructor(path?: string) {
    super(
      path
        ? `Config file not found: ${path}`
        : 'Config file .prospec.yaml not found',
      'CONFIG_NOT_FOUND',
      'Run `prospec init` first to initialize the project',
    );
    this.name = 'ConfigNotFound';
  }
}

export class ConfigInvalid extends ProspecError {
  constructor(details: string, suggestion = 'Check that the format of .prospec.yaml is correct') {
    super(
      `Config validation failed: ${details}`,
      'CONFIG_INVALID',
      suggestion,
    );
    this.name = 'ConfigInvalid';
  }
}

/**
 * `prospec upgrade` met a `knowledge.base_path` naming a directory other than the
 * fixed `{base_dir}/ai-knowledge`. The steps are fixed text: the CLI does not
 * inspect the filesystem to tailor them, and never moves or deletes anything.
 */
export class KnowledgePathMigrationRequired extends ProspecError {
  constructor(configured: string, fixedDir: string) {
    const fixed = JSON.stringify(fixedDir);
    super(
      `knowledge.base_path is no longer configurable: the Knowledge directory is always ${fixed}, but .prospec.yaml names ${JSON.stringify(configured)}`,
      'KNOWLEDGE_PATH_MIGRATION',
      `Move the Knowledge files from ${JSON.stringify(configured)} into ${fixed} (merge when ${fixed} already exists; skip when the two are the same directory or the old path no longer exists), delete knowledge.base_path from .prospec.yaml, then run prospec upgrade again`,
    );
    this.name = 'KnowledgePathMigrationRequired';
  }
}

export class PauseAtInvalid extends ProspecError {
  constructor(source: string, value: string) {
    super(
      `Invalid pause setting in ${source}: ${value}`,
      'PAUSE_AT_INVALID',
      `Valid station names: ${PAUSE_STATIONS.join(', ')} (comma-separated in ${PAUSE_AT_ENV_VAR}, a YAML list such as [${PAUSE_STATIONS[0]}] in workflow.pause_at); only on the human's instruction, set ${PAUSE_AT_ENV_VAR} to ${PAUSE_AT_NONE} (or an empty string) to disable pausing for this run`,
    );
    this.name = 'PauseAtInvalid';
  }
}

export class AlwaysEscalateInvalid extends ProspecError {
  constructor(value: string) {
    super(
      `Invalid escalation categories in .prospec.yaml workflow.always_escalate: ${value}`,
      'ALWAYS_ESCALATE_INVALID',
      `Use a YAML list of category names: ${ALWAYS_ESCALATE_CATEGORIES.join(', ')} (omit the key for all of them)`,
    );
    this.name = 'AlwaysEscalateInvalid';
  }
}

export class TestTimeoutInvalid extends ProspecError {
  constructor(value: string) {
    super(
      `Invalid test timeout in .prospec.yaml tech_stack.test_timeout_ms: ${value}`,
      'TEST_TIMEOUT_INVALID',
      `Use an integer number of milliseconds from 1 to ${MAX_TEST_TIMEOUT_MS}, or omit the key to keep the default`,
    );
    this.name = 'TestTimeoutInvalid';
  }
}

export class TestQueueSettingInvalid extends ProspecError {
  constructor(key: 'test_queue_wait_ms' | 'test_queue_lease_ms', value: string, min: number, max: number) {
    super(
      `Invalid test queue setting in .prospec.yaml tech_stack.${key}: ${value}`,
      'TEST_QUEUE_SETTING_INVALID',
      `Use an integer number of milliseconds from ${min} to ${max}, or omit the key to keep the default`,
    );
    this.name = 'TestQueueSettingInvalid';
  }
}

/** The repository test queue cannot be used. The caller runs nothing: skipping the queue
 *  silently would give up the one-run-at-a-time guarantee it exists for. */
export class TestQueueUnavailable extends ProspecError {
  constructor(readonly queuePath: string, reason: string, suggestion?: string) {
    super(
      `Test queue unavailable at ${queuePath}: ${reason}`,
      'TEST_QUEUE_UNAVAILABLE',
      suggestion ?? 'Make the path readable and writable, or remove it once no test run of this repository is in progress',
    );
    this.name = 'TestQueueUnavailable';
  }
}

export class ExclusiveCommandMissing extends ProspecError {
  constructor() {
    super(
      'No command given to run',
      'EXCLUSIVE_COMMAND_MISSING',
      'Pass the command after `--`, e.g. `prospec exclusive -- pnpm test`',
    );
    this.name = 'ExclusiveCommandMissing';
  }
}

// --- File system errors ---

export class ScanError extends ProspecError {
  constructor(path: string, cause?: string) {
    super(
      `Scan failed: ${path}${cause ? ` (${cause})` : ''}`,
      'SCAN_ERROR',
      'Verify the directory path is correct and readable',
    );
    this.name = 'ScanError';
  }
}

export class WriteError extends ProspecError {
  constructor(path: string, cause?: string) {
    super(
      `Write failed: ${path}${cause ? ` (${cause})` : ''}`,
      'WRITE_ERROR',
      'Verify the target path is writable',
    );
    this.name = 'WriteError';
  }
}

export class PermissionError extends WriteError {
  constructor(path: string) {
    super(path, 'Permission denied');
    this.name = 'PermissionError';
  }
}

// --- Parse errors ---

export class YamlParseError extends ProspecError {
  constructor(path: string, cause?: string) {
    super(
      `YAML parse failed: ${path}${cause ? ` (${cause})` : ''}`,
      'YAML_PARSE_ERROR',
      'Check that the YAML file syntax is correct',
    );
    this.name = 'YamlParseError';
  }
}

// --- Template errors ---

export class TemplateError extends ProspecError {
  constructor(templateName: string, cause?: string) {
    super(
      `Template processing failed: ${templateName}${cause ? ` (${cause})` : ''}`,
      'TEMPLATE_ERROR',
      'Verify the template file exists and is correctly formatted',
    );
    this.name = 'TemplateError';
  }
}

// --- Detection errors ---

export class ModuleDetectionError extends ProspecError {
  constructor(detail?: string, options?: { cause?: unknown }) {
    super(
      `Module detection failed${detail ? `: ${detail}` : ''}`,
      'MODULE_DETECTION_ERROR',
      'Verify the project structure is as expected, or create module-map.yaml manually',
      options,
    );
    this.name = 'ModuleDetectionError';
  }
}

// --- Drift errors ---

export class DriftReportInvalid extends ProspecError {
  constructor(path: string, details: string) {
    super(
      `Drift report validation failed: ${path} (${details})`,
      'DRIFT_REPORT_INVALID',
      'Regenerate the report with `prospec check --json` — do not edit it by hand',
    );
    this.name = 'DriftReportInvalid';
  }
}

// --- Change metadata errors ---

export class MetadataValidationError extends ProspecError {
  constructor(changeName: string, details: string) {
    super(
      `Change metadata validation failed: ${changeName} (${details})`,
      'METADATA_VALIDATION_FAILED',
      'Fix the named field in .prospec/changes/<change>/metadata.yaml — field order and value shape are defined by the metadata-format reference',
    );
    this.name = 'MetadataValidationError';
  }
}

// --- MCP errors ---

export class McpResourceNotFound extends ProspecError {
  constructor(uri: string, cause?: string) {
    super(
      `MCP resource not found: ${uri}${cause ? ` (${cause})` : ''}`,
      'MCP_RESOURCE_NOT_FOUND',
      'List available resources first, or verify the module/spec name exists',
    );
    this.name = 'McpResourceNotFound';
  }
}

// --- State errors ---

export class AlreadyExistsError extends ProspecError {
  constructor(target: string) {
    super(
      `${target} already exists`,
      'ALREADY_EXISTS',
      'To reinitialize, delete the existing file first',
    );
    this.name = 'AlreadyExistsError';
  }
}

export class PrerequisiteError extends ProspecError {
  constructor(missing: string, suggestion?: string) {
    super(
      `Prerequisite not met: ${missing}`,
      'PREREQUISITE_ERROR',
      suggestion ?? 'Complete the required prerequisite steps first',
    );
    this.name = 'PrerequisiteError';
  }
}

export class InvalidTransitionError extends ProspecError {
  constructor(changeName: string, current: string, target: string, validTargets: string[]) {
    super(
      `Invalid status transition for ${changeName}: ${current} → ${target} (forward-only)`,
      'INVALID_TRANSITION',
      validTargets.length > 0
        ? `Valid transitions from ${current}: ${validTargets.join(', ')}`
        : `${current} has no further \`change status\` target — later statuses (if any) are minted by their own gates`,
    );
    this.name = 'InvalidTransitionError';
  }
}

// --- Test gate errors ---

/**
 * A lifecycle entrance refused for missing, stale or failing test evidence
 * (REQ-LIB-080). Carries the actual reason and the target-scoped remediation;
 * `circuitBreaker` is set when review merge's persistent-failure breaker
 * tripped, and `warningRecorded` when an exemption WARN was already persisted
 * before revalidation refused — the disclosed warning-only partial outcome.
 */
export class TestGateError extends ProspecError {
  readonly entrance: TestGateEntrance;
  readonly reason: string;
  readonly remediation: string;
  /** The scoped re-record, listed beside `remediation` at review merge when
   *  `test_evidence.scoped_command` is configured. */
  readonly scopedRemediation?: string;
  readonly circuitBreaker?: CircuitBreakerState;
  readonly warningRecorded: boolean;
  readonly escalation?: EscalationFailureDetails;

  constructor(options: {
    changeName: string;
    entrance: TestGateEntrance;
    reason: string;
    circuitBreaker?: CircuitBreakerState;
    warningRecorded?: boolean;
    escalation?: EscalationFailureDetails;
    /** Review merge with `test_evidence.scoped_command` set: list the scoped
     *  re-record beside the full one (REQ-LIB-118). */
    scopedAvailable?: boolean;
    cause?: unknown;
  }) {
    const remediation = testGateRemediation(options.changeName);
    const scopedRemediation = options.scopedAvailable ? scopedTestGateRemediation(options.changeName) : undefined;
    const run = scopedRemediation === undefined
      ? `Run \`${remediation}\``
      : `Run \`${scopedRemediation}\` (a scoped run, accepted by review merge only) or the full \`${remediation}\``;
    const warningRecorded = options.warningRecorded ?? false;
    super(
      `${options.entrance} refused for ${options.changeName}: ${options.reason}`,
      'TEST_GATE_REFUSED',
      warningRecorded
        ? `The \`${TEST_GATE_NOT_ADJUDICATED}\` warning was recorded in metadata.yaml but the merge was not completed — ${options.escalation?.persistence.artifact_persisted ? 'review.md was written; metadata acceptance did not complete' : 'review.md was left untouched'}. ${run}, then retry`
        : `${run}, then retry`,
      { cause: options.cause },
    );
    this.name = 'TestGateError';
    this.entrance = options.entrance;
    this.reason = options.reason;
    this.remediation = remediation;
    this.scopedRemediation = scopedRemediation;
    this.circuitBreaker = options.circuitBreaker;
    this.warningRecorded = warningRecorded;
    this.escalation = options.escalation;
  }
}

/**
 * A delegation operation was refused (REQ-SERVICES-120/121): issuing, receiving,
 * failing, or a sink settling the station. `code` tells them apart;
 * `ticket` names the stem when one is involved.
 */
export const DELEGATION_ERROR_CODES = {
  issue: 'DELEGATION_ISSUE_REFUSED',
  receive: 'DELEGATION_RECEIPT_REFUSED',
  fail: 'DELEGATION_FAIL_REFUSED',
  settle: 'DELEGATION_UNSETTLED',
} as const;
export type DelegationOperation = keyof typeof DELEGATION_ERROR_CODES;

export class DelegationRefusedError extends ProspecError {
  readonly operation: DelegationOperation;
  readonly ticket?: string;

  constructor(options: { operation: DelegationOperation; message: string; suggestion: string; ticket?: string }) {
    super(options.message, DELEGATION_ERROR_CODES[options.operation], options.suggestion);
    this.name = 'DelegationRefusedError';
    this.operation = options.operation;
    this.ticket = options.ticket;
  }
}
