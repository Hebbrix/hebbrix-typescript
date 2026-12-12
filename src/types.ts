/**
 * Type definitions for AI Memory SDK
 */

export interface ClientConfig {
  apiKey?: string;
  baseUrl?: string;
  timeout?: number;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user_id: string;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_verified: boolean;
  tier: "free" | "starter" | "pro" | "enterprise";
}

export interface Collection {
  id: string;
  name: string;
  description?: string;
  is_active: boolean;
  memory_count: number;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface Memory {
  id: string;
  collection_id: string;
  content: string;
  importance: number;
  source_type: string;
  source_reference?: string;
  access_count: number;
  last_accessed_at?: string;
  /** Authoritative indexing state returned by GET /v1/memories/{id}. */
  processing_status?: string;
  /** True only when the memory is available to search. */
  searchable?: boolean;
  searchability_reason?: string;
  conflict_status?: string;
  /** The stored link to the memory that replaced this one. */
  superseded_by_id?: string | null;
  /** Its standing among the versions of what it states, as on a search row. */
  revision_status?: RevisionStatus;
  is_current?: boolean;
  superseded_by?: string | null;
  /** `GET /v1/memories/{id}`: the memories a stored link says this one replaced. */
  supersedes?: string[] | null;
  /** `GET /v1/memories/{id}`: when this memory stopped being current. */
  valid_until?: string | null;
  /** `GET /v1/memories/{id}`: when the statement was made. */
  stated_at?: string | null;
  /** `GET /v1/memories/{id}`: a stored link, or a later memory that takes this one back. */
  currency_basis?: CurrencyBasis | null;
  /** `GET /v1/memories/{id}`: values no longer current; other details may still hold. */
  replaced_values?: string[] | null;
  /** `GET /v1/memories/{id}`: whether the decision on what this record corrects has run. */
  revision_link_status?: "pending" | "completed" | "failed" | null;
  outbox_event_id?: string;
  status_url?: string;
  created_at: string;
  updated_at: string;
}

export interface MemoryWithMetadata extends Memory {
  metadata: Record<string, any>;
}

export interface SearchResult {
  memory_id: string;
  content: string;
  score: number;
  rerank_score?: number | null;
  /** Unrounded provider signal, not a calibrated correctness probability. */
  raw_rerank_score?: number | null;
  metadata: Record<string, any>;
  created_at: string;
  updated_at?: string;
  rank?: number;
  /** True only for weak or unverified matches. */
  low_confidence?: boolean;
  /**
   * Why a low_confidence row is flagged, as what to do with it (server 1.4.62); null for evidence.
   * A rule flagged "unverified" with evidence_role "applicable_rule" is still the rule to follow.
   */
  flag_reason?:
    | "unverified" | "related" | "other_entity" | "not_current" | "other_occasion" | "hypothetical"
    | "ruled_out" | "conflicting" | "pending" | null;
  /** Proper names and record identifiers this memory names ([] = none). */
  applies_to?: string[];
  /** match | partial | mismatch | unscoped versus `query_entities`; null when the query names none. */
  entity_match?: "match" | "partial" | "mismatch" | "unscoped" | null;
  /**
   * answer: certified evidence; applicable_rule: a current rule that speaks to
   * the asked case, not verified to decide it (policy context for your model,
   * never an authorization); related: anything else returned.
   */
  evidence_role?: "answer" | "applicable_rule" | "related" | null;
  /** False when a correction or a later memory replaced this one. */
  is_current?: boolean;
  /** Its standing among the versions of what it states. */
  revision_status?: RevisionStatus;
  superseded_by?: string | null;
  /** The memories this one replaced. */
  supersedes?: string[] | null;
  /** With `conflicting`: the returned memories it contradicts, latest stated first. */
  conflicts_with?: string[] | null;
  valid_until?: string | null;
  /** When the statement was made; order versions by it, not by `created_at`. */
  stated_at?: string | null;
  replaced_values?: string[] | null;
  currency_basis?: CurrencyBasis | null;
  /**
   * Searches that send `known_memories` (server 1.4.61): the version this row
   * shows (its ETag); null for a document passage, which has none.
   */
  etag?: string | null;
  /**
   * Searches that send `known_memories`: `new` (not held), `changed` (held at
   * another version: replace your copy) or `same` (held at this version,
   * returned because it is history, never current evidence).
   */
  known_status?: KnownStatus;
}

export type KnownStatus = "new" | "changed" | "same";

/** A memory you hold and the version you hold (its ETag), for `known_memories`. */
export interface KnownMemory {
  memory_id: string;
  etag: string;
}

/**
 * A row of the page you hold at the version shown, taken off `results`: your
 * copy is its content. Still evidence when the page says so.
 */
export interface KnownUnchanged {
  memory_id: string;
  rank?: number;
  score?: number;
  evidence_role?: "answer" | "applicable_rule" | "related" | null;
  low_confidence?: boolean;
  low_confidence_reason?: string | null;
}

/** A memory you hold, not on this page, whose version you hold is no longer current. */
export interface KnownOutdated {
  memory_id: string;
  /** changed (edited, still current), ended, superseded, or deleted (no memory of the scope searched has the id now). */
  status: "changed" | "ended" | "superseded" | "deleted";
  /** The memory that replaced it, as stored. */
  replaced_by?: string | null;
  /** The current memory its line of versions ends in; null when none. */
  current_memory_id?: string | null;
}

/** What a response lets a caller do. `shouldAnswer` decides from it in code. */
export type AnswerStatus =
  | "answerable"
  | "conflicting"
  | "superseded"
  | "unverified"
  | "indexing"
  | "no_relevant_memory"
  | "unavailable";

/** Whether an answerable response covers its whole scope: `final` (every memory
 * accepted for the scope was indexed), `provisional` (answerable from what is
 * indexed now; a pending memory may change it) or `none` (nothing to act on). */
export type AnswerFinality = "final" | "provisional" | "none";

export type RevisionStatus =
  | "current"
  | "superseded"
  | "conflicting"
  | "historical";

export type CurrencyBasis = "revision" | "later_memory";

/** Availability of accepted memories in the exact scope searched. */
export interface ScopeIndexing {
  status: "ready" | "incomplete" | "failed" | "unknown";
  pending_memories?: number;
  failed_memories?: number;
  capped?: boolean;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  total: number;
  search_type: string;
  processing_time_ms: number;
  no_match: boolean;
  abstain_recommended: boolean;
  /** What this response lets a caller do, in one value. */
  answer_status?: AnswerStatus;
  /** `final` only when the whole scope was indexed; act on `final` for
   * decisions that must cover the whole scope. */
  answer_finality?: AnswerFinality;
  /** Whether memories accepted for this scope are still being indexed. */
  indexing?: ScopeIndexing | null;
  query_confidence: number;
  grounding: GroundingReceipt;
  evidence_ids: string[];
  evidence_claims?: EvidenceClaim[];
  safety_contract_version: string;
  degraded?: boolean;
  sdk_safety_reason?: string;
  proof_context?: ProofContext;
  confidence_reason?: string | null;
  /** Entities the query names; compared with each row's `applies_to`. */
  query_entities?: string[];
  /** Standing profile facts and preferences (`include_profile: true`). */
  profile?: SearchProfile | null;
  /** "compact" when the compact projection was applied. */
  view?: "compact";
  /**
   * Searches that send `known_memories`: the rows of the page you hold at the
   * version shown (`results` + `known_unchanged` is the page).
   */
  known_unchanged?: KnownUnchanged[];
  /** Searches that send `known_memories`: held memories not on the page that are no longer current. */
  known_outdated?: KnownOutdated[];
}

export interface SearchProfile {
  status: "ok" | "unavailable";
  facts: Array<{
    id?: string;
    category?: string;
    key?: string;
    value?: string;
    confidence?: number;
    updated_at?: string;
  }>;
  count: number;
  avoid_topics?: string[];
  end_user_id?: string | null;
  as_of?: string | null;
  /** The exact scope whose facts these are (servers that report it). */
  scope?: {
    collection_id?: string | null;
    end_user_id?: string | null;
    agent_id?: string | null;
  };
  /**
   * Whether recent writes of this scope are still being projected into the
   * profile: `pending` means a fact may still appear or change (with the
   * number of unfinished writes, `capped` when it is at least that many);
   * `ready` means every accepted write is reflected.
   */
  projection?: {
    status: "pending" | "ready" | "failed" | "unknown";
    pending_writes?: number | null;
    /** `failed`: writes that will not be reflected unless their receipt is retried. */
    failed_writes?: number | null;
    failure?: { reason: string; retryable: boolean } | null;
    /** Poll again after this many seconds while `pending` or `failed`. */
    retry_after_seconds?: number | null;
    capped?: boolean;
  };
}

export interface GroundingReceipt {
  status: string;
  reason?: string;
  contract_version?: string;
  [key: string]: unknown;
}

export interface EvidenceClaim {
  memory_id: string;
  claims: Record<string, unknown>;
}

export interface ProofContext {
  schema_version: "proofloop-context-v1";
  context_id: string;
  token: string;
  manifest_digest: string;
  evidence_manifest: Record<string, any>;
  trace_id?: string;
  issued_at: string;
  expires_at: string;
}

export interface ProofLoopCandidate {
  action_key: string;
  description?: string;
  features?: Record<string, any>;
  /**
   * Exact memories this action applies, such as its runbook (at most 50).
   * When this candidate becomes the decision's action, its outcome is
   * credited to these memories. A proof_context attests what was retrieved
   * but never earns per-memory outcome credit by itself.
   */
  memory_ids?: string[];
}

/** A machine-readable advice gate, never execution permission. */
export interface ActionAdviceReceipt {
  gate: "ASK" | "REVIEW" | "ACT" | "BLOCK";
  recommendation: string;
  recommended_action: string;
  action_confidence?: number | null;
  blocked_by?: string | null;
  blocked_hint?: string | null;
  autonomy_evidence?: Record<string, unknown>;
  action_evidence?: Record<string, unknown>[];
  authorization_granted: false;
  execution_permission_required: true;
  [key: string]: unknown;
}

export interface ProofLoopDecisionParams {
  policy_key: string;
  mode?: "auto" | "observe" | "recommend" | "explore" | "shadow";
  /** A bounded proposal for one server-sampled decision, never outcome evidence. */
  prior_action?: string;
  prior_strength?: number;
  episode_id?: string;
  candidates: ProofLoopCandidate[];
  proof_context?: ProofContext | string;
  collection_id?: string;
  user_id?: string;
  /** The agent whose decision this is, as its own scope (see `EvidenceScope`). */
  agent_id?: string;
  /**
   * Never choose an action that a rule or correction stored in exactly this
   * scope forbids here; `rules_check` in the response says what it left out and
   * what it could not settle. Accounts on the older engine answer 422.
   */
  respect_rules_and_corrections?: boolean;
  [key: string]: any;
}

export interface EvidenceScope {
  policy_key: string;
  collection_id?: string;
  user_id?: string;
  /**
   * The agent whose decisions and outcomes these are, as a scope of its own:
   * with it only that agent's are read and learned from, without it only those
   * logged without one. Accounts on the older engine answer 422.
   */
  agent_id?: string;
}

/** The report that what works has changed for a policy (a migration, a new release). */
export interface EnvironmentChangeParams {
  /** What changed, for the record. */
  reason: string;
  /** Only decisions whose context has these values are about the change; omitted, all of them. */
  context?: Record<string, unknown>;
  idempotency_key?: string;
  collection_id?: string;
  user_id?: string;
  agent_id?: string;
}

export interface EnvironmentChangeListParams {
  collection_id?: string;
  user_id?: string;
  agent_id?: string;
  limit?: number;
}

/** A field of a policy's context schema. */
export type ContextField =
  | {
      type?: "category";
      values: (string | boolean | number)[];
      required?: boolean;
      /** The same values from least to most. */
      order?: (string | boolean | number)[];
      /** What the field means, in words. Accounts on the memory engine; 422 elsewhere. */
      description?: string;
    }
  | {
      type: "number";
      min?: number;
      max?: number;
      unit?: string;
      required?: boolean;
      /** What the field means, in words. Accounts on the memory engine; 422 elsewhere. */
      description?: string;
    }
  | {
      /**
       * Free text, such as a ticket: learned per kind of text. Accounts on the
       * memory engine; 422 elsewhere.
       */
      type: "text";
      required?: boolean;
      /** What the field means, in words. */
      description?: string;
      /**
       * The kinds of text you already know (2 to 12, names unique): each text is
       * read as the nearest one, and kinds of its own are added only beside them.
       */
      kinds?: DeclaredKind[];
    };

/** A kind of text named in advance: its name and, in words, what it covers. */
export interface DeclaredKind {
  name: string;
  description: string;
}

/** The scope a policy's decisions and outcomes are in. */
export interface PolicyScopeParams {
  collection_id?: string;
  user_id?: string;
  agent_id?: string;
}

/** A decision your own system made before the policy, and how it came out. */
export interface PastDecision {
  /** Your id of it: sending it twice then counts once. */
  id?: string;
  /** The action that was taken: one the policy has now. */
  action_key: string;
  /** When it was made, in ISO 8601; not in the future. */
  decided_at: string;
  /** The situation, under the policy's context schema. */
  context?: Record<string, unknown>;
  /** Whether it worked. */
  success?: boolean;
  /** Or the values of the policy's metrics, every required one. */
  metrics?: Record<string, number>;
  confidence?: number;
}

export interface VerifierRegistration extends EvidenceScope {
  api_key_id: string;
  source_system: string;
  metric_keys: string[];
}

export interface ExperienceAssessmentParams {
  collection_id?: string | null;
  user_id?: string | null;
  /** The agent whose decisions are the evidence. Accounts on the older engine answer 422. */
  agent_id?: string | null;
  context: Record<string, unknown>;
  candidate: {
    schema_version?: "experience-candidate-v1";
    policy_key: string;
    action_key: string;
    lesson: string;
    applicability: {
      schema_version?: "experience-applicability-v1";
      required: Record<string, string | number | boolean>;
    };
    sources: Array<{
      decision_id: string;
      evidence_revision: number;
      bundle_digest: string;
    }>;
  };
}

export interface ExperienceContextParams {
  memory_collection_id: string;
  evidence_collection_id?: string | null;
  user_id?: string | null;
  /** The agent whose memories are used. */
  agent_id?: string | null;
  /** The agent whose decisions are the evidence. Accounts on the older engine answer 422. */
  evidence_agent_id?: string | null;
  run_id?: string | null;
  policy_key: string;
  references: Array<{ memory_id: string; record_digest: string }>;
  context: Record<string, unknown>;
  max_context_bytes?: number;
}

export interface EpisodeCreateParams extends EvidenceScope {
  verifier_id: string;
  idempotency_key: string;
}

export interface ExecutionClaim {
  attempt_id: string;
  status: "started" | "completed" | "failed" | "interrupted" | "blocked";
  actual_action_key: string;
  arguments_digest: string;
  evidence_digest?: string;
  occurred_at?: string;
  /** A retry with the same key returns the execution the key first recorded; another execution with it is 409. */
  idempotency_key?: string;
  /**
   * The action that ran in place of the one the decision chose; the decision's
   * outcome is then credited to it. Accounts on the older engine answer 422.
   */
  executed_action_key?: string;
  /** Why another action ran. Needs `executed_action_key`. */
  override_reason?: string;
}

/** A claim that another action ran: `executed_action_key` names it, so `actual_action_key` may be left out. */
export interface OverriddenExecutionClaim extends Omit<ExecutionClaim, "actual_action_key"> {
  actual_action_key?: string;
  executed_action_key: string;
}

export interface VerifiedOutcomeDelivery {
  /** Optional source claims; their canonical digest must match evidence_digest. */
  evidence_document?: Record<string, unknown>;
  decision_id: string;
  source_event_id: string;
  evidence_digest: string;
  execution_digest: string;
  observations: Array<{
    metric_key: string;
    value: number;
    confidence?: number;
    is_final?: boolean;
    observed_at: string;
  }>;
}

export interface ReasoningSource {
  memory_id: string;
  content: string;
  score: number;
  low_confidence?: boolean;
  is_current?: boolean;
  revision_status?: RevisionStatus;
  superseded_by?: string | null;
  supersedes?: string[] | null;
  stated_at?: string | null;
  replaced_values?: string[] | null;
  currency_basis?: CurrencyBasis | null;
}

export interface ReasoningResponse {
  answer: string | null;
  sources: ReasoningSource[];
  metadata: Record<string, any>;
  no_match: boolean;
  abstain_recommended: boolean;
  /** What this response lets a caller do, in one value. */
  answer_status?: AnswerStatus;
  /** `final` only when the whole scope was indexed; act on `final` for
   * decisions that must cover the whole scope. */
  answer_finality?: AnswerFinality;
  /** True exactly when `answer` is null. */
  decision_abstained?: boolean;
  abstain_reason?: string | null;
  /** Context for a decision the engine could not verify; never an answer. */
  cited_context?: string | null;
  /** `partial` or `timed_out` when the latency budget cut the response short. */
  reasoning_status?: "completed" | "partial" | "timed_out";
  indexing?: ScopeIndexing | null;
  /** Where the response's time went, per stage. */
  timings?: Record<string, any> | null;
  query_confidence: number;
  grounding: GroundingReceipt;
  evidence_ids: string[];
  evidence_claims?: EvidenceClaim[];
  safety_contract_version: string;
  degraded?: boolean;
  sdk_safety_reason?: string;
  reasoning_context?: Record<string, any>;
}

export interface CreateCollectionParams {
  name: string;
  description?: string;
  metadata?: Record<string, any>;
}

export interface UpdateCollectionParams {
  name?: string;
  description?: string;
  metadata?: Record<string, any>;
}

export interface CreateMemoryParams {
  collection_id?: string;
  content?: string;
  messages?: Array<{ role: string; content: string }>;
  importance?: number;
  source_type?: string;
  source_reference?: string;
  metadata?: Record<string, any>;
  /**
   * `true` extracts facts with the server's language model; `false` stores the
   * content verbatim as one memory. The SDK sends `false` when omitted, unlike
   * `POST /v1/memories` over REST, where it defaults to `true`.
   */
  infer?: boolean;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  app_id?: string;
  namespace?: string;
  /** Return only once the memory is searchable (default `false`). */
  wait_for_index?: boolean;
  async_dispatch?: boolean;
  title?: string;
  tags?: string[];
  source?: string;
  /** Stable retry key sent as the Idempotency-Key transport header. */
  idempotency_key?: string;
  /** Optional caller cancellation signal; it is never serialized. */
  signal?: AbortSignal;
  /** Client-side readiness deadline used only when wait_for_index=true. */
  index_timeout_ms?: number;
  /** Poll interval for a durable pending receipt. */
  index_poll_interval_ms?: number;
}

export interface MemoryAddResult {
  id: string;
  memory_id?: string;
  event: "ADD" | "UPDATE" | "NOOP" | string;
  memory?: string;
  reason?: string;
  processing_status?: string;
}

export interface MemoryAddResponse {
  results: MemoryAddResult[];
  collection_id?: string;
  processing_status: string;
  searchable: boolean;
  outbox_event_id?: string;
  status_url?: string;
  idempotency_replay?: boolean;
  request_id?: string;
  retry_after?: string;
  job_id?: string;
  created_count: number;
  updated_count: number;
  skipped_count: number;
}

export interface BatchMemoryItemParams {
  content: string;
  collection_id?: string;
  importance?: number;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  tags?: string[];
  metadata?: Record<string, any>;
}

export interface BatchMemoryCreateParams {
  memories: BatchMemoryItemParams[];
  collection_id?: string;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  app_id?: string;
  namespace?: string;
  wait_for_index?: boolean;
  /** Stable retry key sent as the Idempotency-Key transport header. */
  idempotency_key?: string;
  /** Optional caller cancellation signal; it is never serialized. */
  signal?: AbortSignal;
  /** Client-side readiness deadline used only when wait_for_index=true. */
  index_timeout_ms?: number;
  /** Poll interval for a durable 202 receipt. */
  index_poll_interval_ms?: number;
}

export interface BatchMemoryResponse {
  created: number;
  failed: number;
  accepted: boolean;
  durable: boolean;
  memory_ids: string[];
  errors: string[];
  results: Array<{
    id: string;
    memory_id?: string;
    processing_status: string;
  }>;
  processing_status: string;
  searchable: boolean;
  outbox_event_id?: string;
  status_url?: string;
  idempotency_replay?: boolean;
  request_id?: string;
}

export interface UpdateMemoryParams {
  content?: string;
  importance?: number;
  metadata?: Record<string, any>;
  wait_for_index?: boolean;
}

export interface SearchParams {
  query: string;
  collection_id?: string;
  limit?: number;
  search_type?: "hybrid" | "vector" | "bm25" | "graph";
  filters?: Record<string, any>;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  fast?: boolean;
  threshold?: number;
  include_low_confidence?: boolean;
  group_by_source?: boolean;
  debug?: boolean;
  /**
   * Defaults to "compact": the top-level grounding/proof safety envelope is
   * preserved and ranking diagnostics are omitted unless `debug` is true.
   */
  view?: "full" | "compact";
  /** False explicitly omits the optional proof token; no later proof-bound decision can use it. */
  include_proof_context?: boolean;
  /** Rank rows that name the query's entities ahead of rows about other entities. */
  prefer_entity_match?: boolean;
  /** Also return the end user's standing profile facts in `profile`. */
  include_profile?: boolean;
  /** Also return superseded versions, flagged `low_confidence`, for an audit view. */
  include_superseded?: boolean;
  /**
   * Also return related passages of earlier conversations after the memories,
   * flagged `low_confidence`. Accounts on the older engine answer 422.
   */
  include_conversations?: boolean;
  /**
   * The memories you already hold, each with the ETag you hold (at most 500):
   * a `KnownMemories`, or `{ memory_id, etag }` entries. The page is decided as
   * without it; then rows you hold at the version shown move from `results` to
   * `known_unchanged` (your copy is the content), returned rows carry `etag`
   * and `known_status`, and held memories no longer current are listed in
   * `known_outdated`. Pass `[]` to receive each row's `etag`; omitted, the
   * request is unchanged.
   */
  known_memories?: readonly KnownMemory[] | { request(): KnownMemory[] };
}

export interface ReasonParams {
  query: string;
  collection_id?: string;
  provider?: "gemini" | "openai" | "anthropic";
  include_steps?: boolean;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  facets?: string[];
  /** `"compact"` (default) omits internal decision diagnostics; `"full"` keeps them. */
  view?: "compact" | "full";
  /** Return the full diagnostic response even when `view` is compact. */
  debug?: boolean;
  /** The response's latency budget, at most the server's; set the client timeout above it. */
  deadline_ms?: number;
}

export interface ListParams {
  cursor?: string;
  limit?: number;
  name?: string;
  name_prefix?: string;
}

export interface MemoryListParams {
  collection_id?: string;
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  scope?: "all";
  cursor?: string;
  limit?: number;
  include_superseded?: boolean;
}

export interface CursorPage<T> {
  items: T[];
  next_cursor?: string | null;
  has_more: boolean;
  total_count: number;
}

/**
 * Where a completed write's time went (server 1.4.62, memory engine accounts),
 * in milliseconds: queue wait, loading, reading the messages, waiting on
 * related writes, planning, checking, absorbing moves, questions and commit,
 * plus the total, attempts and re-plans. Absent when the write recorded none.
 */
export interface StageTimings {
  queue_ms?: number;
  load_ms?: number;
  read_ms?: number;
  wait_ms?: number;
  plan_ms?: number;
  check_ms?: number;
  absorb_move_ms?: number;
  questions_ms?: number;
  commit_ms?: number;
  total_ms?: number;
  attempts?: number;
  replans?: number;
  /** From the write's commit until its last memory was indexed (searchable by its questions). */
  index_ms?: number;
  /** From the job's creation until its last memory was indexed: what a caller waits for. */
  ready_ms?: number;
  [key: string]: number | undefined;
}

export interface MemoryJobReceipt {
  job_id?: string;
  status: string;
  /** On a completed write: the time each stage took (see `StageTimings`). */
  stage_timings?: StageTimings;
  [key: string]: any;
}

export interface CorrectionCreateParams {
  corrected_content: string;
  correction_type?: "preference" | "factual" | "procedural" | string;
  original_content?: string;
  context?: string;
  memory_id?: string;
  collection_id?: string;
  user_id?: string;
  agent_id?: string;
  confidence?: number;
  metadata?: Record<string, any>;
  idempotency_key?: string;
}

export interface CorrectionSearchParams {
  query: string;
  correction_type?: string;
  collection_id?: string;
  user_id?: string;
  agent_id?: string;
  include_global?: boolean;
  limit?: number;
}

export interface ProofLoopMetricParams {
  policy_key: string;
  metric_key: string;
  name: string;
  min_value: number;
  max_value: number;
  collection_id?: string;
  user_id?: string;
  /** See `EvidenceScope`. */
  agent_id?: string;
  [key: string]: any;
}

export interface APIKeyResponse {
  id: string;
  name: string;
  key: string;
  prefix: string;
  created_at: string;
}
/** An earlier target/description of an action whose outcomes still count as its evidence. */
export interface OutcomeKeptDefinition {
  target: string;
  description: string;
  /** The configuration revision whose update kept it (keep_evidence). */
  kept_at_revision: number;
}

/** Explicit owner assumptions; never verified history or execution permission. */
export interface OutcomeActionPolicy {
  target: string;
  description: string;
  risk_tier?: "low" | "medium" | "high";
  exploration_allowed?: boolean;
  autonomy_allowed?: boolean;
  minimum_evaluated?: number;
  minimum_success_lower_bound?: number;
  prior_mean?: number;
  prior_strength?: number;
  prior_source?: string;
  /**
   * Request only (configurePolicy of an existing policy): keep the outcomes
   * recorded under this action's earlier target/description after a
   * deliberate non-semantic edit. Never stored or returned. Needs API 1.4.25.
   */
  keep_evidence?: boolean;
  /** Read-only, maintained by the server (sent values are ignored): earlier definitions kept with keep_evidence. */
  readonly evidence_from?: ReadonlyArray<OutcomeKeptDefinition>;
}

/** How a v3 policy learns. Settings not named here are sent as given. */
export interface OutcomeLearnerSettings {
  /** "auto" lets Hebbrix choose and combine the learning methods. */
  mode?: "components" | "auto";
  /**
   * Auto mode, accounts on the memory engine (422 elsewhere): start from what
   * the names, descriptions and this scope's memories say (omitted: true).
   */
  starting_knowledge?: boolean;
  /**
   * Auto mode, accounts on the memory engine (422 elsewhere): also keep what
   * was learned as memories (omitted: false).
   */
  save_lessons?: boolean;
  /**
   * Accounts on the memory engine (422 elsewhere): read the user's replies
   * saved with `memories.process` as outcomes of their open decisions
   * (omitted: false).
   */
  read_replies?: boolean;
  [setting: string]: unknown;
}

export interface OutcomePolicyConfiguration {
  schema_version?: "outcome-policy-v1" | "outcome-policy-v2" | "outcome-policy-v3";
  strategy?: "conservative" | "posterior_sampling";
  half_life_days?: number;
  window_decisions?: number;
  partial_pool_strength?: number;
  pooling_mode?: "fixed" | "adaptive";
  minimum_exploration?: number;
  selection_half_life_decisions?: number | null;
  change_response?: boolean;
  contextual_model?: "exact" | "linear_optional" | "adaptive_optional";
  proposal_mode?: "legacy_prior" | "policy_mixture";
  /** Explicit v3-only selection controls. Approximate dominance is not execution safety. */
  selection_controls?: {
    schema_version?: "selection-controls-v1";
    exclude_dominated_actions?: boolean;
    minimum_completed_decisions?: number;
    maximum_proposal_weight?: number;
    reserved_trials_per_action?: number;
    reservation_budget_key?: string;
  };
  learner?: OutcomeLearnerSettings;
  actions: Record<string, OutcomeActionPolicy>;
}
