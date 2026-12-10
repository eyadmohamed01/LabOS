import test from "node:test";
import assert from "node:assert/strict";
import {
  readTokens,
  writeTokens,
  clearTokens,
  isSameSession,
  isNewerForSameSession,
  canCoordinateAcrossTabs,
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

test(
  "a commit must not overwrite a peer's newer pair with an older token under a higher revision",
  async () => {
    installEnv();
    try {
      // The pair our refresh started from.
      const origin = tokensFromSession(makeSession({ access_token: "t0" }));
      writeTokens(origin); // revision 0

      // While our refresh is on the network, a peer tab rotates the SAME
      // session and writes revision 1 with its own fresh token.
      const peerRotated = tokensFromSession(
        makeSession({ access_token: "peer-t1", refresh_token: "peer-r1" }),
        { sessionId: origin.sessionId, revision: origin.revision + 1 },
      );
      writeTokens(peerRotated);

      // Our commit (the fixed rule): read persisted storage authoritatively and
      // compare against the revision we STARTED from, not the in-memory value.
      // Because storage advanced past origin.revision, adopt the stored pair
      // and discard our exchange instead of writing an older token at a higher
      // revision.
      const commit = (ourSession) => {
        const persisted = readTokens();
        if (
          persisted &&
          persisted.sessionId === origin.sessionId &&
          persisted.revision > origin.revision
        ) {
          return persisted.accessToken; // adopt, do not overwrite
        }
        const baseRevision =
          persisted && persisted.sessionId === origin.sessionId
            ? persisted.revision
            : origin.revision;
        const rotated = tokensFromSession(ourSession, {
          sessionId: origin.sessionId,
          revision: baseRevision + 1,
        });
        writeTokens(rotated);
        return rotated.accessToken;
      };

      const token = commit(makeSession({ access_token: "our-stale-t1" }));

      const finalPair = readTokens();
      assert.equal(token, "peer-t1", "we adopted the peer's newer token");
      assert.equal(finalPair.accessToken, "peer-t1", "storage keeps the peer pair");
      assert.equal(finalPair.revision, 1, "no spurious revision bump");
    } finally {
      clearEnv();
    }
  },
);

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
