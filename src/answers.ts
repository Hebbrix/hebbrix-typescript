/**
 * Decide in code what a search or Reason response lets you do.
 *
 * A model that is told "abstain_recommended: true" can still answer. Call
 * `shouldAnswer` before invoking the model and give it only `decision.memories`:
 * when the decision is not to answer, the model is never called, so it cannot
 * ignore the flag.
 *
 * ```typescript
 * const response = await client.searchWithProof({ query, user_id });
 * const decision = shouldAnswer(response);
 * if (!decision.answer) return replyFor(decision.action); // your own fixed reply
 * return myLlm(query, decision.memories);
 * ```
 *
 * `search()` returns only the rows, without the fields this needs; use
 * `searchWithProof()` or `reason()`. The decision is derived from the response
 * alone: nothing here calls the API, and it fails closed on a response it does
 * not understand.
 *
 * A search that sent `known_memories` returns the rows you already hold in
 * `known_unchanged`, by id. They are evidence as they would be in `results`:
 * `decision.held_memories` lists the ones to answer from (your copies are their
 * content), and `answerContext(response, decision, { known: held })` renders
 * them from your copies.
 *
 * A question that asks for several things ("Rowan's, Rowen's and Rowland's
 * aliases") can be answered in part. `decision.complete` says whether the page
 * supports every part (null when the server did not measure it), and
 * `decision.missing_parts` lists the others; `answerContext` tells your model
 * which parts to say it does not know. `shouldAnswer(response,
 * { requireComplete: true })` declines a partial page instead.
 */

import type { AnswerStatus, KnownUnchanged, RevisionStatus } from "./types";

export const ANSWER_STATUSES: readonly AnswerStatus[] = [
  "answerable",
  "conflicting",
  "superseded",
  "unverified",
  "indexing",
  "no_relevant_memory",
  "unavailable",
];

export const REVISION_STATUSES: readonly RevisionStatus[] = [
  "current",
  "superseded",
  "conflicting",
  "historical",
];

export type AnswerAction =
  | "answer"
  | "ask_user"
  | "say_no_longer_current"
  | "abstain"
  | "retry"
  | "say_unknown"
  | "verify_authorization"
  | "use_as_context"
  | "raise_limit";

/**
 * A permission question answered by a rule that restricts the act to a group no
 * memory ties the asker to (`confidence_reason` "authorization_not_verifiable"): the
 * rule is in `context`; check the asker's role in your own system.
 */
export const AUTHORIZATION_NOT_VERIFIABLE = "authorization_not_verifiable";

/**
 * A Reason request for a suggestion or plan has no stored answer: its sources
 * are the memories that should shape what your model composes
 * (`grounding.answerability` "context_only"). Context, never a verified fact or
 * a permission.
 */
export const CONTEXT_ONLY = "context_only";

/**
 * `requireReady`: the scope's index is not complete, or the server says the
 * answer may still change (`indexing.answer_risk`).
 */
export const INDEX_NOT_READY = "index_not_ready";

/** `requireComplete`: the page supports only some parts of the question. */
export const PARTIAL_ANSWER = "partial_answer";

/**
 * `requireComplete`: a missing part's support was found but the search's
 * `limit` cut it from the page; search again with a `limit` of at least the
 * number of parts.
 */
export const RAISE_LIMIT = "raise_limit";

/** A part of the question the page does not support. */
export interface MissingPart {
  /** What the part asks, as the server read it. */
  asks: string;
  /**
   * `missing`: no memory on the page gives it; `not_set`: the memories say it
   * was never set.
   */
  status: "missing" | "not_set";
  /** Its support was found, but the search's `limit` cut it from the page. */
  beyond_limit: boolean;
}

/** What to do instead of answering, for each `answer_status`. */
export const ANSWER_ACTIONS: Readonly<Record<AnswerStatus, AnswerAction>> = {
  answerable: "answer",
  conflicting: "ask_user",
  superseded: "say_no_longer_current",
  unverified: "abstain",
  indexing: "retry",
  no_relevant_memory: "say_unknown",
  // A service the evidence depends on failed for this request: retry, and
  // never tell the user the fact is absent.
  unavailable: "retry",
};

export interface AnswerDecision<Row = Record<string, any>> {
  /** True only when you may answer from `memories`. */
  answer: boolean;
  /** The `answer_status`, or why an `answerable` response still may not be used. */
  reason: string;
  action: AnswerAction;
  /** Safe to pass to a model as evidence; empty unless `answer` is true. */
  memories: Row[];
  /**
   * The other rows returned, each with its `revision_status` and
   * `low_confidence`: to show or to ask about, never to answer from.
   */
  context: Row[];
  /** Reason only: context for a decision it could not verify, with citations. */
  cited_context: string | null;
  /**
   * Searches that sent `known_memories`: the rows of `known_unchanged` safe to
   * answer from, in page order (id, rank, score, evidence_role): your copy of
   * each is its content. Empty unless `answer` is true. Always set by
   * `shouldAnswer`.
   */
  held_memories?: KnownUnchanged[];
  /** The other rows of `known_unchanged`: context, never to answer from. */
  held_context?: KnownUnchanged[];
  /**
   * Whether the page supports every part of the question: true, false (a
   * partial answer: `missing_parts` says which), or null when the response does
   * not measure it (a fast search, a one-part question, an older server).
   * Always set by `shouldAnswer`.
   */
  complete?: boolean | null;
  /** The parts the page does not support, in the question's order. */
  missing_parts?: MissingPart[];
}

export interface AnswerOptions {
  /**
   * For a question about the past that your application recognises. It
   * overrides one thing: a superseded or historical row then counts as
   * evidence, so a response the server answered or marked `superseded` can be
   * answered from its earlier versions. It never overrides `unverified`,
   * `no_relevant_memory`, `indexing`, `conflicting` or
   * `authorization_not_verifiable`. Keep each row's `revision_status` and
   * `stated_at` in what you pass to the model, so it can tell the versions apart.
   */
  history?: boolean;
  /**
   * For high-stakes flows (money, health, actions): hold the answer, with
   * action `retry`, until `indexing.status` is `ready` and
   * `indexing.answer_risk` is `none`. A response that does not say is not ready.
   */
  requireReady?: boolean;
  /**
   * For a caller that needs every part of a question answered: decline a
   * partial page (`complete` false) with reason `partial_answer` and action
   * `raise_limit` (a missing part's support was cut by `limit`: search again
   * with a `limit` of at least the number of parts) or `say_unknown`; the
   * supported rows are then in `context`. Off by default: a partial page is
   * answered from the parts it supports, and `answerContext` names the parts
   * the model must say it does not know. A response that does not measure its
   * parts (`complete` null) is not declined for it.
   */
  requireComplete?: boolean;
}

export interface AnswerContextOptions extends AnswerOptions {
  /**
   * Your copies of the memories you hold (a `KnownMemories`, or a `Map` of
   * memory id to row): `answerContext` renders the held rows it answers from
   * with their text. Without it they are listed by id.
   */
  known?: { get(memoryId: string): object | null | undefined };
}

function isReady(data: Record<string, any>): boolean {
  const indexing = data.indexing;
  if (typeof indexing !== "object" || indexing === null) return false;
  return (
    indexing.status === "ready" &&
    (indexing.answer_risk === undefined ||
      indexing.answer_risk === null ||
      indexing.answer_risk === "none")
  );
}

// Set by the SDK on a response whose rows it kept although it is degraded: not
// a malformed envelope, so it is not a reason to fail closed on its own.
const PRESERVED = "degraded_evidence_preserved";

type Row = Record<string, any>;

function isEvidence(row: Row, searchRow: boolean): boolean {
  if (row.revision_status !== "current" || row.is_current === false) return false;
  // `same` is a history row the caller holds, never current evidence.
  if (
    row.known_status !== undefined &&
    row.known_status !== null &&
    row.known_status !== "new" &&
    row.known_status !== "changed"
  ) {
    return false;
  }
  // A row that does not say it is established is not.
  return searchRow ? row.low_confidence === false : row.low_confidence !== true;
}

/**
 * A held row established as evidence. The server takes a row off the page only
 * when it is current, so an entry need not say so, but one that says
 * otherwise, or does not say `low_confidence: false`, is not evidence.
 */
function isHeldEvidence(entry: Row): boolean {
  if (entry.revision_status !== undefined && entry.revision_status !== "current") {
    return false;
  }
  return entry.is_current !== false && entry.low_confidence === false;
}

/**
 * Whether the page supports every part of the question, and the parts it does
 * not. Read from `answer_coverage` (the server's reading of the question's
 * parts) when it was checked, else from `coverage_status` and
 * `facet_evidence`; [null, []] when the response measures neither.
 */
function coverage(data: Row): [boolean | null, MissingPart[]] {
  const reading = asRecord(data.answer_coverage);
  if (reading && reading.checked === true) {
    const parts = (Array.isArray(reading.parts) ? reading.parts : []).filter(
      (part: unknown) => asRecord(part) !== null,
    ) as Row[];
    const missing: MissingPart[] = parts
      .filter((part) => part.status !== "supported")
      .map((part) => ({
        asks: typeof part.asks === "string" ? part.asks : "",
        status: part.status === "not_set" ? "not_set" : "missing",
        beyond_limit: part.beyond_limit === true,
      }));
    if (missing.length > 0) return [false, missing];
    if (parts.length > 0) return [reading.complete !== false, []];
    return [typeof reading.complete === "boolean" ? reading.complete : null, []];
  }
  const status = data.coverage_status;
  if (status !== "complete" && status !== "incomplete") return [null, []];
  const facets = (Array.isArray(data.facet_evidence) ? data.facet_evidence : []).filter(
    (facet: unknown) => asRecord(facet) !== null,
  ) as Row[];
  const missing: MissingPart[] = facets
    .filter(
      (facet) =>
        facet.required !== false && facet.required !== 0 && facet.satisfied !== true,
    )
    .map((facet) => ({
      asks: typeof facet.query === "string" ? facet.query : "",
      status: "missing",
      beyond_limit: facet.candidate_satisfied === true,
    }));
  return [status === "complete" && missing.length === 0, missing];
}

function isHistory(row: Row, searchRow: boolean): boolean {
  return (
    row.revision_status === "superseded" ||
    row.revision_status === "historical" ||
    isEvidence(row, searchRow)
  );
}

/**
 * Whether you may answer from `response` (a `searchWithProof` or `reason`
 * result), the rows to answer from, and what to do when you may not.
 *
 * Every server signal is enforced: `answer_status`, `no_match`,
 * `abstain_recommended`, `decision_abstained`, `confidence_reason` and each
 * row's `low_confidence` and `revision_status`. A response marked
 * `answerable` that also sets `no_match`, `abstain_recommended` or
 * `decision_abstained` contradicts itself (the server never sends one) and is
 * declined, with that flag as the reason, in every mode. With
 * `history: true`, a `superseded` response may be answered from its earlier
 * versions: its abstention flags concern the present. An `unverified` search
 * response whose rows include an `evidence_role: "applicable_rule"` row returns
 * reason `applicable_rule` and action `use_as_context`, those rules first in
 * `decision.context`: policy that speaks to the asked case but that the API
 * has not verified decides it; let your model apply it, or call `reason`.
 * A Reason result for a
 * suggestion or plan (`context_only`) returns action `use_as_context`: give
 * `decision.context` to your model to shape what it suggests, never as an
 * established fact or a permission to act. A response that matched nothing
 * (`no_match`) may carry the closest memories about the same subject, each
 * `low_confidence: true` (`confidence_reason` `closest_match_not_an_answer`):
 * it returns reason `no_relevant_memory` and action `say_unknown`, those rows
 * in `decision.context`, never in `memories`. A question that asks for several
 * things may be answered in part: `complete` is false and `missing_parts`
 * names the parts the page does not support (see `requireComplete`).
 */
const ABSTENTION_FLAGS = ["no_match", "abstain_recommended", "decision_abstained"];
/**
 * A row's `evidence_role` for a current rule that speaks to the asked case but
 * is not verified to decide it (see `shouldAnswer`).
 */
export const APPLICABLE_RULE = "applicable_rule";

export function shouldAnswer<R extends object = Row>(
  response: object | null | undefined,
  options: AnswerOptions = {},
): AnswerDecision<R> {
  let complete: boolean | null = null;
  let missing: MissingPart[] = [];
  const declined = (
    reason: string,
    action: AnswerAction,
    context: Row[] = [],
    cited: string | null = null,
    heldContext: Row[] = [],
  ): AnswerDecision<R> => ({
    answer: false,
    reason,
    action,
    memories: [],
    context: context as R[],
    cited_context: cited,
    held_memories: [],
    held_context: heldContext as KnownUnchanged[],
    complete,
    missing_parts: missing,
  });

  if (
    typeof response !== "object" ||
    response === null ||
    !("answer_status" in response)
  ) {
    return declined("unsupported_response", "abstain");
  }
  const data = response as Record<string, any>;
  [complete, missing] = coverage(data);
  const status = data.answer_status as AnswerStatus;
  const safety = data.sdk_safety_reason;
  if (!ANSWER_STATUSES.includes(status) || (safety && safety !== PRESERVED)) {
    return declined("malformed_response", "abstain");
  }
  const searchRows = Array.isArray(data.results);
  const raw = searchRows ? data.results : data.sources;
  const rows: Row[] = (Array.isArray(raw) ? raw : []).filter(
    (row: unknown) => typeof row === "object" && row !== null,
  );
  // The rows of a search page the caller holds (`known_unchanged`).
  const held: Row[] =
    searchRows && Array.isArray(data.known_unchanged)
      ? data.known_unchanged.filter(
          (entry: unknown) =>
            typeof entry === "object" && entry !== null && !Array.isArray(entry),
        )
      : [];
  const heldUsable = held.filter(isHeldEvidence);
  const heldOthers = held.filter((entry) => !heldUsable.includes(entry));
  const cited =
    typeof data.cited_context === "string" && data.cited_context
      ? data.cited_context
      : null;
  const allowed = (reason: string, usable: Row[]): AnswerDecision<R> => {
    if (options.requireComplete && complete === false) {
      const cut = missing.some((part) => part.beyond_limit);
      return declined(PARTIAL_ANSWER, cut ? RAISE_LIMIT : "say_unknown", rows, cited, held);
    }
    return {
      answer: true,
      reason,
      action: "answer",
      memories: usable as R[],
      context: rows.filter((row) => !usable.includes(row)) as R[],
      cited_context: cited,
      held_memories: heldUsable as KnownUnchanged[],
      held_context: heldOthers as KnownUnchanged[],
      complete,
      missing_parts: missing,
    };
  };

  if (status === "conflicting") {
    return declined(status, ANSWER_ACTIONS[status], rows, cited, held);
  }
  if (data.confidence_reason === AUTHORIZATION_NOT_VERIFIABLE) {
    return declined(AUTHORIZATION_NOT_VERIFIABLE, "verify_authorization", rows, cited, held);
  }
  if (data.grounding?.answerability === CONTEXT_ONLY) {
    return declined(CONTEXT_ONLY, "use_as_context", rows, cited, held);
  }
  if (options.requireReady && !isReady(data)) {
    return declined(INDEX_NOT_READY, "retry", rows, cited, held);
  }
  const flags = ABSTENTION_FLAGS.filter((flag) => data[flag] === true);
  if (status === "answerable" && flags.length > 0) {
    // The server never marks a response answerable while it recommends
    // abstaining. An envelope that does contradicts itself, and a
    // contradiction is not an answer, in history mode or not.
    return declined(flags[0], "abstain", rows, cited, held);
  }
  if (
    options.history &&
    (status === "answerable" || status === "superseded") &&
    !flags.includes("no_match")
  ) {
    // A superseded response recommends abstaining for the present: every
    // relevant record states a value that no longer holds. That is what a
    // question about the past reads, so those flags do not bar it here.
    const usable = rows.filter((row) => isHistory(row, searchRows));
    if (usable.length > 0 || heldUsable.length > 0) return allowed("history", usable);
  }
  if (status === "unverified") {
    const rules = rows.filter((row) => row.evidence_role === APPLICABLE_RULE);
    const heldRules = held.filter((entry) => entry.evidence_role === APPLICABLE_RULE);
    if (rules.length > 0 || heldRules.length > 0) {
      // A rule that speaks to the asked case, not verified to decide it:
      // policy for your model to apply, never an established answer or a
      // permission (authorization questions were declined above).
      const others = rows.filter((row) => !rules.includes(row));
      const heldRest = held.filter((entry) => !heldRules.includes(entry));
      return declined(
        APPLICABLE_RULE,
        "use_as_context",
        [...rules, ...others],
        cited,
        [...heldRules, ...heldRest],
      );
    }
  }
  if (status !== "answerable") {
    return declined(status, ANSWER_ACTIONS[status], rows, cited, held);
  }
  const usable = rows.filter((row) => isEvidence(row, searchRows));
  if (usable.length === 0 && heldUsable.length === 0) {
    return declined("no_usable_memories", "abstain", rows, cited, held);
  }
  return allowed(status, usable);
}

/**
 * The rows of `response` safe to pass to a model as evidence; empty when
 * `shouldAnswer` says not to answer.
 */
export function usableMemories<R extends object = Row>(
  response: object | null | undefined,
  options: AnswerOptions = {},
): R[] {
  return shouldAnswer<R>(response, options).memories;
}

/** The calendar date of an ISO timestamp (the API's dates are ISO 8601). */
function day(value: unknown): string | null {
  return typeof value === "string" && value ? value.slice(0, 10) : null;
}

const asRecord = (value: unknown): Row | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Row)
    : null;

function formatConfidence(value: number): string {
  return value.toFixed(2);
}

function profileLines(profile: unknown): string[] {
  const data = asRecord(profile);
  if (!data) return [];
  if (data.status !== "ok") {
    // Unreadable is not empty: a preference may exist that was not returned.
    return ["Standing profile of this user: unavailable for this request."];
  }
  const facts = (Array.isArray(data.facts) ? data.facts : []).filter(
    (fact: unknown) => {
      const record = asRecord(fact);
      return record !== null && record.value != null && record.value !== "";
    },
  ) as Row[];
  const avoid = (
    Array.isArray(data.avoid_topics) ? data.avoid_topics : []
  ).filter((topic: unknown) => typeof topic === "string" && topic) as string[];
  const projection = asRecord(data.projection) ?? {};
  const pending = projection.status === "pending";
  const failed = projection.status === "failed";
  if (facts.length === 0 && avoid.length === 0 && !pending && !failed) return [];
  const scope = asRecord(data.scope) ?? { end_user_id: data.end_user_id };
  const details = Object.entries(scope)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key} ${value}`);
  if (day(data.as_of)) details.push(`as of ${day(data.as_of)}`);
  if (projection.status) details.push(`projection ${projection.status}`);
  const lines = [
    "Standing profile of this user (applies to every reply" +
      (details.length ? `; ${details.join("; ")}` : "") +
      "):",
  ];
  for (const fact of facts) {
    const name = ["category", "key"]
      .filter((key) => fact[key])
      .map((key) => String(fact[key]))
      .join(" / ");
    const meta: string[] = [];
    if (typeof fact.confidence === "number") {
      meta.push(`confidence ${formatConfidence(fact.confidence)}`);
    }
    if (day(fact.updated_at)) meta.push(`updated ${day(fact.updated_at)}`);
    const text = name ? `${name}: ${fact.value}` : String(fact.value);
    lines.push(`- ${text}` + (meta.length ? ` (${meta.join(", ")})` : ""));
  }
  if (avoid.length) lines.push(`- avoid topics: ${avoid.join(", ")}`);
  if (pending) {
    const count = projection.pending_writes;
    const writes =
      Number.isInteger(count) && count > 0
        ? `${projection.capped ? "at least " : ""}${count} recent writes`
        : "recent writes";
    lines.push(
      `- still being updated: ${writes} not yet reflected; a fact here may be ` +
        "missing or about to change.",
    );
  } else if (failed) {
    const count = projection.failed_writes;
    const writes =
      Number.isInteger(count) && count > 0 ? `${count} recent writes` : "recent writes";
    lines.push(
      `- incomplete: ${writes} could not be reflected; a fact from them may be ` +
        "missing.",
    );
  }
  return lines;
}

function memoryDetails(row: Row): string[] {
  const metadata = asRecord(row.metadata) ?? {};
  const details: string[] = [];
  const memoryType = metadata.memory_type || row.memory_type;
  if (memoryType) details.push(String(memoryType));
  if (day(row.stated_at)) details.push(`stated ${day(row.stated_at)}`);
  else if (day(row.created_at)) details.push(`saved ${day(row.created_at)}`);
  if (day(row.valid_until)) details.push(`valid until ${day(row.valid_until)}`);
  if (row.subject) details.push(`about ${row.subject}`);
  const names = (Array.isArray(row.applies_to) ? row.applies_to : []).filter(
    (name: unknown) => typeof name === "string" && name,
  );
  if (names.length) details.push(`names ${names.join(", ")}`);
  if (row.revision_status) details.push(String(row.revision_status));
  const grounding = asRecord(row.grounding) ?? asRecord(metadata.grounding);
  const support = grounding?.support_basis || grounding?.status;
  if (support) details.push(`support ${support}`);
  const outcomes = asRecord(metadata.outcome_evidence);
  if (outcomes && (outcomes.successes || outcomes.failures)) {
    details.push(
      `outcomes ${Math.trunc(Number(outcomes.successes) || 0)} worked, ` +
        `${Math.trunc(Number(outcomes.failures) || 0)} failed`,
    );
  }
  return details;
}

/**
 * The text to give your own model with the user's message: the end user's
 * standing profile and the memories `shouldAnswer` lets you answer from.
 *
 * Pass a `searchWithProof({ ..., include_profile: true })` or `reason()`
 * response, and the decision you already made on it (computed here when
 * omitted). The profile section lists each standing fact with its category,
 * confidence and date, the topics to avoid, the profile's scope, and whether it
 * is still being projected from recent writes; an unavailable profile is said
 * to be unavailable, never left out as if empty. The memories section lists
 * only `decision.memories`, numbered for citation, each with its memory type,
 * date, whom it is about, the names it states, its revision status and its
 * support. When the decision is not to answer, only the profile is returned:
 * standing preferences still shape a reply such as "I don't know that yet".
 * Returns "" when there is nothing to add.
 *
 * For a search that sent `known_memories`, the rows you hold that the decision
 * answers from (`decision.held_memories`) are listed in page order with the
 * others: rendered from your copies when `options.known` is given (a
 * `KnownMemories`, or a `Map` of memory id to row), otherwise by id as a memory
 * you already hold, without its text. A held row's support is not shown: the
 * page does not send it, and your copy's is from the search that returned it.
 *
 * A partial answer (`decision.complete` false) ends the memories section with
 * the parts of the question they do not answer, for your model to say it does
 * not know (or that the memories say it was never set) rather than fill in
 * from what is listed.
 *
 * ```typescript
 * const response = await client.searchWithProof({ query, user_id, include_profile: true });
 * const decision = shouldAnswer(response);
 * if (!decision.answer) return replyFor(decision.action);
 * return myLlm(query, answerContext(response, decision));
 * ```
 */
// Row fields that describe how one search judged a row, not the memory: never
// carried from a copy kept from another search.
const PAGE_FIELDS = ["grounding", "low_confidence", "low_confidence_reason", "evidence_role"];

/**
 * Your copy of a held row, with this page's judgement of it (rank, score,
 * evidence role) instead of the one it was returned with.
 */
function heldCopy(entry: Row, known: AnswerContextOptions["known"]): Row | null {
  const copy = asRecord(typeof known?.get === "function" ? known.get(entry.memory_id) : null);
  if (!copy) return null;
  const row: Row = {};
  for (const [key, value] of Object.entries(copy)) {
    if (!PAGE_FIELDS.includes(key)) row[key] = value;
  }
  const metadata = asRecord(row.metadata);
  if (metadata) {
    const { grounding: _grounding, ...rest } = metadata;
    row.metadata = rest;
  }
  return { ...row, ...entry };
}

/**
 * Returned and held rows in page order (by `rank` when every row has one;
 * returned rows first otherwise). Without held rows, the returned rows in the
 * order returned.
 */
function pageOrder(memories: Row[], held: Row[]): Array<[Row, boolean]> {
  const items: Array<[Row, boolean]> = [
    ...memories.map((row): [Row, boolean] => [row, false]),
    ...held.map((row): [Row, boolean] => [row, true]),
  ];
  if (held.length > 0 && items.every(([row]) => Number.isInteger(row.rank))) {
    // Array.prototype.sort is stable.
    return [...items].sort(([a], [b]) => a.rank - b.rank);
  }
  return items;
}

/**
 * The parts of the question the memories do not answer, for the model to say
 * it does not know rather than answer from a memory about something else.
 */
function missingLines(parts: MissingPart[]): string[] {
  if (parts.length === 0) return [];
  return [
    "Parts of the question these memories do not answer (say you do not know them; do not fill them in from the memories above):",
    ...parts.map((part) => {
      const asks = part.asks || "(a part of the question)";
      return part.status === "not_set"
        ? `- ${asks}: the memories say it was never set`
        : `- ${asks}`;
    }),
  ];
}

export function answerContext(
  response: object | null | undefined,
  decision?: AnswerDecision<object>,
  options: AnswerContextOptions = {},
): string {
  const resolved = decision ?? shouldAnswer(response, options);
  const sections: string[] = [];
  const data = asRecord(response);
  const profile = profileLines(data?.profile);
  if (profile.length) sections.push(profile.join("\n"));
  const heldMemories = (resolved.held_memories ?? []) as Row[];
  if (resolved.answer && (resolved.memories.length || heldMemories.length)) {
    const lines = [
      resolved.reason === "history"
        ? "Memories to answer from (earlier versions are labelled):"
        : "Memories to answer from (current, supported for this message):",
    ];
    pageOrder(resolved.memories as Row[], heldMemories).forEach(([memory, isHeld], index) => {
      const row = isHeld ? heldCopy(memory, options.known) : memory;
      if (row === null) {
        lines.push(
          `[${index + 1}] (memory ${memory.memory_id}: you already hold it; its text is in your copy)`,
        );
        return;
      }
      const details = memoryDetails(row);
      lines.push(
        `[${index + 1}]` + (details.length ? ` (${details.join("; ")})` : ""),
      );
      lines.push(String(row.content ?? ""));
    });
    lines.push(...missingLines(resolved.missing_parts ?? []));
    sections.push(lines.join("\n"));
  } else if (resolved.reason === CONTEXT_ONLY && resolved.context.length) {
    const lines = [
      "Memories that should shape the suggestion (context: not established facts, and never permission to act):",
    ];
    resolved.context.forEach((memory, index) => {
      const row = memory as Row;
      const details = memoryDetails(row);
      lines.push(
        `[${index + 1}]` + (details.length ? ` (${details.join("; ")})` : ""),
      );
      lines.push(String(row.content ?? ""));
    });
    sections.push(lines.join("\n"));
  }
  return sections.join("\n\n");
}
