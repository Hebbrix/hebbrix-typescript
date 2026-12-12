# Changelog

## 2.10.7 — 2026-12-12 (say why it worked, read replies as outcomes)

For accounts on the memory engine (server 1.4.69); other accounts answer 422 to `note`, 404 to `readReply`. Nothing that existed changes.

- `recordOutcome(decisionId, { ..., note })`: why it worked or did not, in words ("the cache was stale; clearing it fixed it"). A policy with a `{ type: "text" }` context field reads these notes when it sorts that field's texts into kinds.
- `proofloop.readReply(decisionId, text)`: what the person the decision acted for wrote back, read as the decision's outcome. Worked or failed when the reply says so plainly enough; counted at its confidence, at most 0.9 of a reported outcome; never over an outcome you reported. A reply that says neither records nothing. `reply_reading` in the response says what it was read as, how sure, the words it rests on and whether it counted. The same text (or `idempotency_key`) again is read once.
- Types: `OutcomeLearnerSettings.read_replies` (read the user's messages saved with `memories.process` as replies to their open decisions); `ContextField` takes `description` on every type and `kinds` (`DeclaredKind[]`, 2 to 12) on a text field, naming the kinds of text you already know.

## 2.10.6 — 2026-12-11 (teach a policy your past decisions, read what it learned)

For accounts on the memory engine (server 1.4.67); others answer 404. Nothing that existed changes.

- `proofloop.addPastDecisions(policyKey, decisions)`: decisions your own system made, with how they came out, so that a policy starts from your history. Up to 1000 a call; `pastDecisions(policyKey)` counts them and `deletePastDecisions(policyKey)` takes them out again.
- `proofloop.policyLessons(policyKey)`: what a policy learned, in sentences. `learner: { mode: "auto", save_lessons: true }` in its configuration also keeps them as memories that search finds.
- `proofloop.policyTextKinds(policyKey)`: what a `{ type: "text" }` context field (a ticket's text, say) is read as.
- `OutcomePolicyConfiguration` types `learner` (`OutcomeLearnerSettings`), which the API always took, and a context field can be typed `number` or `text` (`ContextField`).

## 2.10.5 — 2026-12-09 (one agent's outcomes, rules a decision must respect, what really ran)

For accounts on the memory engine (server 1.4.64); other accounts answer 422 to these fields, 404 to the environment-change calls. Each is optional and sent only when given; without them requests are unchanged.

- `agent_id` on every Outcome Memory method that takes `user_id` (`decide`, `decideWithAdvice`, `setupPolicy`, `configurePolicy`, `registerContextSchema`, `defineMetric`, `evaluatePolicy`, `confirmCapture`, `registerVerifier`, `createEpisode`, `assessExperience`, and the reads `policyAdvice`, `policyInsights`, `learningReport`, `policyConfiguration`, `contextSchema`, `listMetrics`): the agent whose decisions and outcomes these are, as a scope of its own. With it only that agent's are read and learned from; without it only those logged without one. `decideBatch` items take it too. `actionAdvice` does not: it weighs memories.
- `evidence_agent_id` on `experienceContext` and `experiences.register`: the agent whose decisions are the evidence; `agent_id` there stays the agent whose memories are used.
- `respect_rules_and_corrections: true` on `decide`: an action that a rule or correction stored in exactly that scope forbids here is never chosen; `rules_check` in the response names what was left out and what could not be settled, and `chosen_action_key` is null when nothing is left or the check could not run.
- `executed_action_key` and `override_reason` on `recordOutcome` and `recordExecution`: the action that ran in place of the one the decision chose, to which the outcome is credited. An execution that names it no longer needs `actual_action_key` (`OverriddenExecutionClaim`).
- `reportEnvironmentChange(policyKey, { reason })` and `environmentChanges(policyKey)`: say that what works has changed (a migration, a new release), so decisions explore again at once, and list those reports with whether outcomes since bear them out.
- `include_conversations: true` on `search()` and `searchWithProof()`: also return related passages of earlier conversations, after the memories and flagged `low_confidence`.

## 2.10.4 — 2026-12-05 (partial answers, targeted known_memories)

- `shouldAnswer`: a page that supports only some parts of a question ("Rowan's, Rowen's and Rowland's aliases" with `limit: 1`; a cap and a quote with the quote missing) is now told apart from a complete one. `AnswerDecision` gains `complete` (true, false, or null when the response does not measure its parts: a fast search, a one-part question, an older server) and `missing_parts` (`MissingPart`: `asks`, `status` `missing` or `not_set`, `beyond_limit` when the server found the part's support but `limit` cut it). Read from `answer_coverage` (server 1.4.61 sent it beside `coverage_status: "not_applicable"`), else from `coverage_status` / `facet_evidence`. 2.10.3 answered such a page with nothing saying it was partial.
- `{ requireComplete: true }` (on `shouldAnswer`, `usableMemories` and `answerContext`): declines a partial page with reason `partial_answer` (`PARTIAL_ANSWER`) and action `raise_limit` (`RAISE_LIMIT`, new in `AnswerAction`: search again with a `limit` of at least the number of parts) or `say_unknown`; the supported rows are in `decision.context`. Off by default: a partial page is answered from the parts it supports, as before, and `answerContext` now ends the memories section with the parts the model must say it does not know (or that the memories say were never set). `answer_status` keeps its seven values.
- `KnownMemories.request(memoryIds)`: names only the held memories you pass (typically those whose text your model already has), so the search returns every other row in full. A held row your model never read that comes back as evidence in `known_unchanged` is rendered from your copy by `answerContext(..., { known: held })`.
- Types: `MemoryJobReceipt.stage_timings` (`StageTimings`): where a completed write's time went, in milliseconds (queue, load, read, wait, plan, check, absorb_move, questions, commit, total), with attempts and re-plans; sent by servers that record them.
- `MemoryRow.flag_reason` (server 1.4.62): why a returned row is flagged, in one stable word to branch on (`unverified`, `related`, `other_entity`, `not_current`, `other_occasion`, `hypothetical`, `ruled_out`, `conflicting`, `pending`); null when the row is evidence. `low_confidence_reason` keeps the finer code.
- Learning API: `expected_outcome_revision` on an outcome report (0: no outcome yet) makes it 409 `outcome_revision_conflict` unless the decision is still at that revision; a report that changes a recorded outcome comes back with `revised: true` and the previous value. Executions take `idempotency_key`: a retry with the same key returns the first execution (`replayed: true`). Both are sent only when given.
- `StageTimings` gains `index_ms` (commit until the write's last memory was indexed) and `ready_ms` (job created until then: what a caller waits for).

## 2.10.3 — 2026-12-05 (searches that say what you already hold)

- `known_memories` on `search()` and `searchWithProof()` (server 1.4.61): the memories you already hold, each with the ETag you hold (at most 500, each id once; a list the server would refuse raises before sending). Sent only when given, `[]` included (it asks for each row's `etag`); omitted, the request body is byte-for-byte the previous release's. The page is decided as without it; rows you hold at the version shown come back in `known_unchanged` (`memory_id`, `rank`, `score`, `evidence_role`, `low_confidence`, `low_confidence_reason`) instead of `results`, returned rows carry `etag` and `known_status` (`new`, `changed`, `same`), and `known_outdated` lists held memories no longer current (`status` `changed` / `ended` / `superseded` / `deleted`, `replaced_by`, `current_memory_id`). Accounts on the previous engine accept the field and return every row, without these keys. Types: `KnownMemory`, `KnownUnchanged`, `KnownOutdated`, `KnownStatus`, and `etag` / `known_status` on `SearchResult`.
- Fix: a page whose every row you hold (`results` empty, `no_match: false`) was turned into a no-match (`no_evidence_rows`) by the envelope check, and `shouldAnswer` returned `malformed_response`; a page with some rows held could answer only from the rest. `results` + `known_unchanged` is now the page, and every envelope rule applies to the whole page: held evidence rows must be bound to `evidence_ids`, held evidence beside `no_match` fails closed, and a page with nothing on either list still fails closed as before (`no_evidence_rows`) whatever `evidence_ids` names: an id is counted as held only when it is in `known_unchanged`. New fail-closed reasons for malformed held lists: `invalid_known_unchanged`, `duplicate_known_unchanged` (an id held twice or both held and returned), `invalid_known_outdated`. On a no-match page, held closest matches stay context (`total` counts them).
- `shouldAnswer`: `AnswerDecision` gains `held_memories` (the held rows to answer from, empty unless `answer`) and `held_context` (the other held rows). A page answered only from held rows answers with `memories` empty. A returned row with `known_status` `same` (a history row you hold) is never current evidence; with `{ history: true }` it reads as history, as before. `answerContext` renders held rows in page order from your copies (`{ known: held }`, a `KnownMemories` or a `Map` of id to row), or by id without text; a held row's support basis is left out, since the page does not send it.
- `KnownMemories` (and `knownMemoriesPayload`): the set you hold, with your copy of each. `update(response)` holds each current row returned at its `etag`, keeps the confirmed ones, drops each memory in `known_outdated` and each held memory returned as history, and returns the dropped ids mapped to `current_memory_id`; `request()` renders at most 500 entries, the most recently returned or confirmed.
- A response without `known_unchanged` / `known_outdated` (or with them null) is checked and decided exactly as before.

## 2.10.2 — 2026-12-05 (closest matches beside no_match)

- Fix: `searchWithProof()` no longer discards a response that matched nothing but returns the closest memories about the same subject (server 1.4.53 and later: `no_match: true`, `answer_status: "no_relevant_memory"`, `confidence_reason: "closest_match_not_an_answer"`, each row `low_confidence: true` with `low_confidence_reason: "closest_match_not_an_answer"`). 2.10.1 rejected it (`rows_not_bound_to_evidence_ids`), dropped the rows, and `shouldAnswer` returned `malformed_response` / `abstain`. The rows are now kept with their labels, and `shouldAnswer` returns reason `no_relevant_memory`, action `say_unknown`, those rows in `decision.context` and never in `memories`. `reason()` applies the same rule to its `sources`.
- The envelope rule (`enforceSearchSafety`), precisely: a row with `low_confidence: true` is a candidate and may be absent from `evidence_ids`; every other row (including one that does not state `low_confidence`) is evidence and must still be bound to `evidence_ids`. `no_match: true` may carry rows only when every row is a candidate and `evidence_ids` is empty; `no_match: true` beside an evidence row, or a non-empty `evidence_ids`, still fails closed as before. Because `search()` returns `searchWithProof()`'s rows, it now returns those closest matches too (it returned none before), each flagged `low_confidence: true`: filter on `low_confidence` to keep only answers, as the API documents. Nothing else in the validator or in `shouldAnswer` changed.

## 2.10.1 — 2026-11-15 (documentation)

- The README and the client's documentation example name the `mem_sk_` API key prefix that real keys use (they showed `hbx_`). No code change.

## 2.10.0 — 2026-11-13 (service failures, answer finality)

- `answer_status` `"unavailable"` (server 1.4.30): a service the evidence depends on failed for this request and nothing answers. `shouldAnswer` declines it with action `retry`; never tell the user the fact is absent. Earlier versions declined it as `malformed_response`.
- Types: search and Reason responses gain `answer_finality` (`final`, `provisional`, `none`): whether an answerable response covers the whole scope (index ready) or only the evidence indexed so far. An agent acting on an answer, or any action with side effects, waits for `final`.

## 2.9.0 — 2026-11-12 (applicable rules, consistent abstention flags)

- An `unverified` search response whose rows include `evidence_role: "applicable_rule"` (server 1.4.27) returns reason `applicable_rule` and action `use_as_context`, those rules first in `decision.context`: policy that speaks to the asked case but that the API has not verified decides it. Let your model apply it, or call `reason`. A rule is never an authorization; `authorization_not_verifiable` still comes first. `APPLICABLE_RULE` is exported.
- `{ history: true }` no longer overrides an explicit abstention flag on an `answerable` response: a response marked `answerable` that also sets `no_match`, `abstain_recommended` or `decision_abstained` contradicts itself and is declined in every mode, with that flag as the reason. History mode still answers a `superseded` response from its earlier versions (its flags concern the present), never one with `no_match`.
- Types: search rows gain `evidence_role` (`answer`, `applicable_rule`, `related`).

## 2.8.0 — 2026-11-11 (high-stakes readiness, history and suggestions)

- `shouldAnswer(response, { requireReady: true })` (also on `usableMemories` and `answerContext`): for high-stakes flows, holds the answer with action `retry` and reason `index_not_ready` until `indexing.status` is `ready` and `indexing.answer_risk` is `none`. A response that does not report its indexing is not ready.
- Behaviour change: `{ history: true }` now applies only when the server answered or marked the response `superseded`; it no longer overrides `unverified`, `no_relevant_memory` or `indexing`.
- A Reason result for a suggestion or plan (`grounding.answerability: "context_only"`) returns the new action `use_as_context` with its memories in `context`; `answerContext` lists them as context that is neither an established fact nor permission to act.
- Types: the included profile's `projection` gains `failed`, `failed_writes`, `failure` and `retry_after_seconds` (server 1.4.25); `OutcomeActionPolicy` gains `keep_evidence` and the read-only `evidence_from` (`OutcomeKeptDefinition`).

## 2.7.0 — 2026-11-11 (answer decisions and answer context)

- New `shouldAnswer(response, options?)`: decides in code whether a `searchWithProof()` or `reason()` response may be answered from, returning an `AnswerDecision` with `answer`, `action` (`answer`, `say_unknown`, `abstain`, `verify_authorization`, `ask_user`, `retry` or `say_no_longer_current`), `reason`, the usable `memories` and the `context` rows never to answer from. `{ history: true }` counts superseded and historical versions for questions about the past.
- New `answerContext(response, decision)`: renders the end user's standing profile (facts with category, confidence and date, topics to avoid, scope, and whether it is still being projected or unavailable) beside the rows the decision allows, each with its date, memory type, subject and support.
- New `usableMemories(response)` and the response types `AnswerStatus`, `RevisionStatus` and profile `scope` / `projection`.
- Docs: `memories.create()` stores verbatim unless `infer: true`, while `POST /v1/memories` extracts by default; examples pass `infer` and `wait_for_index` explicitly.

## 2.6.0 — 2026-10-19 (compact responses, entity scope, chat answers)

- Behaviour change: `search()` and `searchWithProof()` now send `view: "compact"` by default (rows keep content, identity, score, rank, timestamps, `low_confidence` and entity scope; the safety envelope and proof context are unchanged; ranking diagnostics need `debug: true`). Pass `view: "full"` for the previous per-row metadata. `search()` returns rows only and no longer requests the unused ProofLoop token unless `include_proof_context` is set.
- `reason()` now sends `view: "compact"` by default: the answer, abstention fields (`decision_abstained`, `abstain_reason`), cited sources and safety envelope are kept and the internal decision diagnostics are omitted. Pass `view: "full"` or `debug: true` for the full response.
- Add `prefer_entity_match` and `include_profile` search options (sent only when true), and type `applies_to`/`entity_match` on rows and `query_entities`/`profile`/`view` on the response.
- Add `chatAnswerFields()` with the `ChatAnswerStyle`/`ChatAnswerOptions` types: validated `answer_style` (`"natural"` or `"quote"`) and `no_information_reply` request-body fields for `/v1/chat/completions` through any OpenAI-compatible client.
- Requires the server release of 2026-10-19 for the `/search/reason` compact view; the other options are accepted by current servers.

## 2.5.3 — 2026-10-14 (candidate memory_ids)

- `ProofLoopCandidate` gains optional `memory_ids` (at most 50 ids of 1-255 characters) naming the exact memories that action applies; when the candidate becomes the decision's action, its outcome is credited to those memories.
- The advisor input snapshot (`decideWithAdvice`) admits and validates `memory_ids` before any evidence read, callback or write.
- Requires the server release that credits outcomes only to memories bound to the action taken; a `proof_context` attests what was retrieved and no longer earns per-memory outcome credit by itself.

## 2.5.2 — 2026-10-06 (compact advice, batches and confirmation)

- Correct the canonical docs URL and simplify stable onboarding into three calls.
- Add optional compact search/advice, unrounded reranker signal typing, bounded per-item decision/outcome batches and explicit capture-confirmation transports.
- Type new opt-in selection controls without changing existing policy defaults.
- Preserve complete server receipts, exact scope, caller probabilities and ACT-as-advice boundaries. Matching server/package publication is required; no performance or execution-authority claim.

## 2.5.1 — 2026-10-04 (advisory horizon helpers)

- Carry optional remaining_decisions and max_pilot_decisions through evidence reads and the once-only advisor callback.
- Keep actual caller distribution validation, owner scope and observe-mode logging unchanged.
- New backend v3 controls remain explicit experimental opt-ins; these helpers do not execute actions or establish performance, calibration or superiority.

## 2.5.0 — 2026-10-04 (stable SDK, npm `latest`)

- Add typed v3 change-response and declared optional-feature configuration.
- Add atomic setup options for explicit configuration and success-minus-cost metrics.
- Preserve advisor input/probability validation and owner/context boundaries.
- Backend v3 methods remain explicit experimental opt-ins; stable packaging does not establish learning quality or execution permission.

## 2.5.0-rc.4 — 2026-10-03 (prerelease)

- Snapshot advisor context/candidates and reject scope overrides or mutable identities.
- Validate the complete finite logging distribution against original candidates before writing.
- Invoke the callback once; preserve caller probabilities without normalization or retries.
- Caller probabilities are not authenticated randomization; no execution authority or measured learning-performance gain is claimed.

## 2.5.0-rc.3 — 2026-10-02 (prerelease, npm `next`)

- Add typed one-call policy setup and scoped descriptive learning reports.
- Add a bounded advisor callback that records the actual chosen action and
  caller-supplied distribution; no external action is executed or authorized.
- New helpers require the October 2 outcome-followup backend release or a
  compatible successor. Check `/v1/release` before using the new endpoints.
- Learning performance and reliable model compliance with feedback are not
  established. This release makes no superiority or benchmark claim.

## 2.5.0-rc.2 — 2026-10-01 (prerelease, npm `next`)

- Add typed context enrollment, revision-checked policy configuration,
  scoped evidence cards and exact action-advice helpers.
- Preserve collection/end-user scope and JSON context. ACT remains advisory;
  callers must independently authorize external actions.
- Policy configuration/advice requires backend `e5f6g7h8i868` or a compatible
  successor. Existing protected workflow transports are unchanged.

## 2.5.0-rc.1 — 2026-09-09 (prerelease, npm `next`)

- Add typed native experience program, job, review, revision, policy activation
  and one-use execution-permission transports.
- Preserve separate credentials, opaque evidence, uncertainty and authorization
  receipts; never convert recommendations into execution permission.
- Require the matching `b5c6d7e8f959` backend, not yet deployed to public
  production. Stable 2.4.0 remains the production recommendation.

## 2.4.0 — 2026-09-07

- Add typed Evidence Loop methods for owner-managed verifiers, durable episodes, actual-execution claims, protected outcome delivery and evidence assessments.
- Preserve incomplete outcomes, scope, replay and permission receipts. Verifier errors never fall back to caller-reported outcomes.
- Reject malformed, ambiguous or unknown evidence contracts before exposing unsupported synthesis; retain valid degraded evidence with its abstention signal.
- Protected ledger methods require the connected Evidence Loop backend, separately scoped verifier credentials and external execution/outcome checks. They do not grant permission or execute actions.

## 2.3.1 — 2026-08-27

- Make single-memory `wait_for_index` a client-enforced readiness contract:
  submit exactly one write, poll the durable receipt to searchable completion,
  preserve receipt and idempotency context on timeout or cancellation, and
  reject terminal indexing states.

## 2.3.0 — 2026-08-27

- Reconcile every exported advanced method with the canonical public OpenAPI,
  including temporal, working-memory, consolidation, memory-tool, and RL routes.
- Correct `collections.list()` to return `CursorPage<Collection>` at both type
  and runtime levels, with clean-tarball compile and runtime coverage.
- Treat durable-but-indexing batch results as `202`, poll them through the SDK,
  and throw `IndexingTimeoutError` with the durable receipt on client deadline.
- Preserve structured entitlement metadata in `EntitlementError`.
- Add a route-manifest release gate and clean-tarball installation verification.
- Withdraw the experimental World Model from the public SDK until a trained,
  versioned production model artifact and serving contract exist.
- Publish compatibility through `GET /v1/release`; remove the broken repository
  metadata and retain valid artifact and support links.

## 2.2.1 — 2026-08-26

- Preserve bearer authentication, content type, user agent, idempotency, and
  caller-supplied headers on every request.
- Handle `204`, empty, and non-JSON successful responses without attempting an
  unconditional JSON parse.
- Preserve valid evidence-bound search rows during a degraded or abstaining
  server response while retaining the safety metadata; malformed and explicit
  no-match envelopes still fail closed.
- Preserve caller-provided abort signals while retaining the default timeout.
- Add `temporal.deleteFact(factId)` for tenant-scoped, idempotent cleanup of
  facts created through the temporal API.
- Align procedure create/list/get/update/execute/delete with the canonical
  `/v1/procedures` REST and OpenAPI contract, including empty `204` deletion.
- Add explicit synchronous/asynchronous batch readiness receipts and
  `waitForBatchSearchable`, which polls every accepted memory, propagates
  terminal failures, respects deadlines, and supports cancellation.

The supported server/SDK release pair is published by the server OpenAPI
document in `info.x-hebbrix-sdk-compatibility`. Patch releases preserve the
public API within the same major version.

## 2.2.0

- Added the GA scoped memory, corrections, search proof, and ProofLoop surface.
