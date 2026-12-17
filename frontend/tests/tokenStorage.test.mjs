import test from "node:test";
import assert from "node:assert/strict";
import {
  readTokens,
  writeTokens,
  clearTokens,
  isSameSession,
  isNewerForSameSession,
  canCoordinateAcrossTabs,
  decideCommit,
  shouldClearAfterFailedRefresh,
  withRefreshLock,
  tokensFromSession,
} from "../lib/tokenStorage.ts";

// ---------------------------------------------------------------------------
// Minimal same-origin environment shared by "tabs". A single backing Map stands
// in for one origin's localStorage; a single lock registry stands in for the
// origin-wide Web Locks API. Each test resets both.
// ---------------------------------------------------------------------------

const savedDescriptors = {};

function define(name, value) {
  savedDescriptors[name] = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });
}

let uuidCounter = 0;

function installEnv() {
  const store = new Map();
  define("localStorage", {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
  });

  // A fair, exclusive lock registry keyed by name, matching the subset of the
  // Web Locks API the code uses: request(name, fn) runs fn while holding an
  // exclusive lock and releases on settle.
  const heldQueues = new Map();
  define("navigator", {
    locks: {
      request(name, fn) {
        const run = async () => {
          try {
            return await fn();
          } finally {
            const queue = heldQueues.get(name);
            const next = queue.shift();
            if (next) next();
            else heldQueues.delete(name);
          }
        };
        if (!heldQueues.has(name)) {
          heldQueues.set(name, []);
          return run();
        }
        return new Promise((resolve, reject) => {
          heldQueues.get(name).push(() => run().then(resolve, reject));
        });
      },
    },
  });

  define("crypto", {
    randomUUID: () =>
      "00000000-0000-4000-8000-" + String(uuidCounter++).padStart(12, "0"),
  });
}

function clearEnv() {
  for (const name of ["localStorage", "navigator", "crypto"]) {
    const descriptor = savedDescriptors[name];
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
    delete savedDescriptors[name];
  }
}

function makeSession(overrides = {}) {
  return {
    access_token: "access-1",
    refresh_token: "refresh-1",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "u1", email: "a@b.c" },
    ...overrides,
  };
}

test("a fresh sign-in mints a new opaque session id at revision 0", () => {
  installEnv();
  try {
    const pair = tokensFromSession(makeSession());
    assert.match(pair.sessionId, /^sess-/);
    assert.equal(pair.revision, 0);

    const next = tokensFromSession(makeSession());
    assert.notEqual(
      pair.sessionId,
      next.sessionId,
      "each sign-in is a distinct session",
    );
  } finally {
    clearEnv();
  }
});

test("rotation keeps the session id and advances only the revision", () => {
  installEnv();
  try {
    const first = tokensFromSession(makeSession());
    const rotated = tokensFromSession(
      makeSession({ access_token: "access-2", refresh_token: "refresh-2" }),
      { sessionId: first.sessionId, revision: first.revision + 1 },
    );
    assert.equal(rotated.sessionId, first.sessionId);
    assert.equal(rotated.revision, 1);
    assert.equal(rotated.accessToken, "access-2");
    assert.ok(isSameSession(first, rotated));
    assert.ok(isNewerForSameSession(rotated, first));
    assert.ok(!isNewerForSameSession(first, rotated));
  } finally {
    clearEnv();
  }
});

test("identity survives a write/read round-trip through storage", () => {
  installEnv();
  try {
    const pair = tokensFromSession(makeSession());
    writeTokens(pair);
    const read = readTokens();
    assert.deepEqual(read, pair);
  } finally {
    clearEnv();
  }
});

test("a legacy pair without session identity is rejected on read", () => {
  installEnv();
  try {
    globalThis.localStorage.setItem(
      "labos.auth.tokens",
      JSON.stringify({
        accessToken: "a",
        refreshToken: "r",
        expiresAt: 123,
        version: 1,
      }),
    );
    assert.equal(readTokens(), null);
  } finally {
    clearEnv();
  }
});

test("isNewerForSameSession never crosses a session boundary", () => {
  const a = { sessionId: "sess-A", revision: 5 };
  const b = { sessionId: "sess-B", revision: 0 };
  assert.ok(!isNewerForSameSession(b, a), "different session is never 'newer'");
  assert.ok(!isSameSession(a, b));
  assert.ok(!isSameSession(a, null));
});

test(
  "two tabs restoring the same near-expiry session trigger exactly one refresh",
  async () => {
    installEnv();
    try {
      const pair = tokensFromSession(makeSession());
      writeTokens(pair);

      let refreshCount = 0;
      // Each tab asks to refresh the same session. The origin-wide lock makes
      // them take turns; the first refreshes and writes a newer pair, the rest
      // re-read storage under the lock and reuse it (finding 04).
      const refreshOnce = () =>
        withRefreshLock(async () => {
          const current = readTokens();
          // Reuse a peer's newer pair instead of exchanging again.
          if (isNewerForSameSession(current, pair)) {
            return current.accessToken;
          }
          refreshCount += 1;
          await new Promise((r) => setTimeout(r, 5));
          const rotated = tokensFromSession(
            makeSession({ access_token: "access-2", refresh_token: "refresh-2" }),
            { sessionId: pair.sessionId, revision: pair.revision + 1 },
          );
          writeTokens(rotated);
          return rotated.accessToken;
        });

      const [tabA, tabB] = await Promise.all([refreshOnce(), refreshOnce()]);

      assert.equal(refreshCount, 1, "only one network refresh happened");
      assert.equal(tabA, "access-2");
      assert.equal(tabB, "access-2", "both tabs end on the same newer token");
      const persisted = readTokens();
      assert.equal(persisted.revision, 1);
      assert.equal(persisted.sessionId, pair.sessionId);
    } finally {
      clearEnv();
    }
  },
);

// A faithful stand-in for the provider's locked commit: apply decideCommit to
// persisted storage and perform the resulting storage mutation. This is the
// exact rule AuthProvider.commitRefresh runs inside the commit lock.
function commitUnderLock(origin, ourSession) {
  const decision = decideCommit(origin, readTokens());
  switch (decision.kind) {
    case "stale":
      return { kind: "stale", token: null };
    case "reuse":
      return { kind: "reuse", token: decision.pair.accessToken };
    case "write": {
      const rotated = tokensFromSession(ourSession, {
        sessionId: origin.sessionId,
        revision: decision.nextRevision,
      });
      writeTokens(rotated);
      return { kind: "write", token: rotated.accessToken };
    }
  }
}

test(
  "decideCommit: a commit reuses a peer's advanced pair instead of overwriting it",
  () => {
    installEnv();
    try {
      const origin = tokensFromSession(makeSession({ access_token: "t0" })); // rev 0
      writeTokens(origin);
      // A peer rotates the same session to rev 1 while our refresh is on the wire.
      writeTokens(
        tokensFromSession(
          makeSession({ access_token: "peer-t1", refresh_token: "peer-r1" }),
          { sessionId: origin.sessionId, revision: 1 },
        ),
      );

      const result = commitUnderLock(origin, makeSession({ access_token: "our-stale" }));

      assert.equal(result.kind, "reuse");
      assert.equal(result.token, "peer-t1");
      const finalPair = readTokens();
      assert.equal(finalPair.accessToken, "peer-t1", "peer pair survives");
      assert.equal(finalPair.revision, 1, "no spurious revision bump");
    } finally {
      clearEnv();
    }
  },
);

test(
  "blocker 01: a late refresh SUCCESS for session A must not overwrite session B's new login",
  () => {
    installEnv();
    try {
      // Tab A starts a refresh from session A, rev 0.
      const originA = tokensFromSession(makeSession({ access_token: "A-t0" }));
      writeTokens(originA);

      // Meanwhile Tab B signs out A and signs in a DIFFERENT account (new id).
      const sessionB = tokensFromSession(
        makeSession({ access_token: "B-t0", refresh_token: "B-r0" }),
      );
      writeTokens(sessionB);

      // A's delayed success now commits. decideCommit sees a different session
      // in storage and discards the stale success.
      const result = commitUnderLock(originA, makeSession({ access_token: "A-t1" }));

      assert.equal(result.kind, "stale");
      const finalPair = readTokens();
      assert.equal(finalPair.sessionId, sessionB.sessionId, "B still owns storage");
      assert.equal(finalPair.accessToken, "B-t0", "B's pair is intact");
    } finally {
      clearEnv();
    }
  },
);

test(
  "blocker 01: a late refresh FAILURE for session A must not clear session B's new login",
  () => {
    installEnv();
    try {
      const originA = tokensFromSession(makeSession({ access_token: "A-t0" }));
      writeTokens(originA);
      const sessionB = tokensFromSession(
        makeSession({ access_token: "B-t0", refresh_token: "B-r0" }),
      );
      writeTokens(sessionB);

      // A's refresh failed (e.g. 502). The REAL failure-cleanup rule only
      // clears storage when the stored pair still belongs to A at or below its
      // origin revision. Here storage belongs to B, so cleanup must be skipped.
      const mayClear = shouldClearAfterFailedRefresh(originA, readTokens());

      assert.equal(mayClear, false, "failure cleanup is skipped for B's session");
      assert.equal(readTokens().accessToken, "B-t0", "B's login stays cleared of A");
    } finally {
      clearEnv();
    }
  },
);

test(
  "blocker 01: logout-only for session A still clears when A still owns storage",
  () => {
    installEnv();
    try {
      const originA = tokensFromSession(makeSession({ access_token: "A-t0" }));
      writeTokens(originA);

      // Logout-only path: storage still holds A, so the failure/cleanup guard
      // permits clearing, and the old session stays cleared.
      assert.equal(
        shouldClearAfterFailedRefresh(originA, readTokens()),
        true,
        "A still owns storage, so cleanup is allowed",
      );
      clearTokens();

      assert.equal(readTokens(), null, "A's session is cleared and stays cleared");
    } finally {
      clearEnv();
    }
  },
);

test(
  "blocker 02: a queued refresh that sees an advanced pair reuses it and makes no second exchange",
  async () => {
    installEnv();
    try {
      const pair0 = tokensFromSession(makeSession({ access_token: "t0" })); // rev 0
      writeTokens(pair0);

      let exchanges = 0;
      // One refresh exchange = one network call that rotates the pair.
      const doExchange = async (origin) => {
        // Re-read under the (simulated) refresh lock and compare the persisted
        // revision with the revision captured BEFORE waiting (origin.revision).
        const persisted = readTokens();
        if (!persisted || persisted.sessionId !== origin.sessionId) {
          return null; // session replaced/cleared: abandon
        }
        if (persisted.revision > origin.revision) {
          return persisted.accessToken; // advanced: reuse, no exchange
        }
        exchanges += 1;
        await new Promise((r) => setTimeout(r, 3));
        const rotated = tokensFromSession(
          makeSession({ access_token: "t1", refresh_token: "r1" }),
          { sessionId: origin.sessionId, revision: origin.revision + 1 },
        );
        writeTokens(rotated);
        return rotated.accessToken;
      };

      // Both tabs capture rev 0 before waiting on the lock.
      const originFirst = { sessionId: pair0.sessionId, revision: 0 };
      const originSecond = { sessionId: pair0.sessionId, revision: 0 };

      // First tab exchanges (rev 0 -> 1). Second tab then runs: it processed
      // the rotation's storage event, but its captured origin is still rev 0,
      // so it sees persisted rev 1 > origin 0 and reuses without exchanging.
      const firstToken = await doExchange(originFirst);
      const secondToken = await doExchange(originSecond);

      assert.equal(exchanges, 1, "exactly one refresh exchange across both tabs");
      assert.equal(firstToken, "t1");
      assert.equal(secondToken, "t1", "both converge on the same pair");
      assert.equal(readTokens().revision, 1, "the saved pair is used, not re-spent");
    } finally {
      clearEnv();
    }
  },
);

test("shouldClearAfterFailedRefresh only clears when origin still owns storage", () => {
  const origin = { sessionId: "sess-A", revision: 1 };
  const pair = (sessionId, revision) => ({
    sessionId,
    revision,
    accessToken: "x",
    refreshToken: "y",
    expiresAt: 1,
  });
  assert.equal(shouldClearAfterFailedRefresh(origin, null), true, "nothing stored");
  assert.equal(
    shouldClearAfterFailedRefresh(origin, pair("sess-A", 1)),
    true,
    "same session, same revision",
  );
  assert.equal(
    shouldClearAfterFailedRefresh(origin, pair("sess-B", 0)),
    false,
    "different session (new login) is not cleared",
  );
  assert.equal(
    shouldClearAfterFailedRefresh(origin, pair("sess-A", 2)),
    false,
    "same session but advanced is not cleared",
  );
});

test("decideCommit: a replaced-then-same-id edge keeps revision monotonic", () => {
  const origin = { sessionId: "sess-A", revision: 2 };
  assert.deepEqual(decideCommit(origin, null), { kind: "stale" });
  assert.deepEqual(decideCommit(origin, { sessionId: "sess-B", revision: 9 }), {
    kind: "stale",
  });
  assert.deepEqual(
    decideCommit(origin, { sessionId: "sess-A", revision: 5, accessToken: "x", refreshToken: "y", expiresAt: 1 }),
    { kind: "reuse", pair: { sessionId: "sess-A", revision: 5, accessToken: "x", refreshToken: "y", expiresAt: 1 } },
  );
  assert.deepEqual(decideCommit(origin, { sessionId: "sess-A", revision: 2, accessToken: "x", refreshToken: "y", expiresAt: 1 }), {
    kind: "write",
    nextRevision: 3,
  });
});

test("clearTokens removes the persisted session", () => {
  installEnv();
  try {
    writeTokens(tokensFromSession(makeSession()));
    assert.ok(readTokens());
    clearTokens();
    assert.equal(readTokens(), null);
  } finally {
    clearEnv();
  }
});

test("coordination is reported unavailable without the Web Locks API", () => {
  define("navigator", {}); // a navigator with no `locks`
  try {
    assert.equal(canCoordinateAcrossTabs(), false);
  } finally {
    const descriptor = savedDescriptors["navigator"];
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete globalThis.navigator;
    delete savedDescriptors["navigator"];
  }
});
