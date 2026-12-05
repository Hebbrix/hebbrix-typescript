// Seeded search responses for the known_memories tests (known-memories.test.mjs):
// responses without the field, of any shape, biased toward answerable pages,
// and what an SDK returns for each. Kept apart from the test so the outputs of
// 2.10.2 could be recorded from the same generator
// (fixtures/search-envelopes-2.10.2.json).
import { createHash } from "node:crypto";

export const SEED = 20261206;
export const ENVELOPES = 400;
export const OPTIONS = [{}, { history: true }, { requireReady: true }, { history: true, requireReady: true }];
export const STUB_FIELDS = [
  "memory_id", "rank", "score", "evidence_role", "low_confidence", "low_confidence_reason",
];
const ABSENT = Symbol("absent");
const ANSWER_STATUSES = [
  "answerable", "conflicting", "superseded", "unverified", "indexing", "no_relevant_memory", "unavailable",
];

export function mulberry32(seed) {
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
  const row = { memory_id: memoryId, content: `memory ${index}`, rank: index + 1, score: 0.5 };
  put(row, "id", rng.choice([...Array(17).fill(memoryId), ABSENT, ABSENT, "other"]));
  const flag = rng.choice([true, true, false, false, false, ABSENT, null, "true"]);
  put(row, "low_confidence", flag);
  if (flag === true) {
    row.low_confidence_reason = rng.choice([
      "closest_match_not_an_answer", "claim_grounding_unverified", "superseded_version",
    ]);
  }
  const revision = rng.choice(["current", "current", "current", "superseded", "historical", "conflicting", ABSENT]);
  put(row, "revision_status", revision);
  put(row, "is_current", rng.choice([revision === "current", true, false, ABSENT]));
  put(row, "evidence_role", rng.choice(["answer", "related", "applicable_rule", ABSENT]));
  return row;
}

/** A response of any shape, without known_memories. */
export function randomEnvelope(rng) {
  const rows = Array.from({ length: rng.int(0, 5) }, (_, index) => randomRow(rng, index));
  if (rows.length && rng.random() < 0.05) rows.push(rng.choice(["not a row", { content: "no id" }]));
  const rowIds = rows.filter((row) => typeof row === "object" && "memory_id" in row).map((row) => row.memory_id);
  const shape = rng.choice(["answerable", "answerable", "answerable", "closest", "superseded", "free"]);
  let evidenceIds;
  let fields;
  if (shape === "closest") {
    for (const row of rows) {
      if (typeof row === "object" && rng.random() < 0.9) row.low_confidence = true;
    }
    evidenceIds = rng.random() < 0.85 ? [] : rowIds.slice(0, 1);
    fields = {
      answer_status: "no_relevant_memory", no_match: true, abstain_recommended: true,
      confidence_reason: "closest_match_not_an_answer",
      grounding: { status: "closest_match", answerability: "unanswerable" },
    };
  } else if (shape === "answerable" || shape === "superseded") {
    evidenceIds = rows
      .filter((row) => typeof row === "object" && "memory_id" in row)
      .filter((row) => (row.low_confidence !== true || rng.random() < 0.5) && rng.random() < 0.95)
      .map((row) => row.memory_id);
    if (rng.random() < 0.1) evidenceIds.push("elsewhere");
    fields = {
      answer_status: shape, no_match: false, abstain_recommended: shape === "superseded",
      confidence_reason: shape === "answerable" ? "calibrated_match" : null,
      grounding: { status: "soft_candidate", answerability: "answerable" },
    };
  } else {
    evidenceIds = rowIds.filter(() => rng.random() < 0.6);
    if (rng.random() < 0.2) evidenceIds.push("elsewhere");
    fields = {
      answer_status: rng.choice([...ANSWER_STATUSES, "future_status"]),
      no_match: rng.choice([false, false, true, "true"]),
      abstain_recommended: rng.choice([false, true]),
      confidence_reason: rng.choice([null, "authorization_not_verifiable", "soft_claim_candidate"]),
      grounding: rng.choice([
        { status: "supported", answerability: "answerable" },
        { status: "supported", answerability: "context_only" },
      ]),
    };
  }
  const envelope = {
    results: rows,
    total: rows.length,
    query_confidence: rng.choice([0, 0.3, 0.49, 0.75, 0.9, 0.99, 0.99, 1.5]),
    evidence_ids: evidenceIds,
    safety_contract_version: rng.random() < 0.95 ? "search-safety-v1" : "future",
    ...fields,
  };
  put(envelope, "decision_abstained", rng.choice([false, false, true, ABSENT]));
  put(envelope, "degraded", rng.choice([false, true, ABSENT, ABSENT]));
  put(envelope, "indexing", rng.choice([
    { status: "ready", answer_risk: "none" }, { status: "incomplete", answer_risk: "may_change" }, ABSENT,
  ]));
  if (rng.random() < 0.05) delete envelope[rng.choice(["no_match", "grounding", "evidence_ids"])];
  if (rng.random() < 0.12) {
    envelope.sources = envelope.results;
    delete envelope.results;
    delete envelope.total;
    envelope.answer = rng.choice([null, "An answer."]);
  }
  return envelope;
}

const LEGACY_DECISION = ["answer", "reason", "action", "memories", "context", "cited_context"];

/** What an SDK returns for a response: the checked envelope, every decision (in
 * the fields 2.10.2's AnswerDecision has) and its answerContext. */
export function outputs(sdk, envelope) {
  const rowsKey = "sources" in envelope ? "sources" : "results";
  const checked = sdk.enforceSearchSafety(structuredClone(envelope), rowsKey);
  const decisions = [];
  for (const options of OPTIONS) {
    for (const source of [checked, envelope]) {
      const decision = sdk.shouldAnswer(structuredClone(source), options);
      decisions.push(Object.fromEntries(LEGACY_DECISION.map((field) => [field, decision[field]])));
      decisions.push(sdk.answerContext(structuredClone(source), decision));
    }
  }
  return { checked, decisions };
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

export function digest(sdk, envelope) {
  const { checked, decisions } = outputs(sdk, envelope);
  return createHash("sha256").update(stable([checked, decisions])).digest("hex").slice(0, 16);
}
