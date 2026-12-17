import test from "node:test";
import assert from "node:assert/strict";
import {
  runProtectedRequest,
  isReplayable,
  ApiClientError,
} from "../lib/protectedRequest.ts";

// A simple resolver matching the real contract: only root-relative /api paths
// are allowed; everything else is rejected before any fetch.
function resolveUrl(path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
    return null;
  }
  if (path !== "/api" && !path.startsWith("/api/")) return null;
  return `https://api.example.test${path}`;
}

// ---------------------------------------------------------------------------
// A controllable auth + network harness. `tokens` holds the live session; the
// test mutates it to simulate rotations and account switches. `send` returns
// queued responses so we can defer and stage 401s precisely.
// ---------------------------------------------------------------------------

function makeHarness({ initial, rotations = [] }) {
  const state = { ...initial };
  let refreshCount = 0;
  let signOutCount = 0;

  const auth = {
    async getAccessToken(options = {}) {
      if (!state.sessionId) return null;
      if (options.forSession && options.forSession.sessionId !== state.sessionId) {
        // A caller bound to a session that is no longer live gets nothing.
        return null;
      }
      if (options.force) {
        // Reuse a newer same-session pair if one already exists, else rotate.
        if (
          options.forSession &&
          state.revision > options.forSession.revision
        ) {
          return state.token;
        }
        const next = rotations.shift();
        if (!next) return state.token;
        refreshCount += 1;
        state.token = next.token;
        state.revision += 1;
        return state.token;
      }
      return state.token;
    },
    peekToken() {
      if (!state.sessionId) return null;
      return {
        token: state.token,
        sessionId: state.sessionId,
        revision: state.revision,
      };
    },
    ownsActiveSession(handle) {
      return !!handle && handle.sessionId === state.sessionId;
    },
    async signOut() {
      signOutCount += 1;
      state.sessionId = null;
      state.token = null;
    },
  };

  return {
    auth,
    state,
    stats: () => ({ refreshCount, signOutCount }),
  };
}

// Build a send() that replies from a queue of statuses, recording each token
// it was called with. A function entry runs as a side effect (e.g. account
// switch) and resolves to the status it returns.
function makeSend(queue) {
  const sentTokens = [];
  const send = async (_url, token) => {
    sentTokens.push(token);
    const next = queue.shift();
    const status = typeof next === "function" ? await next() : next;
    return new Response(null, { status });
  };
  return { send, sentTokens };
}

// Assemble the deps bundle runProtectedRequest expects.
function deps(auth, send) {
  return { auth, resolveUrl, send };
}

test("replay policy: reads are replayable, writes are not", () => {
  assert.equal(isReplayable({}), true); // defaults to GET
  assert.equal(isReplayable({ method: "get" }), true);
  assert.equal(isReplayable({ method: "HEAD" }), true);
  assert.equal(isReplayable({ method: "POST" }), false);
  assert.equal(isReplayable({ method: "put" }), false);
  assert.equal(isReplayable({ method: "DELETE" }), false);
  assert.equal(isReplayable({ method: "PATCH" }), false);
});

test("a deferred 401 on a read triggers exactly one same-session rotation and retry", async () => {
  const h = makeHarness({
    initial: { sessionId: "sess-A", token: "t0", revision: 0 },
    rotations: [{ token: "t1" }],
  });
  const { send, sentTokens } = makeSend([401, 200]);

  const res = await runProtectedRequest(deps(h.auth, send), "/api/projects");

  assert.equal(res.status, 200);
  assert.deepEqual(sentTokens, ["t0", "t1"], "retried once with the rotated token");
  assert.equal(h.stats().refreshCount, 1, "exactly one rotation");
  assert.equal(h.stats().signOutCount, 0);
});

test("a second 401 after the retry stops and signs out, no further retry", async () => {
  const h = makeHarness({
    initial: { sessionId: "sess-A", token: "t0", revision: 0 },
    rotations: [{ token: "t1" }],
  });
  const { send, sentTokens } = makeSend([401, 401]);

  const res = await runProtectedRequest(deps(h.auth, send), "/api/projects");

  assert.equal(res.status, 401);
  assert.deepEqual(sentTokens, ["t0", "t1"], "at most one retry");
  assert.equal(h.stats().refreshCount, 1);
  assert.equal(h.stats().signOutCount, 1, "stale session signed out once");
});

test("a late 401 after an account switch causes no retry and no sign-out of the new session", async () => {
  const h = makeHarness({
    initial: { sessionId: "sess-A", token: "t0", revision: 0 },
    rotations: [{ token: "should-not-be-used" }],
  });
  // The first response arrives as a 401, but between send and handling, the
  // user switched accounts (a peer tab signed in as someone else).
  const { send, sentTokens } = makeSend([
    async () => {
      h.state.sessionId = "sess-B";
      h.state.token = "b0";
      h.state.revision = 0;
      return 401;
    },
  ]);

  const res = await runProtectedRequest(deps(h.auth, send), "/api/projects");

  assert.equal(res.status, 401, "the stale 401 is surfaced as-is");
  assert.deepEqual(sentTokens, ["t0"], "no retry under the new session");
  assert.equal(h.stats().refreshCount, 0, "no refresh for the dead session");
  assert.equal(h.stats().signOutCount, 0, "the new session is left intact");
  assert.equal(h.state.sessionId, "sess-B", "new session still live");
});

test("a write is sent once by default and never replayed on a 401", async () => {
  const h = makeHarness({
    initial: { sessionId: "sess-A", token: "t0", revision: 0 },
    rotations: [{ token: "t1" }],
  });
  const { send, sentTokens } = makeSend([401, 200]);

  const res = await runProtectedRequest(deps(h.auth, send), "/api/projects", {
    method: "POST",
    body: JSON.stringify({ name: "x" }),
  });

  assert.equal(res.status, 401, "the 401 is returned to the caller unretried");
  assert.deepEqual(sentTokens, ["t0"], "the write was sent exactly once");
  assert.equal(h.stats().refreshCount, 0);
  assert.equal(h.stats().signOutCount, 0, "a write 401 does not force sign-out");
});

test("staggered reads share one rotation instead of each refreshing", async () => {
  // Two requests captured token t0. The first 401 rotates to t1; the second,
  // seeing a newer same-session pair already exists, reuses it without a second
  // exchange.
  const h = makeHarness({
    initial: { sessionId: "sess-A", token: "t0", revision: 0 },
    rotations: [{ token: "t1" }, { token: "t2-should-not-happen" }],
  });

  const first = makeSend([401, 200]);
  const r1 = await runProtectedRequest(deps(h.auth, first.send), "/api/a");
  assert.equal(r1.status, 200);

  // The second request now peeks the already-rotated token and sends t1; if it
  // still 401s it reuses the current pair rather than exchanging again.
  const second = makeSend([200]);
  const r2 = await runProtectedRequest(deps(h.auth, second.send), "/api/b");
  assert.equal(r2.status, 200);

  assert.equal(h.stats().refreshCount, 1, "only one rotation across both reads");
  assert.deepEqual(first.sentTokens, ["t0", "t1"]);
  assert.deepEqual(second.sentTokens, ["t1"]);
});

test("a protected call with no session is refused before any fetch", async () => {
  const h = makeHarness({ initial: { sessionId: null, token: null, revision: 0 } });
  const { send, sentTokens } = makeSend([200]);
  await assert.rejects(
    () => runProtectedRequest(deps(h.auth, send), "/api/projects"),
    ApiClientError,
  );
  assert.deepEqual(sentTokens, [], "fetch never ran");
});

test("a destination outside the configured API is rejected before any fetch", async () => {
  const h = makeHarness({
    initial: { sessionId: "sess-A", token: "t0", revision: 0 },
  });
  const { send, sentTokens } = makeSend([200]);
  await assert.rejects(
    () => runProtectedRequest(deps(h.auth, send), "https://evil.test/api/x"),
    ApiClientError,
  );
  await assert.rejects(
    () => runProtectedRequest(deps(h.auth, send), "/not-api/x"),
    ApiClientError,
  );
  assert.deepEqual(sentTokens, []);
});
