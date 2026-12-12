// Request fields only the memory engine reads: sent when given, and a request
// without them is byte for byte what it was. fixtures/wire-2.10.4.json holds what
// release 2.10.4 sends for every call in CALLS (recorded
// there, by `node tests/engine-fields.test.mjs record`).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { MemoryClient } from "../dist/index.mjs";

const FIXTURE = new URL("./fixtures/wire-2.10.4.json", import.meta.url);

const policy_key = "ops:v1";
const candidates = [{ action_key: "restart" }, { action_key: "wait" }];
const context = { service: "ledger" };
const context_schema = { version: "v1", fields: { service: { values: ["ledger", "billing"] } } };
const actions = { restart: { target: "ledger", description: "restart it" } };
const scope = { collection_id: "collection", user_id: "customer" };
const digest = "a".repeat(64);
const advisor = async () => ({
  chosen_action_key: "wait", action_probability: 0.75,
  behavior_probabilities: { restart: 0.25, wait: 0.75 },
});
const execution = { attempt_id: "a-1", status: "completed", actual_action_key: "wait", arguments_digest: digest };

// name: [object on the client, arguments]. The method is the name before ":";
// a new field goes into the last argument.
const CALLS = {
  "decide:least": ["proofloop", { policy_key, candidates }],
  "decide:most": ["proofloop", {
    policy_key, candidates, proof_context: { token: "proof" }, idempotency_key: "d-1",
    context, mode: "auto", metadata: { n: 1 }, ...scope,
  }],
  "registerVerifier": ["proofloop", {
    policy_key, api_key_id: "key", source_system: "ci", metric_keys: ["ok"], ...scope,
  }],
  "createEpisode": ["proofloop", { policy_key, verifier_id: "v", idempotency_key: "e", ...scope }],
  "recordExecution": ["proofloop", "d/1", execution],
  "recordOutcome:least": ["proofloop", "d", { reward: 1 }],
  "recordOutcome:most": ["proofloop", "d", {
    observations: [{ metric_key: "ok", value: 1 }], success: true, idempotency_key: "o",
    expected_outcome_revision: 0,
  }],
  "confirmCapture": ["proofloop", "d", {
    observation_id: "o", idempotency_key: "k", success: false, confirmed: true,
    source_system: "desk", ...scope,
  }],
  "assessExperience": ["proofloop", { candidate: { lesson: "x" }, context, ...scope }],
  "experienceContext:least": ["proofloop", {
    memory_collection_id: "lessons", policy_key, references: [], context,
  }],
  "experienceContext:most": ["proofloop", {
    memory_collection_id: "lessons", policy_key, references: [], context,
    evidence_collection_id: "facts", user_id: "customer", agent_id: "memory-agent", run_id: "run",
  }],
  "defineMetric": ["proofloop", {
    policy_key, metric_key: "ok", name: "OK", min_value: 0, max_value: 1, weight: 2, ...scope,
  }],
  "registerContextSchema": ["proofloop", policy_key, { context_schema, ...scope }],
  "contextSchema:least": ["proofloop", policy_key, {}],
  "contextSchema:most": ["proofloop", policy_key, scope],
  "setupPolicy:least": ["proofloop", policy_key, { context_schema, actions }],
  "setupPolicy:most": ["proofloop", policy_key, {
    context_schema, actions, configuration: { strategy: "posterior_sampling" },
    value_objective: { success_value: 1, max_cost: 1, cost_unit: "usd" },
    ...scope,
  }],
  "learningReport:least": ["proofloop", policy_key, {}],
  "learningReport:most": ["proofloop", policy_key, { days: 30, ...scope }],
  "decideWithAdvice:advisor": ["proofloop", {
    policy_key, candidates, context, idempotency_key: "d-1", advisor, view: "compact",
    remaining_decisions: 3, ...scope,
  }],
  "configurePolicy": ["proofloop", policy_key, {
    configuration: { actions }, expected_revision: 2, ...scope,
  }],
  "policyConfiguration:least": ["proofloop", policy_key, {}],
  "policyConfiguration:most": ["proofloop", policy_key, scope],
  "policyAdvice:least": ["proofloop", policy_key, {}],
  "policyAdvice:most": ["proofloop", policy_key, {
    context, remaining_decisions: 3, view: "compact", ...scope,
  }],
  "actionAdvice": ["proofloop", "restart the ledger", {
    policy_key, action_key: "restart", context, ...scope,
  }],
  "listMetrics:least": ["proofloop", {}],
  "listMetrics:most": ["proofloop", { policy_key, ...scope }],
  "policyInsights:least": ["proofloop", policy_key, {}],
  "policyInsights:most": ["proofloop", policy_key, {
    action_keys: ["restart", "wait"], context, ...scope,
  }],
  "evaluatePolicy:least": ["proofloop", policy_key, {}],
  "evaluatePolicy:most": ["proofloop", policy_key, { limit: 50, ...scope }],
  "register": ["experiences", {
    memory_collection_id: "lessons", user_id: "customer", agent_id: "memory-agent", policy_key,
    worker_key_id: "key", config: { model: "m" },
  }],
  "search": ["searchResource", { query: "q" }],
  "search:client": ["", { query: "q" }],
  "searchWithProof:least": ["searchResource", { query: "q" }],
  "searchWithProof:most": ["", {
    query: "q", ...scope, agent_id: "agent", run_id: "run", limit: 3, fast: true, threshold: 0.2,
    filters: { a: 1 }, include_profile: true, include_superseded: true,
    include_low_confidence: true, known_memories: [],
  }],
};
const BATCHES = {
  "decideBatch": ["proofloop", [{ policy_key, candidates, idempotency_key: "d-1", proof_context: "proof" }]],
  "recordOutcomesBatch": ["proofloop", [{ decision_id: "d", idempotency_key: "o", outcome: { reward: 1 } }], "full"],
};

const agent = { agent_id: "agent-a" };
const ran = { executed_action_key: "wait", override_reason: "the ledger was locked" };
const rules = { respect_rules_and_corrections: true };
const lessons = { evidence_agent_id: "agent-a" };
const talk = { include_conversations: true };
const NEW = {
  decide: { ...agent, ...rules },
  "decideWithAdvice:advisor": agent,
  registerVerifier: agent, createEpisode: agent, assessExperience: agent, confirmCapture: agent,
  defineMetric: agent, registerContextSchema: agent, contextSchema: agent, setupPolicy: agent,
  learningReport: agent, configurePolicy: agent, policyConfiguration: agent, policyAdvice: agent,
  listMetrics: agent, policyInsights: agent, evaluatePolicy: agent,
  recordOutcome: { ...ran, note: "cleared the cache, no change; the token had expired" }, recordExecution: ran,
  experienceContext: lessons, register: lessons,
  search: talk, searchWithProof: talk,
};
const added = (name) => NEW[name] ?? NEW[name.split(":")[0]] ?? {};

/** Every request `name` sends: [method, URL, body]. */
async function sent(name, extra, call = { ...CALLS, ...BATCHES }[name]) {
  const out = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    out.push([options.method, url, options.body ?? null]);
    return new Response('{"results":[]}', { headers: { "Content-Type": "application/json" } });
  };
  try {
    const client = new MemoryClient({ apiKey: "k" });
    const [owner, ...args] = call;
    const target = owner ? client[owner] : client;
    if (extra) args.push({ ...args.pop(), ...extra });
    await target[name.split(":")[0]](...args);
  } finally {
    globalThis.fetch = before;
  }
  return out;
}

/** The request's fields: its JSON body, or its query parameters. */
function fieldsOf([method, url, body]) {
  return method === "GET" ? Object.fromEntries(new URL(url).searchParams) : JSON.parse(body);
}

if (process.argv[2] === "record") {
  const out = {};
  for (const name of [...Object.keys(CALLS), ...Object.keys(BATCHES)]) out[name] = await sent(name);
  writeFileSync(FIXTURE, JSON.stringify(out, null, 1) + "\n");
  process.exit(0);
}

test("a request without the new fields is byte for byte the previous release's", async () => {
  const released = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const names = [...Object.keys(CALLS), ...Object.keys(BATCHES)];
  assert.deepEqual(Object.keys(released).sort(), [...names].sort());
  for (const name of names) {
    assert.deepEqual(await sent(name), released[name], name);
    if (CALLS[name]) { // given as undefined is not given
      const nothing = Object.fromEntries(Object.keys(added(name)).map((key) => [key, undefined]));
      assert.deepEqual(await sent(name, nothing), released[name], name);
    }
  }
});

test("each new field is sent and changes nothing else", async () => {
  for (const name of Object.keys(CALLS)) {
    const all = added(name);
    const one = Object.entries(all).map(([key, value]) => ({ [key]: value }));
    for (const given of one.length > 1 ? [...one, all] : one) {
      const before = await sent(name);
      const after = await sent(name, given);
      assert.equal(after.length, before.length, name);
      for (const [i, now] of after.entries()) {
        const fields = fieldsOf(now);
        for (const [key, value] of Object.entries(given)) {
          assert.deepEqual(fields[key], value, `${name} ${key}`);
          delete fields[key];
        }
        assert.equal(JSON.stringify(fields), JSON.stringify(fieldsOf(before[i])), name);
        assert.equal(now[1].split("?")[0], before[i][1].split("?")[0], name);
      }
    }
  }
});

test("a batch sends each item's new fields", async () => {
  const decision = { policy_key, candidates, idempotency_key: "d-1", ...agent, ...rules };
  const items = [decision, { ...decision, agent_id: "agent-b" }];
  const [[, , decisions]] = await sent("decideBatch", undefined, ["proofloop", items]);
  assert.deepEqual(JSON.parse(decisions).items, items);
  const report = [{ decision_id: "d", idempotency_key: "o", outcome: { ...ran } }];
  const [[, , outcomes]] = await sent("recordOutcomesBatch", undefined, ["proofloop", report]);
  assert.deepEqual(JSON.parse(outcomes).items, report);
});

test("an environment change is reported and listed", async () => {
  const path = "https://api.hebbrix.com/v1/learning/policies/a%2Fb%3Ac/environment-change";
  for (const more of [{}, { context, idempotency_key: "e-1", ...scope, ...agent }]) {
    const params = { reason: "new release", ...more };
    assert.deepEqual(
      await sent("reportEnvironmentChange", undefined, ["proofloop", "a/b:c", params]),
      [["POST", path, JSON.stringify(params)]],
    );
  }
  assert.deepEqual(
    (await sent("environmentChanges", undefined, ["proofloop", "a/b:c"])).map(([m, url]) => [m, url.split("?")[0]]),
    [["GET", path + "s"]],
  );
  const [listed] = await sent("environmentChanges", undefined,
    ["proofloop", "a/b:c", { limit: 5, ...scope, ...agent }]);
  assert.deepEqual(fieldsOf(listed), { limit: "5", ...scope, ...agent });
});

test("past decisions are taught, counted and taken out, and what was learned is read", async () => {
  const path = "https://api.hebbrix.com/v1/learning/policies/a%2Fb%3Ac/";
  const decisions = [{ id: "t-1", action_key: "wait", context, success: true, decided_at: "2026-11-02T09:30:00Z" }];
  for (const where of [undefined, { ...scope, ...agent }]) {
    const args = where ? [where] : [];
    assert.deepEqual(
      await sent("addPastDecisions", undefined, ["proofloop", "a/b:c", decisions, ...args]),
      [["POST", path + "past-decisions", JSON.stringify({ decisions, ...where })]],
    );
    for (const [method, http, end] of [
      ["pastDecisions", "GET", "past-decisions"], ["deletePastDecisions", "DELETE", "past-decisions"],
      ["policyLessons", "GET", "lessons"], ["policyTextKinds", "GET", "text-kinds"],
    ]) {
      const [call, ...more] = await sent(method, undefined, ["proofloop", "a/b:c", ...args]);
      assert.equal(more.length, 0);
      assert.deepEqual([call[0], call[1].split("?")[0]], [http, path + end]);
      const query = Object.fromEntries(new URL(call[1]).searchParams);
      assert.deepEqual(query, where ?? {});
    }
  }
});

test("a reply is sent to be read as the decision's outcome", async () => {
  const path = "https://api.hebbrix.com/v1/learning/decisions/d%2F1/replies";
  for (const more of [{}, { observed_at: "2026-12-12T09:00:00Z", idempotency_key: "r-1" }]) {
    assert.deepEqual(
      await sent("readReply", undefined, ["proofloop", "d/1", "That fixed it, thanks!", more]),
      [["POST", path, JSON.stringify({ text: "That fixed it, thanks!", ...more })]],
    );
  }
});

test("the action that ran can stand for the action of an execution", async () => {
  const { actual_action_key: _, ...rest } = execution;
  const claim = { ...rest, ...ran };
  const [[, , body]] = await sent("recordExecution", undefined, ["proofloop", "d", claim]);
  assert.deepEqual(JSON.parse(body), claim);
});

test("an agent the API would refuse is refused before anything is sent", async () => {
  for (const agent_id of ["a".repeat(256), 7]) {
    await assert.rejects(sent("decideWithAdvice:advisor", { agent_id }), /agent_id/);
  }
});
