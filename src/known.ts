/**
 * Search without being sent again what you already hold.
 *
 * `POST /v1/search` takes `known_memories`: the memories the caller already
 * holds, each with the version it holds (the memory's ETag; every memory row of
 * a search that sends the field carries it in `etag`). The page is decided
 * exactly as without the field. Then the rows held at the version shown leave
 * `results` for `known_unchanged` (id, rank, score, evidence role: your copy is
 * the content), the rows returned say `known_status` (`new`, `changed`: replace
 * your copy, or `same`: a history row you hold), and held memories that are no
 * longer current are listed in `known_outdated`. `answer_status`,
 * `evidence_ids` and the rest still count the held rows as evidence.
 *
 * ```typescript
 * const held = new KnownMemories();
 * for (const step of task) {
 *   const response = await client.searchWithProof({ query: step.question, known_memories: held });
 *   held.update(response); // new and changed rows in, outdated ones out
 *   const decision = shouldAnswer(response);
 *   if (decision.answer) prompt = answerContext(response, decision, { known: held });
 * }
 * ```
 *
 * Send an empty set (`known_memories: []` or a new `KnownMemories()`) on the
 * first search to receive each row's `etag`. Servers that do not apply the
 * field return every row as before, without `etag`; `update` then keeps
 * nothing.
 */

import type { KnownMemory } from "./types";

/** The most memories one search may list as held (the server refuses more). */
export const KNOWN_MEMORIES_MAX = 500;

type Row = Record<string, any>;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;

/**
 * A row the server shows as current (the rows it takes off a page when held):
 * not ended, replaced or otherwise history.
 */
function isCurrent(row: Row): boolean {
  return (
    row.is_current !== false &&
    (row.revision_status === undefined ||
      row.revision_status === null ||
      row.revision_status === "current")
  );
}

const clone = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

/**
 * The memories you hold, each at the version (ETag) you hold, with your copy
 * of each: pass it as `known_memories` to `search` / `searchWithProof` and call
 * `update` with every response.
 *
 * `request()` sends at most `limit` entries (500, the server's maximum), the
 * most recently returned or confirmed first to be kept; the others stay here
 * and a search returns them in full if they are on its page.
 */
export class KnownMemories {
  readonly limit: number;
  // memory_id -> [etag, your copy]; insertion order is recency.
  private held = new Map<string, [string, Row | undefined]>();

  constructor(
    entries?: Iterable<KnownMemory> | Record<string, string>,
    options: { limit?: number } = {},
  ) {
    const limit = options.limit ?? KNOWN_MEMORIES_MAX;
    if (!Number.isInteger(limit) || limit < 1 || limit > KNOWN_MEMORIES_MAX) {
      throw new Error(`limit must be between 1 and ${KNOWN_MEMORIES_MAX}`);
    }
    this.limit = limit;
    if (entries === undefined || entries === null) return;
    if (typeof (entries as any)[Symbol.iterator] === "function") {
      for (const entry of entries as Iterable<KnownMemory>) {
        this.add(entry?.memory_id, entry?.etag);
      }
    } else {
      for (const [memoryId, etag] of Object.entries(entries)) this.add(memoryId, etag);
    }
  }

  /**
   * Hold `memoryId` at `etag` (e.g. a `GET /v1/memories/{id}` response's ETag
   * header), with your copy of it when you have one.
   */
  add(memoryId: string, etag: string, row?: object): void {
    const id = text(memoryId);
    const version = text(etag);
    if (id === null || version === null) {
      throw new Error("memory_id and etag must be non-empty strings");
    }
    this.held.delete(id);
    this.held.set(id, [version, row === undefined ? undefined : clone(row as Row)]);
  }

  /** Stop holding `memoryId`; true when it was held. */
  delete(memoryId: string): boolean {
    return this.held.delete(memoryId);
  }

  has(memoryId: string): boolean {
    return this.held.has(memoryId);
  }

  /** The version held of `memoryId`, or undefined. */
  etag(memoryId: string): string | undefined {
    return this.held.get(memoryId)?.[0];
  }

  /**
   * Your copy of `memoryId` (the search row it was returned in), or undefined
   * when it is not held or was added without one.
   */
  get(memoryId: string): Row | undefined {
    return clone(this.held.get(memoryId)?.[1]);
  }

  get size(): number {
    return this.held.size;
  }

  /** The memory ids held, least recently returned or confirmed first. */
  ids(): string[] {
    return [...this.held.keys()];
  }

  private touch(memoryId: string): void {
    const entry = this.held.get(memoryId);
    if (entry === undefined) return;
    this.held.delete(memoryId);
    this.held.set(memoryId, entry);
  }

  /**
   * Apply a search response: hold every current memory row returned at the
   * `etag` it shows (`new` and `changed` rows replace what you held), keep the
   * rows in `known_unchanged` (still current at the version you hold), and
   * stop holding each memory in `known_outdated` and each held memory returned
   * as history (a history row is always returned in full, so it is never held).
   *
   * Returns the memories dropped, each mapped to the current memory its line of
   * versions ends in (`current_memory_id`: itself when it was edited and is
   * still current), or null when there is none or the response does not say.
   * Read those with `GET /v1/memories/{id}` if you need them before a search
   * returns them. Rows without an `etag` (document passages, or a server that
   * did not apply `known_memories`) are not held.
   */
  update(response: object | null | undefined): Record<string, string | null> {
    const dropped: Record<string, string | null> = {};
    if (typeof response !== "object" || response === null) return dropped;
    const data = response as Row;
    for (const row of Array.isArray(data.results) ? data.results : []) {
      if (typeof row !== "object" || row === null) continue;
      const id = text(row.memory_id ?? row.id);
      const etag = text(row.etag);
      if (id === null || etag === null) continue;
      if (isCurrent(row)) {
        this.add(id, etag, row);
      } else if (this.held.has(id)) {
        // Returned as history: what you hold is no longer current. A history
        // row is always returned in full, so it is not held.
        this.held.delete(id);
        dropped[id] = null;
      }
    }
    for (const entry of Array.isArray(data.known_unchanged) ? data.known_unchanged : []) {
      const id = text(entry?.memory_id);
      if (id !== null) this.touch(id);
    }
    for (const entry of Array.isArray(data.known_outdated) ? data.known_outdated : []) {
      const id = text(entry?.memory_id);
      if (id === null) continue;
      this.held.delete(id);
      dropped[id] = text(entry.current_memory_id);
    }
    return dropped;
  }

  /**
   * The `known_memories` list to send: the `limit` most recently returned or
   * confirmed memories, each with the version held.
   *
   * `memoryIds` selects which held memories to name (targeted selection):
   * typically the ones whose text your model already has in this conversation,
   * so the search returns every other row in full. Ids you do not hold are
   * skipped; the most recent `limit` are kept.
   */
  request(memoryIds?: Iterable<string>): KnownMemory[] {
    if (typeof memoryIds === "string") {
      throw new Error("memoryIds must be a collection of ids, not one string");
    }
    const wanted = memoryIds === undefined || memoryIds === null ? null : new Set(memoryIds);
    const entries = [...this.held.entries()].filter(
      ([memory_id]) => wanted === null || wanted.has(memory_id),
    );
    return entries
      .slice(Math.max(0, entries.length - this.limit))
      .map(([memory_id, [etag]]) => ({ memory_id, etag }));
  }
}

/**
 * The wire form of `known_memories`: a `KnownMemories` (or anything with
 * `request()`) or `{ memory_id, etag }` entries. Throws for an entry without
 * both strings, an id listed twice or more than 500 entries (the server
 * refuses each).
 */
export function knownMemoriesPayload(
  known: readonly KnownMemory[] | { request(): KnownMemory[] },
): KnownMemory[] {
  const entries: unknown =
    !Array.isArray(known) && typeof (known as any)?.request === "function"
      ? (known as { request(): KnownMemory[] }).request()
      : known;
  if (!Array.isArray(entries)) {
    throw new Error("known_memories must be a list of { memory_id, etag }");
  }
  const seen = new Set<string>();
  const payload: KnownMemory[] = [];
  for (const entry of entries) {
    const id = text(entry?.memory_id);
    const etag = text(entry?.etag);
    if (id === null || etag === null) {
      throw new Error("each known_memories entry must have memory_id and etag strings");
    }
    if (seen.has(id)) {
      throw new Error(`known_memories lists ${JSON.stringify(id)} more than once`);
    }
    seen.add(id);
    payload.push({ memory_id: id, etag });
  }
  if (payload.length > KNOWN_MEMORIES_MAX) {
    throw new Error(`known_memories may list at most ${KNOWN_MEMORIES_MAX} memories`);
  }
  return payload;
}
