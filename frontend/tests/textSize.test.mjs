import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";

import {
  parseTextSize,
  textSizeInitializationScript,
  textSizeStorageKey,
} from "../lib/textSize.ts";

test("text size accepts the supported preferences and defaults to standard", () => {
  for (const size of ["standard", "large", "extra-large"]) {
    assert.equal(parseTextSize(size), size);
  }
  for (const size of [undefined, null, "", "200%", "inherited", 20]) {
    assert.equal(parseTextSize(size), "standard");
  }
});

test("the startup script restores a supported size before rendering the workspace", () => {
  for (const storedSize of ["large", "extra-large"]) {
    const dataset = {};
    runInNewContext(textSizeInitializationScript, {
      document: { documentElement: { dataset } },
      localStorage: {
        getItem(key) {
          assert.equal(key, textSizeStorageKey);
          return storedSize;
        },
      },
    });
    assert.equal(dataset.textSize, storedSize);
  }
});

test("unavailable or invalid browser storage leaves the standard size in place", () => {
  for (const getItem of [() => "200%", () => { throw Error("Storage unavailable"); }]) {
    const dataset = {};
    runInNewContext(textSizeInitializationScript, {
      document: { documentElement: { dataset } },
      localStorage: { getItem },
    });
    assert.equal(dataset.textSize, undefined);
  }
});
