// A response that matched nothing may carry the closest memories as context.
//
// POST /v1/search (server 1.4.53 and later): when no stored memory states what
// the question asks but memories about the same person or thing exist, up to 3
// of them are returned, each `low_confidence: true` with
// `low_confidence_reason: "closest_match_not_an_answer"`, beside
// `no_match: true`, `abstain_recommended: true`, `answer_status:
// "no_relevant_memory"` and an empty `evidence_ids`. They are context, never an
// answer. SDK 2.10.1 rejected that page as malformed (HX-11).
//
// The rule: an evidence row (`low_confidence` not `true`) must be bound to
// `evidence_ids`; a candidate row (`low_confidence: true`) need not be.
// `no_match: true` may carry rows only when every row is a candidate and
// `evidence_ids` is empty.
import assert from "node:assert/strict";
import test from "node:test";

import {
  ANSWER_STATUSES,
  enforceSearchSafety,
  MemoryClient,
  shouldAnswer,
  usableMemories,
} from "../dist/index.mjs";

const CLOSEST = "closest_match_not_an_answer";

function closestRow(memoryId = "726b5a68-dfa0-4e7b-a54b-7b49feee4ddc", fields = {}) {
  // A row as the local server returns it (synthetic data).
  return {
    memory_id: memoryId,
    id: memoryId,
    content: "My workshop labels are mint green.",
    score: 0.9985,
    rank: 1,
    low_confidence: true,
    low_confidence_reason: CLOSEST,
    evidence_role: "related",
    revision_status: "current",
    is_current: true,
    stated_at: "2026-12-05T04:53:53.170608Z",
    ...fields,
  };
}

function closestMatchResponse(rows = [closestRow()], fields = {}) {
  // The page from the HX-11 report: nothing answers, the closest is returned.
  return {
    query: "What font do my workshop labels use?",
    results: rows,
    total: rows.length,
    search_type: "hybrid",
    answer_status: "no_relevant_memory",
    answer_finality: "none",
    no_match: true,
    abstain_recommended: true,
    confidence_reason: CLOSEST,
    query_confidence: 0,
    grounding: {
      status: "closest_match",
      reason: CLOSEST,
      answerability: "unanswerable",
      mode: "soft",
    },
    indexing: { status: "ready", answer_risk: "none" },
    evidence_ids: [],
    evidence_claims: [],
    safety_contract_version: "search-safety-v1",
    ...fields,
  };
}

function evidenceRow(memoryId, fields = {}) {
  return closestRow(memoryId, {
    content: `memory ${memoryId}`,
    low_confidence: false,
    low_confidence_reason: null,
    evidence_role: "answer",
    ...fields,
  });
}

function answerableResponse(rows, evidenceIds, fields = {}) {
  return closestMatchResponse(rows, {
    answer_status: "answerable",
    answer_finality: "final",
    no_match: false,
    abstain_recommended: false,
    confidence_reason: "calibrated_match",
    query_confidence: 0.99,
    grounding: { status: "supported", answerability: "answerable" },
    evidence_ids: evidenceIds,
    ...fields,
  });
}

const ids = (rows) => rows.map((row) => row.memory_id);

function assertClosestMatchKept(envelope, response) {
  assert.equal(envelope.sdk_safety_reason, undefined);
  assert.deepEqual(envelope.results, response.results); // labels intact
  assert.equal(envelope.total, 1);
  assert.equal(envelope.no_match, true);
  assert.equal(envelope.abstain_recommended, true);
  assert.deepEqual(envelope.evidence_ids, []);
  assert.equal(envelope.query_confidence, 0);
  assert.equal(envelope.confidence_reason, CLOSEST);

  const decision = shouldAnswer(envelope);
  assert.equal(decision.answer, false);
  assert.equal(decision.reason, "no_relevant_memory");
  assert.equal(decision.action, "say_unknown");
  assert.deepEqual(decision.memories, []);
  assert.deepEqual(decision.context, response.results);
  assert.equal(decision.context[0].low_confidence, true);
  assert.equal(decision.context[0].low_confidence_reason, CLOSEST);
  assert.deepEqual(usableMemories(envelope), []);
}

function assertFailedClosed(envelope, reason) {
  assert.equal(envelope.sdk_safety_reason, reason);
  assert.deepEqual(envelope.results, []);
  assert.equal(envelope.total, 0);
  assert.equal(envelope.no_match, true);
  assert.deepEqual(envelope.evidence_ids, []);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.answer, false);
  assert.equal(decision.reason, "malformed_response");
  assert.equal(decision.action, "abstain");
  assert.deepEqual(decision.memories, []);
  assert.deepEqual(decision.context, []);
}

async function withResponse(body, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  try {
    return await fn(new MemoryClient({ apiKey: "test", baseUrl: "https://unit.test" }));
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// ------------------------------------------------------------- the HX-11 page

test("the closest-match page is kept and means say_unknown", () => {
  const response = closestMatchResponse();
  const pristine = structuredClone(response);
  assertClosestMatchKept(enforceSearchSafety(response), response);
  assert.deepEqual(response, pristine); // caller's object not mutated
});

test("searchWithProof keeps the closest-match rows; search returns them labelled", async () => {
  const response = closestMatchResponse();
  const envelope = await withResponse(response, (client) =>
    client.searchWithProof({ query: "What font do my workshop labels use?" }),
  );
  assertClosestMatchKept(envelope, response);
  const rows = await withResponse(response, (client) =>
    client.search({ query: "What font do my workshop labels use?" }),
  );
  assert.deepEqual(rows, response.results);
});

test("a closest-match row that does not state its revision is still context", () => {
  const row = closestRow();
  delete row.revision_status;
  const decision = shouldAnswer(enforceSearchSafety(closestMatchResponse([row])));
  assert.equal(decision.action, "say_unknown");
  assert.deepEqual(decision.context, [row]);
  assert.deepEqual(decision.memories, []);
});

test("up to three closest matches are all context", () => {
  const rows = [0, 1, 2].map((index) => closestRow(`near-${index}`));
  const envelope = enforceSearchSafety(closestMatchResponse(rows));
  assert.deepEqual(ids(envelope.results), ["near-0", "near-1", "near-2"]);
  assert.equal(envelope.total, 3);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.action, "say_unknown");
  assert.deepEqual(ids(decision.context), ["near-0", "near-1", "near-2"]);
  assert.deepEqual(decision.memories, []);
});

test("history never answers from a closest match", () => {
  const rows = [
    closestRow("old", { revision_status: "superseded", is_current: false }),
    closestRow("near"),
  ];
  const envelope = enforceSearchSafety(closestMatchResponse(rows));
  for (const options of [{ history: true }, { history: true, requireReady: true }]) {
    const decision = shouldAnswer(envelope, options);
    assert.equal(decision.answer, false);
    assert.deepEqual(decision.memories, []);
    assert.deepEqual(ids(decision.context), ["old", "near"]);
  }
});

test("Reason sources beside no_match follow the same rule", () => {
  const source = closestRow();
  const { results, ...rest } = closestMatchResponse();
  const envelope = enforceSearchSafety(
    { ...rest, sources: [source], answer: "It might be mint green.", citations: ["x"] },
    "sources",
  );
  assert.equal(envelope.sdk_safety_reason, undefined);
  assert.deepEqual(envelope.sources, [source]);
  assert.equal(envelope.answer, null);
  assert.deepEqual(envelope.citations, []);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.action, "say_unknown");
  assert.deepEqual(decision.context, [source]);
  assert.deepEqual(decision.memories, []);
});

// --------------------------------------------------------- still fails closed

test("no_match beside an unbound evidence row fails closed", () => {
  assertFailedClosed(
    enforceSearchSafety(closestMatchResponse([evidenceRow("fact")])),
    "rows_not_bound_to_evidence_ids",
  );
});

test("no_match beside a bound evidence row fails closed", () => {
  assertFailedClosed(
    enforceSearchSafety(closestMatchResponse([evidenceRow("fact")], { evidence_ids: ["fact"] })),
    "no_match_contains_evidence",
  );
});

test("no_match beside one evidence row among candidates fails closed", () => {
  const rows = [closestRow("near"), evidenceRow("fact")];
  for (const [evidenceIds, reason] of [
    [[], "rows_not_bound_to_evidence_ids"],
    [["fact"], "no_match_contains_evidence"],
  ]) {
    assertFailedClosed(
      enforceSearchSafety(closestMatchResponse(rows, { evidence_ids: evidenceIds })),
      reason,
    );
  }
});

test("no_match with candidates listed as evidence fails closed", () => {
  assertFailedClosed(
    enforceSearchSafety(closestMatchResponse(undefined, { evidence_ids: [closestRow().memory_id] })),
    "no_match_contains_evidence",
  );
});

for (const flag of ["missing", null, "true", 1, "yes"]) {
  test(`a row that does not say it is a candidate is evidence: ${JSON.stringify(flag)}`, () => {
    const row = closestRow();
    if (flag === "missing") delete row.low_confidence;
    else row.low_confidence = flag;
    assertFailedClosed(
      enforceSearchSafety(closestMatchResponse([row])),
      "rows_not_bound_to_evidence_ids",
    );
  });
}

test("an answerable page with an unbound evidence row fails closed", () => {
  const rows = [evidenceRow("bound"), evidenceRow("unbound")];
  assertFailedClosed(
    enforceSearchSafety(answerableResponse(rows, ["bound"])),
    "rows_not_bound_to_evidence_ids",
  );
});

// ----------------------------------------- candidates beside answerable rows

test("an unlisted candidate on an answerable page is context", () => {
  const rows = [
    evidenceRow("fact"),
    closestRow("candidate", { low_confidence_reason: "claim_grounding_unverified" }),
  ];
  const envelope = enforceSearchSafety(answerableResponse(rows, ["fact"]));
  assert.equal(envelope.sdk_safety_reason, undefined);
  assert.deepEqual(envelope.results, rows);
  assert.equal(envelope.no_match, false);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.answer, true);
  assert.equal(decision.action, "answer");
  assert.deepEqual(ids(decision.memories), ["fact"]);
  assert.deepEqual(ids(decision.context), ["candidate"]);
});

test("a listed candidate on an answerable page is still context", () => {
  const rows = [evidenceRow("fact"), closestRow("candidate")];
  const decision = shouldAnswer(
    enforceSearchSafety(answerableResponse(rows, ["fact", "candidate"])),
  );
  assert.deepEqual(ids(decision.memories), ["fact"]);
  assert.deepEqual(ids(decision.context), ["candidate"]);
});

test("an answerable page of unlisted candidates only never answers", () => {
  const rows = [closestRow("candidate")];
  const envelope = enforceSearchSafety(answerableResponse(rows, []));
  assert.deepEqual(envelope.results, rows);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.answer, false);
  assert.equal(decision.reason, "no_usable_memories");
  assert.deepEqual(decision.memories, []);
});

test("an empty no_match page is unchanged", () => {
  const envelope = enforceSearchSafety(
    closestMatchResponse([], { confidence_reason: "no_relevant_memory" }),
  );
  assert.equal(envelope.sdk_safety_reason, undefined);
  assert.deepEqual(envelope.results, []);
  assert.equal(envelope.total, 0);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.action, "say_unknown");
  assert.deepEqual(decision.context, []);
});

// --------------------------------------------------------- property: seeded

const SEED = 20261205;
const ENVELOPES = 500;
const ABSENT = Symbol("absent");
const PAST = new Set(["superseded", "historical"]);
const OPTIONS = [{}, { history: true }, { requireReady: true }, { history: true, requireReady: true }];

function mulberry32(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    random: next,
    int: (low, high) => low + Math.floor(next() * (high - low + 1)),
    choice: (items) => items[Math.floor(next() * items.length)],
  };
}

function put(target, key, value) {
  if (value !== ABSENT) target[key] = value;
}

function randomRow(rng, index) {
  const memoryId = `m${index}`;
  const row = { memory_id: memoryId, id: memoryId, content: `memory ${index}` };
  const flag = rng.choice([true, true, false, false, ABSENT, null, "true"]);
  put(row, "low_confidence", flag);
  if (flag === true) {
    row.low_confidence_reason = rng.choice([
      CLOSEST, "claim_grounding_unverified", "historical_record", "superseded_version",
    ]);
  }
  const revision = rng.choice(["current", "current", "superseded", "historical", "conflicting", ABSENT]);
  put(row, "revision_status", revision);
  put(row, "is_current", rng.choice([revision === "current", true, false, ABSENT]));
  put(row, "evidence_role", rng.choice(["answer", "related", "applicable_rule", ABSENT]));
  return row;
}

function randomEnvelope(rng) {
  const rows = Array.from({ length: rng.int(0, 4) }, (_, index) => randomRow(rng, index));
  const rowIds = ids(rows);
  const shape = rng.choice(["closest", "closest", "answerable", "answerable", "superseded", "free", "free"]);
  let evidenceIds;
  let fields;
  if (shape === "closest") {
    for (const row of rows) {
      row.low_confidence = true;
      row.low_confidence_reason = CLOSEST;
    }
    if (rows.length && rng.random() < 0.3) {
      const victim = rng.choice(rows);
      const flag = rng.choice([false, null, "true", ABSENT]);
      if (flag === ABSENT) delete victim.low_confidence;
      else victim.low_confidence = flag;
    }
    evidenceIds = rng.random() < 0.8 || !rows.length ? [] : [rng.choice(rowIds)];
    fields = {
      answer_status: "no_relevant_memory",
      no_match: true,
      abstain_recommended: true,
      confidence_reason: CLOSEST,
      grounding: { status: "closest_match", answerability: "unanswerable" },
    };
  } else if (shape === "answerable" || shape === "superseded") {
    evidenceIds = rows
      .filter((row) => row.low_confidence !== true || rng.random() < 0.5)
      .map((row) => row.memory_id);
    if (rng.random() < 0.1) evidenceIds.push("elsewhere");
    fields = {
      answer_status: shape,
      no_match: false,
      abstain_recommended: shape === "superseded",
      confidence_reason: shape === "answerable" ? "calibrated_match" : null,
      grounding: { status: "supported", answerability: "answerable" },
    };
  } else {
    const binding = rng.choice(["all", "evidence", "none", "some", "extra"]);
    if (binding === "all") evidenceIds = [...rowIds];
    else if (binding === "evidence") {
      evidenceIds = rows.filter((row) => row.low_confidence !== true).map((row) => row.memory_id);
    } else if (binding === "none") evidenceIds = [];
    else if (binding === "some") evidenceIds = rowIds.filter(() => rng.random() < 0.5);
    else evidenceIds = [...rowIds, "elsewhere"];
    fields = {
      answer_status: rng.choice([...ANSWER_STATUSES, "future_status"]),
      no_match: rng.choice([false, false, true, "true"]),
      abstain_recommended: rng.choice([false, true]),
      confidence_reason: rng.choice([
        null, CLOSEST, "authorization_not_verifiable", "soft_claim_candidate", "calibrated_match",
      ]),
      grounding: rng.choice([
        { status: "supported", answerability: "answerable" },
        { status: "soft_candidate", answerability: "retrieval_only" },
        { status: "supported", answerability: "context_only" },
      ]),
    };
  }
  const envelope = {
    results: rows,
    total: rows.length,
    query_confidence: rng.choice([0, 0.49, 0.99]),
    evidence_ids: evidenceIds,
    safety_contract_version: rng.random() < 0.95 ? "search-safety-v1" : "future",
    ...fields,
  };
  put(envelope, "decision_abstained", rng.choice([false, false, true, ABSENT, ABSENT]));
  put(envelope, "indexing", rng.choice([
    { status: "ready", answer_risk: "none" },
    { status: "ready", answer_risk: "none" },
    { status: "incomplete", answer_risk: "may_change" },
    ABSENT,
  ]));
  if (rng.random() < 0.15) {
    envelope.sources = envelope.results;
    delete envelope.results;
    delete envelope.total;
    envelope.answer = rng.choice([null, "An answer."]);
  }
  return envelope;
}

function checkDecision(decision, response, options) {
  if (response.no_match === true) {
    assert.deepEqual(decision.memories, [], "a row answered beside no_match");
  }
  for (const row of decision.memories) {
    if (row.low_confidence === true) {
      assert.ok(
        options.history && PAST.has(row.revision_status),
        "a candidate row answered outside a history question",
      );
    }
  }
}

test("property: candidates never answer and no_match never answers", () => {
  const rng = mulberry32(SEED);
  const seen = { closestKept: 0, failedClosed: 0, answered: 0, historyCandidate: 0 };
  for (let index = 0; index < ENVELOPES; index += 1) {
    const raw = randomEnvelope(rng);
    const rowsKey = "sources" in raw ? "sources" : "results";
    const pristine = structuredClone(raw);
    const envelope = enforceSearchSafety(raw, rowsKey);
    assert.deepEqual(raw, pristine); // the caller's response is never mutated
    const kept = envelope[rowsKey];
    const safety = envelope.sdk_safety_reason;

    if (safety && safety !== "degraded_evidence_preserved") {
      assert.deepEqual(kept, []);
      assert.equal(envelope.no_match, true);
      assert.deepEqual(envelope.evidence_ids, []);
      seen.failedClosed += 1;
    } else {
      const bound = new Set(envelope.evidence_ids);
      for (const row of kept) {
        if (row.low_confidence !== true) assert.ok(bound.has(row.memory_id));
      }
      if (envelope.no_match === true) {
        assert.ok(kept.every((row) => row.low_confidence === true));
        assert.deepEqual(envelope.evidence_ids, []);
        if (kept.length) seen.closestKept += 1;
      }
    }
    if (raw.no_match === true) assert.equal(envelope.no_match, true);

    for (const options of OPTIONS) {
      const decision = shouldAnswer(envelope, options);
      checkDecision(decision, envelope, options);
      checkDecision(decision, raw, options);
      assert.ok(decision.memories.every((row) => kept.includes(row)));
      if (decision.memories.length) {
        seen.answered += 1;
        if (decision.memories.some((row) => row.low_confidence === true)) seen.historyCandidate += 1;
      }
      checkDecision(shouldAnswer(raw, options), raw, options);
    }
  }
  // The run exercised every path the invariant is about.
  assert.ok(seen.closestKept >= 40, JSON.stringify(seen));
  assert.ok(seen.failedClosed >= 40, JSON.stringify(seen));
  assert.ok(seen.answered >= 40, JSON.stringify(seen));
  assert.ok(seen.historyCandidate >= 5, JSON.stringify(seen));
});
