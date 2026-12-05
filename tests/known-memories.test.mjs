// Searches that say which memories the caller already holds (server 1.4.61, HX-18).
//
// POST /v1/search takes `known_memories: [{ memory_id, etag }]`. The page is
// decided exactly as without it; then the rows held at the version shown leave
// `results` for `known_unchanged` (id, rank, score, evidence_role,
// low_confidence, low_confidence_reason), returned rows carry `etag` and
// `known_status` (new, changed, same), and held memories no longer current are
// listed in `known_outdated`. `answer_status`, `no_match`, `evidence_ids` and
// `total` still count the held rows.
//
// SDK 2.10.2 read a page whose every row is held (`results` empty, `no_match`
// false) as `no_evidence_rows` and turned it into a no-match. The rule now:
// `results` + `known_unchanged` is the page, and every envelope rule applies to
// the whole page. A response without the field is handled exactly as 2.10.2
// handled it (seeded differential against 2.10.2's recorded outputs below).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import * as sdk from "../dist/index.mjs";
import {
  digest,
  ENVELOPES,
  mulberry32,
  OPTIONS,
  outputs,
  randomEnvelope,
  SEED,
  STUB_FIELDS,
} from "./fixtures/known-envelopes.mjs";

const {
  answerContext,
  enforceSearchSafety,
  KNOWN_MEMORIES_MAX,
  KnownMemories,
  knownMemoriesPayload,
  MemoryClient,
  shouldAnswer,
  usableMemories,
} = sdk;

function row(memoryId, rank = 1, fields = {}) {
  // A memory row as a search sending known_memories returns it (synthetic).
  return {
    memory_id: memoryId,
    id: memoryId,
    content: `memory ${memoryId}`,
    score: 0.9,
    rank,
    low_confidence: false,
    low_confidence_reason: null,
    evidence_role: "answer",
    revision_status: "current",
    is_current: true,
    etag: `"v1-${memoryId}"`,
    known_status: "new",
    ...fields,
  };
}

function stub(memoryId, rank = 1, fields = {}) {
  const full = row(memoryId, rank, fields);
  return Object.fromEntries(STUB_FIELDS.map((key) => [key, full[key]]));
}

const CANDIDATE = {
  low_confidence: true,
  low_confidence_reason: "closest_match_not_an_answer",
  evidence_role: "related",
};

function page(results, held = [], outdated = [], evidenceIds = undefined, fields = {}) {
  const every = [...results, ...held];
  const evidence =
    evidenceIds ?? every.filter((r) => r.low_confidence !== true).map((r) => r.memory_id);
  return {
    query: "Which carrier ships order 5531?",
    results,
    known_unchanged: held,
    known_outdated: outdated,
    total: every.length,
    search_type: "hybrid",
    answer_status: "answerable",
    answer_finality: "final",
    no_match: false,
    abstain_recommended: false,
    confidence_reason: "calibrated_match",
    query_confidence: 0.97,
    grounding: { status: "soft_candidate", answerability: "answerable" },
    indexing: { status: "ready", answer_risk: "none" },
    evidence_ids: evidence,
    evidence_claims: evidence.map((id) => ({ memory_id: id, claim_text: null })),
    safety_contract_version: "search-safety-v1",
    ...fields,
  };
}

function noMatchPage(results = [], held = [], fields = {}) {
  return page(results, held, [], [], {
    answer_status: "no_relevant_memory",
    answer_finality: "none",
    no_match: true,
    abstain_recommended: true,
    confidence_reason: "closest_match_not_an_answer",
    query_confidence: 0,
    grounding: { status: "closest_match", answerability: "unanswerable" },
    ...fields,
  });
}

const ids = (rows) => rows.map((r) => r.memory_id);

function recordingClient(response) {
  const client = new MemoryClient({ apiKey: "test", baseUrl: "https://example.test" });
  const calls = [];
  client.post = async (path, body) => {
    calls.push({ path, body });
    return structuredClone(response);
  };
  return { client, calls };
}

// ------------------------------------------------------------ the request

test("known_memories is absent from the request unless given", async () => {
  const { client, calls } = recordingClient(page([row("a")]));
  await client.searchWithProof({ query: "q", user_id: "u" });
  await client.search({ query: "q", user_id: "u" });
  for (const call of calls) {
    assert.equal(call.path, "/v1/search");
    assert.equal("known_memories" in call.body, false);
  }
  // Byte for byte the body 2.10.2 sent.
  assert.equal(
    JSON.stringify(calls[0].body),
    JSON.stringify({
      query: "q",
      user_id: "u",
      limit: 10,
      search_type: "hybrid",
      filters: {},
      include_low_confidence: false,
      group_by_source: true,
      debug: false,
      view: "compact",
    }),
  );
});

test("known_memories is sent by every search entry point", async () => {
  const held = new KnownMemories([{ memory_id: "a", etag: '"v1-a"' }]);
  const wire = [{ memory_id: "a", etag: '"v1-a"' }];
  const { client, calls } = recordingClient(page([], [stub("a")]));
  const envelope = await client.searchWithProof({ query: "q", known_memories: held });
  assert.deepEqual(calls.at(-1).body.known_memories, wire);
  assert.deepEqual(envelope.known_unchanged, [stub("a")]);
  assert.deepEqual(await client.search({ query: "q", known_memories: wire }), []);
  assert.deepEqual(calls.at(-1).body.known_memories, wire);
  // An empty set is sent: it asks for each row's etag.
  await client.searchWithProof({ query: "q", known_memories: [] });
  assert.deepEqual(calls.at(-1).body.known_memories, []);
});

test("a known_memories list the server refuses is refused before sending", async () => {
  const bad = [
    [{ memory_id: "a" }],
    [{ memory_id: "", etag: '"x"' }],
    [{ memory_id: "a", etag: '"x"' }, { memory_id: "a", etag: '"y"' }],
    Array.from({ length: KNOWN_MEMORIES_MAX + 1 }, (_, i) => ({ memory_id: `m${i}`, etag: '"x"' })),
    ["a"],
    "a",
  ];
  for (const known of bad) {
    const { client, calls } = recordingClient(page([row("a")]));
    await assert.rejects(client.searchWithProof({ query: "q", known_memories: known }));
    assert.equal(calls.length, 0);
  }
  assert.deepEqual(knownMemoriesPayload([{ memory_id: "a", etag: '"x"', extra: 1 }]), [
    { memory_id: "a", etag: '"x"' },
  ]);
});

// ------------------------------------------------------------ the response

test("the new fields reach the caller unchanged", () => {
  const outdated = [{ memory_id: "z", status: "superseded", replaced_by: "y", current_memory_id: "y" }];
  const envelope = enforceSearchSafety(page([row("a", 1, { known_status: "changed" })], [stub("b", 2)], outdated));
  assert.equal(envelope.sdk_safety_reason, undefined);
  assert.equal(envelope.results[0].etag, '"v1-a"');
  assert.equal(envelope.results[0].known_status, "changed");
  assert.deepEqual(envelope.known_unchanged, [stub("b", 2)]);
  assert.deepEqual(envelope.known_outdated, outdated);
  assert.equal(envelope.total, 2);
});

test("a page whose every row is held is an answer, not a no-match", () => {
  const envelope = enforceSearchSafety(page([], [stub("a")]));
  assert.equal(envelope.sdk_safety_reason, undefined); // 2.10.2: no_evidence_rows
  assert.equal(envelope.no_match, false);
  assert.deepEqual(envelope.evidence_ids, ["a"]);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.answer, true);
  assert.equal(decision.reason, "answerable");
  assert.equal(decision.action, "answer");
  assert.deepEqual(decision.memories, []);
  assert.deepEqual(decision.held_memories, [stub("a")]);
  assert.deepEqual(usableMemories(envelope), []); // the rows returned; the held are yours
  for (const options of [{ history: true }, { requireReady: true }]) {
    assert.deepEqual(shouldAnswer(envelope, options).held_memories, [stub("a")]);
  }
});

test("held and returned rows answer together, in page order", () => {
  const envelope = enforceSearchSafety(
    page(
      [row("b", 2, { known_status: "changed" }), row("c", 3, CANDIDATE)],
      [stub("a", 1), { ...stub("d", 4), low_confidence: true, evidence_role: "related" }],
    ),
  );
  assert.equal(envelope.sdk_safety_reason, undefined);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.answer, true);
  assert.deepEqual(ids(decision.memories), ["b"]);
  assert.deepEqual(ids(decision.held_memories), ["a"]);
  assert.deepEqual(ids(decision.context), ["c"]);
  assert.deepEqual(ids(decision.held_context), ["d"]);

  const held = new KnownMemories();
  held.add("a", '"v1-a"', row("a", 1, { content: "Order 5531 ships with Carrier A." }));
  const text = answerContext(envelope, decision, { known: held });
  assert.ok(text.indexOf("Order 5531 ships with Carrier A.") < text.indexOf("memory b"));
  assert.ok(text.startsWith("Memories to answer from (current, supported for this message):\n[1]"));
  const without = answerContext(envelope, decision);
  assert.ok(without.includes("[1] (memory a: you already hold it; its text is in your copy)"));
  assert.ok(without.includes("[2]") && without.includes("memory b"));
  // A Map of copies works as well.
  const map = new Map([["a", row("a", 1, { content: "From a Map." })]]);
  assert.ok(answerContext(envelope, decision, { known: map }).includes("From a Map."));
});

test("a held copy is rendered with this page's judgement", () => {
  const held = new KnownMemories();
  held.add("a", '"v1-a"', row("a", 7, {
    low_confidence: true,
    evidence_role: "related",
    grounding: { status: "soft_candidate" },
    metadata: { grounding: { status: "soft_candidate" }, memory_type: "fact" },
  }));
  const text = answerContext(enforceSearchSafety(page([], [stub("a", 1)])), undefined, { known: held });
  assert.ok(text.includes("fact"));
  assert.ok(!text.includes("soft_candidate"));
  assert.ok(text.includes("memory a"));
});

test("outdated memories are listed and the held set drops them", () => {
  const held = new KnownMemories({ a: '"v1-a"', b: '"v1-b"', c: '"v1-c"' });
  const outdated = [
    { memory_id: "b", status: "superseded", replaced_by: "b2", current_memory_id: "b3" },
    { memory_id: "c", status: "deleted", replaced_by: null, current_memory_id: null },
  ];
  const envelope = enforceSearchSafety(page([row("e")], [stub("a", 2)], outdated));
  assert.deepEqual(envelope.known_outdated, outdated);
  assert.equal(shouldAnswer(envelope).answer, true);
  assert.deepEqual(held.update(envelope), { b: "b3", c: null });
  assert.deepEqual(held.ids(), ["e", "a"]); // e returned new, then a confirmed
  assert.equal(held.etag("e"), '"v1-e"');
  assert.equal(held.get("e").content, "memory e");
});

test("a page the held rows do not explain still fails closed", () => {
  const cases = [
    // evidence_ids name only a memory on neither list: nothing on the page.
    [page([], [], [], ["x"]), "no_evidence_rows"],
    // a held evidence row must be bound, as a returned one must.
    [page([row("a")], [stub("b", 2)], [], ["a"]), "rows_not_bound_to_evidence_ids"],
    // held evidence beside no_match is a contradiction.
    [{ ...noMatchPage([], [stub("a")]), evidence_ids: ["a"] }, "no_match_contains_evidence"],
    [noMatchPage([], [stub("a")]), "rows_not_bound_to_evidence_ids"],
    [page([], [{ rank: 1 }], [], []), "invalid_known_unchanged"],
    [page([], [stub("a"), stub("a")], [], ["a"]), "duplicate_known_unchanged"],
    [page([row("a")], [stub("a")], [], ["a"]), "duplicate_known_unchanged"],
    [{ ...page([], [stub("a")]), known_unchanged: stub("a") }, "invalid_known_unchanged"],
    [page([row("a")], [], [{ status: "deleted" }]), "invalid_known_outdated"],
    [{ ...page([row("a")]), known_outdated: { a: "deleted" } }, "invalid_known_outdated"],
  ];
  for (const [response, reason] of cases) {
    const envelope = enforceSearchSafety(response);
    assert.equal(envelope.sdk_safety_reason, reason);
    assert.deepEqual(envelope.results, []);
    assert.deepEqual(envelope.known_unchanged, []);
    assert.deepEqual(envelope.known_outdated, []);
    assert.equal(envelope.total, 0);
    assert.equal(envelope.no_match, true);
    assert.deepEqual(envelope.evidence_ids, []);
    const decision = shouldAnswer(envelope);
    assert.equal(decision.answer, false);
    assert.equal(decision.reason, "malformed_response");
    assert.deepEqual(decision.held_memories, []);
    assert.deepEqual(decision.held_context, []);
  }
});

test("unknown evidence ids beside held candidates never answer", () => {
  const heldCandidate = { ...stub("a"), ...CANDIDATE };
  const decision = shouldAnswer(enforceSearchSafety(page([], [heldCandidate], [], ["x"])));
  assert.equal(decision.answer, false);
  assert.equal(decision.reason, "no_usable_memories");
  assert.deepEqual(decision.held_context, [heldCandidate]);
});

test("held closest matches beside no_match stay context", () => {
  const heldCandidate = { ...stub("a"), ...CANDIDATE };
  const returned = row("b", 2, CANDIDATE);
  const envelope = enforceSearchSafety(noMatchPage([returned], [heldCandidate]));
  assert.equal(envelope.sdk_safety_reason, undefined);
  assert.deepEqual(envelope.results, [returned]);
  assert.deepEqual(envelope.known_unchanged, [heldCandidate]);
  assert.equal(envelope.total, 2);
  const decision = shouldAnswer(envelope);
  assert.equal(decision.action, "say_unknown");
  assert.equal(decision.reason, "no_relevant_memory");
  assert.deepEqual(decision.held_memories, []);
  assert.deepEqual(decision.held_context, [heldCandidate]);
});

test("a history row held at its version is never current evidence", () => {
  const past = row("old", 2, {
    known_status: "same",
    revision_status: "superseded",
    is_current: false,
    low_confidence: true,
    low_confidence_reason: "superseded_version",
    evidence_role: "related",
  });
  const envelope = enforceSearchSafety(page([past], [stub("a")]));
  const decision = shouldAnswer(envelope);
  assert.deepEqual(ids(decision.memories), []);
  assert.deepEqual(ids(decision.held_memories), ["a"]);
  assert.deepEqual(ids(shouldAnswer(envelope, { history: true }).memories), ["old"]);
  // A same row that claims to be current contradicts itself: not evidence.
  const liar = shouldAnswer(enforceSearchSafety(page([row("liar", 2, { known_status: "same" })])));
  assert.equal(liar.answer, false);
  assert.equal(liar.reason, "no_usable_memories");
  assert.equal(shouldAnswer(page([row("x", 1, { known_status: "future" })])).reason, "no_usable_memories");
});

test("held rules on an unverified page are context", () => {
  const rule = { ...stub("r"), low_confidence: true, evidence_role: "applicable_rule" };
  const decision = shouldAnswer(enforceSearchSafety(page([], [rule], [], ["r"], {
    answer_status: "unverified",
    abstain_recommended: true,
    confidence_reason: "soft_claim_candidate",
  })));
  assert.equal(decision.reason, "applicable_rule");
  assert.equal(decision.action, "use_as_context");
  assert.deepEqual(decision.held_context, [rule]);
});

test("a null or absent field is the page as before", () => {
  const base = page([row("a")]);
  delete base.known_unchanged;
  delete base.known_outdated;
  for (const variant of [{}, { known_unchanged: null, known_outdated: null }]) {
    const envelope = enforceSearchSafety({ ...base, ...variant });
    assert.equal(envelope.sdk_safety_reason, undefined);
    assert.equal(envelope.known_unchanged ?? null, null);
    const decision = shouldAnswer(envelope);
    assert.equal(decision.answer, true);
    assert.deepEqual(decision.held_memories, []);
    assert.deepEqual(decision.held_context, []);
  }
  // Reason never takes known_memories: its sources are checked as before.
  const { results, ...rest } = base;
  const reason = { ...rest, sources: results, known_unchanged: "ignored" };
  assert.equal(enforceSearchSafety(reason, "sources").sdk_safety_reason, undefined);
});

test("rows without etag (older servers) are not held", () => {
  const held = new KnownMemories();
  const { etag: _etag, known_status: _status, ...plain } = row("a");
  const response = page([plain]);
  delete response.known_unchanged;
  delete response.known_outdated;
  assert.deepEqual(held.update(enforceSearchSafety(response)), {});
  assert.equal(held.size, 0);
  assert.deepEqual(held.request(), []);
});

// ------------------------------------------------------------ KnownMemories

test("KnownMemories tracks versions and recency", () => {
  const held = new KnownMemories([{ memory_id: "a", etag: '"1"' }, { memory_id: "b", etag: '"1"' }]);
  assert.deepEqual(held.request(), [{ memory_id: "a", etag: '"1"' }, { memory_id: "b", etag: '"1"' }]);
  assert.ok(held.has("a") && held.size === 2 && held.get("a") === undefined);
  held.update(page([row("a", 1, { etag: '"2"', known_status: "changed" })], [stub("b", 2)]));
  assert.equal(held.etag("a"), '"2"');
  assert.equal(held.get("a").content, "memory a");
  assert.deepEqual(held.ids(), ["a", "b"]);
  const past = row("a", 1, { etag: '"3"', known_status: "changed", revision_status: "superseded", is_current: false });
  assert.deepEqual(held.update(page([past, row("n")])), { a: null });
  assert.ok(!held.has("a") && held.etag("n") === '"v1-n"');
  held.update(page([row("p", 1, { revision_status: "historical" })]));
  assert.ok(!held.has("p"));
  held.update(page([row("doc", 1, { etag: null })]));
  assert.ok(!held.has("doc"));
  assert.equal(held.delete("n"), true);
  assert.deepEqual(held.ids(), ["b"]);
  held.add("c", '"1"', { content: "x" });
  held.get("c").content = "changed";
  assert.equal(held.get("c").content, "x");
});

test("KnownMemories sends the most recent within its limit", () => {
  const held = new KnownMemories(undefined, { limit: 3 });
  for (let i = 0; i < 5; i += 1) held.add(`m${i}`, `"${i}"`);
  held.update(page([], [stub("m0")]));
  assert.deepEqual(held.request().map((e) => e.memory_id), ["m3", "m4", "m0"]);
  assert.equal(held.size, 5);
  for (const limit of [0, KNOWN_MEMORIES_MAX + 1, 1.5]) {
    assert.throws(() => new KnownMemories(undefined, { limit }));
  }
  assert.throws(() => held.add("x", ""));
  assert.deepEqual(held.update(null), {});
  assert.deepEqual(held.update({ results: "x" }), {});
});

// ------------------------------------------- properties: seeded, both shapes

test("without the field every output is 2.10.2's", () => {
  // Digests of 2.10.2's outputs (enforceSearchSafety, shouldAnswer and
  // answerContext, 4 option sets, on the checked and the raw response) for the
  // same seeded responses, recorded by running 2.10.2 (git d46bde955) on this
  // generator.
  const recorded = JSON.parse(
    readFileSync(new URL("./fixtures/search-envelopes-2.10.2.json", import.meta.url), "utf8"),
  );
  assert.equal(recorded.seed, SEED);
  assert.equal(recorded.digests.length, ENVELOPES);
  const rng = mulberry32(SEED);
  const changed = [];
  for (let index = 0; index < ENVELOPES; index += 1) {
    const envelope = randomEnvelope(rng);
    if (digest(sdk, envelope) !== recorded.digests[index]) changed.push(index);
    const { checked } = outputs(sdk, envelope);
    assert.equal("known_unchanged" in checked || "known_outdated" in checked, false);
    for (const options of OPTIONS) {
      const decision = shouldAnswer(checked, options);
      assert.deepEqual(decision.held_memories, []);
      assert.deepEqual(decision.held_context, []);
    }
  }
  assert.deepEqual(changed, []);
});

function split(rng, envelope) {
  // The same page from a server that applied known_memories: some current rows
  // held at the version shown (taken off), the others returned with etag and
  // known_status, and some outdated memories off the page.
  const rows = envelope.results;
  const holdable = rows.filter(
    (r) =>
      typeof r === "object" && typeof r.memory_id === "string" &&
      (r.id ?? r.memory_id) === r.memory_id &&
      r.revision_status === "current" && r.is_current !== false,
  );
  const held = holdable.filter(() => rng.random() < 0.6);
  const returned = rows
    .filter((r) => !held.includes(r))
    .map((r) => {
      if (typeof r !== "object") return r;
      const current = r.revision_status === "current" && r.is_current !== false;
      return {
        ...r,
        etag: `"${rng.random()}"`,
        known_status: rng.choice(current ? ["new", "changed"] : ["new", "changed", "same"]),
      };
    });
  return {
    ...envelope,
    results: returned,
    known_unchanged: held.map((h) => Object.fromEntries(STUB_FIELDS.map((k) => [k, h[k] ?? null]))),
    known_outdated: Array.from({ length: rng.int(0, 2) }, (_, i) => ({
      memory_id: `gone${i}`,
      status: rng.choice(["changed", "ended", "superseded", "deleted"]),
      replaced_by: null,
      current_memory_id: null,
    })),
  };
}

const pageIds = (rows, held = []) => [...rows, ...held].map((r) => String(r.memory_id)).sort();

test("property: a page decides the same whichever of its rows are held", () => {
  const rng = mulberry32(SEED + 1);
  const seen = { allHeldAnswers: 0, mixedAnswers: 0, failedClosed: 0, heldContext: 0 };
  for (let index = 0; index < ENVELOPES; index += 1) {
    const whole = randomEnvelope(rng);
    if (!("results" in whole)) continue;
    const parts = split(rng, whole);
    const a = enforceSearchSafety(structuredClone(whole));
    const b = enforceSearchSafety(structuredClone(parts));
    const failed = (e) => Boolean(e.sdk_safety_reason) && e.sdk_safety_reason !== "degraded_evidence_preserved";
    assert.equal(failed(a), failed(b), JSON.stringify({ whole, parts }));
    if (failed(a)) seen.failedClosed += 1;
    for (const key of ["no_match", "abstain_recommended", "evidence_ids", "query_confidence", "total"]) {
      assert.deepEqual(a[key], b[key], key);
    }
    assert.deepEqual(pageIds(a.results), pageIds(b.results, b.known_unchanged));
    for (const options of OPTIONS) {
      for (const [x, y] of [[a, b], [whole, parts]]) {
        const one = shouldAnswer(structuredClone(x), options);
        const two = shouldAnswer(structuredClone(y), options);
        assert.deepEqual([one.answer, one.reason, one.action], [two.answer, two.reason, two.action]);
        assert.deepEqual(pageIds(one.memories), pageIds(two.memories, two.held_memories));
        assert.deepEqual(pageIds(one.context), pageIds(two.context, two.held_context));
        if (two.answer && two.held_memories.length && !two.memories.length) seen.allHeldAnswers += 1;
        else if (two.answer && two.held_memories.length) seen.mixedAnswers += 1;
        if (two.held_context.length) seen.heldContext += 1;
      }
    }
  }
  assert.ok(seen.allHeldAnswers >= 30, JSON.stringify(seen));
  assert.ok(seen.mixedAnswers >= 30, JSON.stringify(seen));
  assert.ok(seen.failedClosed >= 30, JSON.stringify(seen));
  assert.ok(seen.heldContext >= 30, JSON.stringify(seen));
});
