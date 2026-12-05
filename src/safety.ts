import type { GroundingReceipt } from "./types";

interface SafetyRow {
  memory_id?: string;
  id?: string;
  low_confidence?: boolean;
}

/**
 * A row the server flags `low_confidence: true`: a retrieval candidate returned
 * as context (a closest match beside `no_match`, or a candidate on an
 * answerable page), never evidence. Only the boolean `true` says so; a row that
 * does not say it is a candidate is treated as evidence.
 */
function isCandidateRow(row: SafetyRow): boolean {
  return row.low_confidence === true;
}

export interface SafetyEnvelope {
  no_match: boolean;
  abstain_recommended: boolean;
  query_confidence: number;
  grounding: GroundingReceipt;
  evidence_ids: string[];
  evidence_claims?: unknown[];
  safety_contract_version: string;
  degraded?: boolean;
  sdk_safety_reason?: string;
  [key: string]: unknown;
}

const REQUIRED_FIELDS = [
  "no_match",
  "abstain_recommended",
  "query_confidence",
  "grounding",
  "evidence_ids",
  "safety_contract_version",
] as const;

/**
 * Validate the API-owned grounding receipt before exposing evidence to an agent.
 * A malformed or explicit no-match response is converted into one deterministic
 * no-match envelope. Degraded, evidence-bound rows remain visible together with
 * the API's abstention signal so the SDK cannot introduce a false negative.
 *
 * Every evidence row (`low_confidence` not `true`) must be bound to
 * `evidence_ids`. A candidate row (`low_confidence: true`) may be absent from
 * them: servers list candidates on answerable pages but not the closest matches
 * they return beside `no_match`. `no_match: true` may carry rows only when every
 * row is a candidate and `evidence_ids` is empty; those rows are kept as
 * context. Any evidence beside `no_match` is a contradiction and fails closed.
 *
 * A search that sent `known_memories` returns the page in two parts: the rows
 * in `results` and the rows the caller holds, by id, in `known_unchanged`.
 * Every rule above applies to the whole page, so a held row is evidence exactly
 * as it would be in `results`: a page whose every row is held is still an
 * answer, and a held evidence row must still be bound. A response without
 * `known_unchanged` (or with it null) is checked exactly as before.
 */
export function enforceSearchSafety<T extends object>(
  response: T,
  rowsKey: "results" | "sources" = "results",
): T & SafetyEnvelope {
  const data = { ...response } as Record<string, unknown>;
  const rawRows = data[rowsKey];
  const rows: SafetyRow[] = Array.isArray(rawRows) ? rawRows : [];
  // The rows of the page the caller already holds (search only).
  const rawHeld = rowsKey === "results" ? data.known_unchanged : undefined;
  const heldSent = rawHeld !== undefined && rawHeld !== null;
  const held: SafetyRow[] = Array.isArray(rawHeld) ? rawHeld : [];
  const rawOutdated = rowsKey === "results" ? data.known_outdated : undefined;
  const outdatedSent = rawOutdated !== undefined && rawOutdated !== null;
  const hasId = (entry: unknown): boolean => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const id = (entry as SafetyRow).memory_id;
    return typeof id === "string" && id.trim().length > 0;
  };
  const missing = REQUIRED_FIELDS.filter(
    (field) => !Object.prototype.hasOwnProperty.call(data, field),
  );

  let reason: string | undefined;
  if (missing.length > 0) {
    reason = `missing_safety_fields:${missing.join(",")}`;
  } else if (
    typeof data.no_match !== "boolean" ||
    typeof data.abstain_recommended !== "boolean"
  ) {
    reason = "invalid_abstention_fields";
  } else if (
    typeof data.query_confidence !== "number" ||
    !Number.isFinite(data.query_confidence) ||
    data.query_confidence < 0 ||
    data.query_confidence > 1
  ) {
    reason = "invalid_query_confidence";
  } else if (
    typeof data.grounding !== "object" ||
    data.grounding === null ||
    Array.isArray(data.grounding)
  ) {
    reason = "invalid_grounding_receipt";
  } else if (!Array.isArray(data.evidence_ids)) {
    reason = "invalid_evidence_ids";
  } else if (data.safety_contract_version !== "search-safety-v1") {
    reason = "unsupported_safety_contract_version";
  } else if (!Array.isArray(rawRows)) {
    reason = "invalid_evidence_rows";
  } else if (data.evidence_ids.some((id) => typeof id !== "string" || !id.trim())) {
    reason = "invalid_evidence_ids";
  } else if (new Set(data.evidence_ids).size !== data.evidence_ids.length) {
    reason = "duplicate_evidence_ids";
  } else if (rows.some((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return true;
    const id = "memory_id" in row ? row.memory_id : row.id;
    return typeof id !== "string" || !id.trim() ||
      ("memory_id" in row && "id" in row && row.memory_id !== row.id);
  })) {
    reason = "invalid_evidence_row_identity";
  } else if (heldSent && (!Array.isArray(rawHeld) || !held.every(hasId))) {
    reason = "invalid_known_unchanged";
  } else if (
    heldSent &&
    (new Set(held.map((entry) => entry.memory_id)).size !== held.length ||
      held.some((entry) =>
        rows.some((row) => ("memory_id" in row ? row.memory_id : row.id) === entry.memory_id),
      ))
  ) {
    // Each row of the page is either returned or held, once.
    reason = "duplicate_known_unchanged";
  } else if (
    outdatedSent &&
    (!Array.isArray(rawOutdated) || !rawOutdated.every(hasId))
  ) {
    reason = "invalid_known_outdated";
  } else if (rows.length === 0 && held.length === 0 && data.no_match === false) {
    reason = "no_evidence_rows";
  } else {
    const evidenceIds = new Set(data.evidence_ids.map(String));
    // Candidate rows need no binding; every other row, returned or held, is
    // evidence.
    const evidenceRowIds = [...rows, ...held]
      .filter((row) => !isCandidateRow(row))
      .map((row) => row.memory_id ?? row.id)
      .filter((value): value is string => typeof value === "string" && value.length > 0);
    if (evidenceRowIds.some((value) => !evidenceIds.has(value))) {
      reason = "rows_not_bound_to_evidence_ids";
    } else if (data.no_match && (evidenceRowIds.length > 0 || evidenceIds.size > 0)) {
      reason = "no_match_contains_evidence";
    }
  }

  // An explicit no match keeps its candidate rows (the closest memories about
  // the same subject, every one `low_confidence: true`) as context: nothing
  // answers, and these are what is closest. A malformed envelope keeps nothing.
  if (reason || data.no_match === true) {
    const contextRows = reason ? [] : rows.filter(isCandidateRow);
    data[rowsKey] = contextRows;
    const heldContext = reason ? [] : held.filter(isCandidateRow);
    if (heldSent) data.known_unchanged = heldContext;
    if (reason && outdatedSent) data.known_outdated = [];
    if (rowsKey === "results") data.total = contextRows.length + heldContext.length;
    data.no_match = true;
    data.abstain_recommended = true;
    data.query_confidence = 0;
    data.evidence_ids = [];
    data.evidence_claims = [];
    if (rowsKey === "sources") {
      data.answer = null;
      data.citations = [];
    }
    if (reason) {
      data.sdk_safety_reason = reason;
      data.grounding = { status: "no_grounded_match", reason };
    }
  } else if (data.degraded === true || data.abstain_recommended === true) {
    data.sdk_safety_reason = "degraded_evidence_preserved";
  }

  return data as unknown as T & SafetyEnvelope;
}
