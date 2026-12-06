// Partial answers are told apart from complete ones (HX-06/07), and targeted
// known_memories selection (HX-18b).
//
// The customer asked for Rowan's, Rowen's and Rowland's aliases with `limit: 1`.
// The page held one row, `answer_coverage.complete` was false, and
// `shouldAnswer` answered with nothing saying the answer covered one part of
// three. `answer_status` keeps its seven values (2.10.1 and 2.10.3 refuse any
// other as malformed). The decision now says `complete` and `missing_parts`;
// `{ requireComplete: true }` declines a partial page. Every value is invented.
import assert from "node:assert/strict";
import test from "node:test";

import * as sdk from "../dist/index.mjs";
import { mulberry32 } from "./fixtures/known-envelopes.mjs";

const ALIASES = "What are the aliases of Rowan, Rowen and Rowland?";

function row(memoryId, rank = 1, content = null, fields = {}) {
  return {
    memory_id: memoryId,
    id: memoryId,
    content: content ?? `memory ${memoryId}`,
    score: 0.9,
    rank,
    low_confidence: false,
    low_confidence_reason: null,
    evidence_role: "answer",
    revision_status: "current",
    is_current: true,
    ...fields,
  };
}

function part(asks, status, memoryIds = [], beyondLimit = false) {
  return { asks, status, memory_ids: memoryIds, verify_live: false, beyond_limit: beyondLimit };
}

function facets(parts) {
  return parts.map((p, n) => ({
    facet_index: n,
    facet_id: `part_${n + 1}`,
    query: p.asks,
    canonical_intent: null,
    required: 1,
    satisfied: p.status === "supported",
    memory_ids: p.memory_ids,
    missing_count: p.status === "supported" ? 0 : 1,
    candidate_satisfied: p.status === "supported" || p.beyond_limit,
    relation_evidence: [],
  }));
}

function page(results, parts = null, coverageStatus = null, fields = {}) {
  const out = {
    query: ALIASES,
    results,
    total: results.length,
    answer_status: "answerable",
    answer_finality: "final",
    no_match: false,
    abstain_recommended: false,
    confidence_reason: "calibrated_match",
    query_confidence: 0.95,
    grounding: { status: "supported", answerability: "answerable" },
    indexing: { status: "ready", answer_risk: "none" },
    evidence_ids: results.map((r) => r.memory_id),
    coverage_status: coverageStatus ?? "not_applicable",
    ...fields,
  };
  if (parts !== null) {
    out.answer_coverage = {
      checked: true,
      complete: parts.every((p) => p.status === "supported"),
      parts,
      verify_live: false,
      recovery: { ran: true, added: 3 },
    };
    if (coverageStatus === "complete" || coverageStatus === "incomplete") {
      out.facet_evidence = facets(parts);
    }
  }
  return out;
}

const ROWAN = row("mem_rowan", 1, "Rowan's launch dinner goes by the alias GOLD LARK.");

const aliasesLimit1 = () =>
  page(
    [ROWAN],
    [
      part("alias of Rowan", "supported", ["mem_rowan"]),
      part("alias of Rowen", "missing", [], true),
      part("alias of Rowland", "missing", [], true),
    ],
    "incomplete",
  );

test("a page supporting one part of three is a partial answer", () => {
  const response = aliasesLimit1();
  const decision = sdk.shouldAnswer(response);
  assert.equal(decision.answer, true);
  assert.equal(decision.reason, "answerable");
  assert.deepEqual(decision.memories, [ROWAN]);
  assert.equal(decision.complete, false);
  assert.deepEqual(
    decision.missing_parts.map((p) => p.asks),
    ["alias of Rowen", "alias of Rowland"],
  );
  assert.ok(decision.missing_parts.every((p) => p.beyond_limit && p.status === "missing"));
  const context = sdk.answerContext(response, decision);
  assert.match(context, /GOLD LARK/);
  assert.match(context, /do not answer \(say you do not know them/);
  assert.match(context, /- alias of Rowen\n- alias of Rowland/);

  const strict = sdk.shouldAnswer(response, { requireComplete: true });
  assert.equal(strict.answer, false);
  assert.equal(strict.reason, sdk.PARTIAL_ANSWER);
  assert.equal(strict.action, sdk.RAISE_LIMIT);
  assert.deepEqual(strict.memories, []);
  assert.deepEqual(strict.context, [ROWAN]);
  assert.deepEqual(strict.missing_parts, decision.missing_parts);
  assert.deepEqual(sdk.usableMemories(response, { requireComplete: true }), []);
  assert.doesNotMatch(sdk.answerContext(response, undefined, { requireComplete: true }), /GOLD LARK/);
});

test("a part nothing supports says unknown, one never set is named as such", () => {
  const cap = row("mem_cap", 1, "Amber's approved spending cap is $810.");
  const response = page(
    [cap],
    [part("Amber's approved cap", "supported", ["mem_cap"]), part("the caterer's quote", "missing")],
    "incomplete",
  );
  const decision = sdk.shouldAnswer(response);
  assert.equal(decision.answer, true);
  assert.deepEqual(decision.missing_parts, [
    { asks: "the caterer's quote", status: "missing", beyond_limit: false },
  ]);
  const strict = sdk.shouldAnswer(response, { requireComplete: true });
  assert.deepEqual([strict.answer, strict.reason, strict.action], [false, sdk.PARTIAL_ANSWER, "say_unknown"]);

  const unset = page(
    [cap],
    [part("Amber's approved cap", "supported", ["mem_cap"]), part("the preview survey's audience", "not_set")],
    "incomplete",
  );
  assert.match(
    sdk.answerContext(unset),
    /- the preview survey's audience: the memories say it was never set/,
  );
});

test("a complete page and an unmeasured one answer in every mode", () => {
  const rows = [ROWAN, row("mem_rowen", 2), row("mem_rowland", 3)];
  const complete = page(
    rows,
    [
      part("alias of Rowan", "supported", ["mem_rowan"]),
      part("alias of Rowen", "supported", ["mem_rowen"]),
      part("alias of Rowland", "supported", ["mem_rowland"]),
    ],
    "complete",
  );
  for (const requireComplete of [false, true]) {
    const decision = sdk.shouldAnswer(complete, { requireComplete });
    assert.equal(decision.answer, true);
    assert.equal(decision.complete, true);
    assert.deepEqual(decision.missing_parts, []);
    const unmeasured = sdk.shouldAnswer(page(rows), { requireComplete });
    assert.equal(unmeasured.answer, true);
    assert.equal(unmeasured.complete, null);
  }
});

test("server 1.4.61's answer_coverage and 1.4.54's facet coverage are both read", () => {
  const r1461 = page([ROWAN], [part("alias of Rowan", "supported", ["mem_rowan"]), part("alias of Rowen", "missing")]);
  delete r1461.answer_coverage.parts[1].beyond_limit;
  assert.equal(r1461.coverage_status, "not_applicable");
  const decision = sdk.shouldAnswer(r1461);
  assert.equal(decision.complete, false);
  assert.deepEqual(decision.missing_parts, [{ asks: "alias of Rowen", status: "missing", beyond_limit: false }]);
  assert.equal(sdk.shouldAnswer(r1461, { requireComplete: true }).answer, false);

  const r1454 = page([ROWAN], null, "incomplete");
  r1454.facet_evidence = [
    { facet_index: 0, query: "alias of Rowan", required: true, satisfied: true, candidate_satisfied: true },
    { facet_index: 1, query: "alias of Rowen", required: true, satisfied: false, candidate_satisfied: true },
    { facet_index: 2, query: "an optional detail", required: false, satisfied: false },
  ];
  const legacy = sdk.shouldAnswer(r1454);
  assert.equal(legacy.complete, false);
  assert.deepEqual(legacy.missing_parts, [{ asks: "alias of Rowen", status: "missing", beyond_limit: true }]);
  assert.equal(sdk.shouldAnswer(r1454, { requireComplete: true }).action, sdk.RAISE_LIMIT);
});

test("requireComplete never changes a decline", () => {
  for (const status of ["conflicting", "superseded", "unverified", "indexing", "no_relevant_memory", "unavailable"]) {
    const response = { ...aliasesLimit1(), answer_status: status };
    const plain = sdk.shouldAnswer(response);
    const strict = sdk.shouldAnswer(response, { requireComplete: true });
    assert.equal(plain.answer, false, status);
    assert.deepEqual([strict.reason, strict.action], [plain.reason, plain.action], status);
  }
});

function randomResponse(rng) {
  const pool = [0, 1, 2, 3, 4, 5].map((i) => row(`m${i}`, i + 1));
  const rows = pool.filter(() => rng.random() < 0.5).slice(0, 4);
  for (const r of rows) {
    if (rng.random() < 0.2) {
      Object.assign(r, {
        low_confidence: true,
        low_confidence_reason: "closest_match_not_an_answer",
        evidence_role: "candidate",
      });
    }
  }
  const parts = Array.from({ length: rng.int(0, 4) }, (_, n) =>
    part(
      `part ${n}`,
      rng.choice(["supported", "missing", "not_set"]),
      rows.length ? [rng.choice(rows).memory_id] : [],
      rng.random() < 0.3,
    ),
  );
  const response = page(
    rows,
    rng.random() < 0.8 ? parts : null,
    rng.choice(["complete", "incomplete", "not_applicable", null]),
    { answer_status: rng.choice(["answerable", "answerable", "unverified", "superseded"]) },
  );
  if (rng.random() < 0.2) delete response.answer_coverage;
  return response;
}

function stripCoverage(response) {
  const out = structuredClone(response);
  delete out.answer_coverage;
  delete out.facet_evidence;
  out.coverage_status = "not_applicable";
  return out;
}

test("property: requireComplete only ever takes partial answers away", () => {
  const rng = mulberry32(20261206);
  const fields = ["answer", "reason", "action", "memories", "context", "held_memories", "held_context"];
  let partial = 0;
  let declined = 0;
  for (let n = 0; n < 500; n += 1) {
    const response = randomResponse(rng);
    const history = rng.random() < 0.2;
    const base = sdk.shouldAnswer(stripCoverage(response), { history });
    const plain = sdk.shouldAnswer(response, { history });
    const strict = sdk.shouldAnswer(response, { history, requireComplete: true });
    for (const field of fields) assert.deepEqual(plain[field], base[field], `${n} ${field}`);
    assert.ok(plain.missing_parts.length === 0 || plain.complete === false, `${n}`);
    assert.equal(strict.complete, plain.complete, `${n}`);
    assert.deepEqual(strict.missing_parts, plain.missing_parts, `${n}`);
    if (strict.answer) {
      assert.ok(plain.answer && plain.complete !== false, `${n}`);
      assert.deepEqual(strict.memories, plain.memories, `${n}`);
    } else if (plain.answer) {
      assert.equal(plain.complete, false, `${n}`);
      assert.equal(strict.reason, sdk.PARTIAL_ANSWER, `${n}`);
      const cut = plain.missing_parts.some((p) => p.beyond_limit);
      assert.equal(strict.action, cut ? sdk.RAISE_LIMIT : "say_unknown", `${n}`);
      declined += 1;
    } else {
      assert.deepEqual([strict.reason, strict.action], [plain.reason, plain.action], `${n}`);
    }
    if (plain.answer && plain.complete === false) {
      partial += 1;
      const context = sdk.answerContext(response, plain);
      for (const p of plain.missing_parts) assert.ok(context.includes(p.asks || "(a part of the question)"), `${n}`);
    }
  }
  assert.ok(partial >= 50, `partial answers seen: ${partial}`);
  assert.equal(declined, partial);
});

test("request names only the held memories asked for", () => {
  const held = new sdk.KnownMemories({ m1: '"v1"', m2: '"v2"', m3: '"v3"' }, { limit: 2 });
  assert.deepEqual(held.request(), [
    { memory_id: "m2", etag: '"v2"' },
    { memory_id: "m3", etag: '"v3"' },
  ]);
  assert.deepEqual(held.request(["m1", "m9"]), [{ memory_id: "m1", etag: '"v1"' }]);
  assert.deepEqual(held.request(new Set(["m1", "m2", "m3"])), held.request());
  assert.deepEqual(held.request([]), []);
  assert.deepEqual(sdk.knownMemoriesPayload(held.request(["m3"])), [{ memory_id: "m3", etag: '"v3"' }]);
  assert.throws(() => held.request("m1"));
});

test("a held row the model never read is rendered from its copy when it becomes evidence", () => {
  const held = new sdk.KnownMemories();
  held.update({
    results: [
      row("mem_cap", 1, "Amber's approved spending cap is $810.", {
        etag: '"v1"',
        known_status: "new",
        low_confidence: true,
        low_confidence_reason: "related_context",
        evidence_role: "candidate",
      }),
    ],
  });
  const later = page([]);
  later.known_unchanged = [
    { memory_id: "mem_cap", rank: 1, score: 0.9, evidence_role: "answer", low_confidence: false, low_confidence_reason: null },
  ];
  later.evidence_ids = ["mem_cap"];
  const decision = sdk.shouldAnswer(later);
  assert.equal(decision.answer, true);
  assert.deepEqual(decision.held_memories.map((e) => e.memory_id), ["mem_cap"]);
  assert.match(sdk.answerContext(later, decision, { known: held }), /\$810/);
  assert.doesNotMatch(sdk.answerContext(later, decision), /\$810/);
});

test("property: targeted requests are a subset in recency order", () => {
  const rng = mulberry32(1806);
  for (let n = 0; n < 300; n += 1) {
    const ids = Array.from({ length: rng.int(0, 12) }, (_, i) => `m${i}`);
    const held = new sdk.KnownMemories(undefined, { limit: rng.int(1, 8) });
    const shuffled = [...ids];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = rng.int(0, i);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    for (const id of shuffled) held.add(id, `"${id}"`);
    const wanted = new Set([...ids, "x1", "x2"].filter(() => rng.random() < 0.5));
    const got = held.request(wanted).map((e) => e.memory_id);
    const order = held.ids().filter((id) => wanted.has(id));
    assert.deepEqual(got, order.slice(Math.max(0, order.length - held.limit)), `${n}`);
  }
});
