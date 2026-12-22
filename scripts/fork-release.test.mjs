import assert from "node:assert/strict";
import test from "node:test";

import { resolveForkReleaseVersion } from "./fork-release.mjs";

function resolve(labels, { sourceVersion = "0.22.2", releasedTags = [] } = {}) {
  return resolveForkReleaseVersion({ labels, sourceVersion, releasedTags });
}

test("a pull request without a version label releases nothing", () => {
  assert.equal(resolve([]), null);
  assert.equal(resolve(["enhancement", "p1", "platform:linux"]), null);
});

test("a version label gives the released version", () => {
  assert.equal(resolve(["enhancement", "v0.22.3"]), "0.22.3");
  assert.equal(resolve(["0.23.0"]), "0.23.0");
});

test("the version must be higher than the source version", () => {
  assert.throws(() => resolve(["v0.22.2"]), /must be higher than the current version 0\.22\.2/);
  assert.throws(() => resolve(["v0.21.9"]), /must be higher/);
});

test("the version must be higher than every fork release, compared as numbers", () => {
  const releasedTags = ["fork-v0.22.10", "fork-v0.22.9", "v9.0.0"];
  assert.throws(() => resolve(["v0.22.10"], { releasedTags }), /current version 0\.22\.10/);
  assert.throws(() => resolve(["v0.22.9"], { releasedTags }), /must be higher/);
  assert.equal(resolve(["v0.22.11"], { releasedTags }), "0.22.11");
});

test("an upstream merge can raise the minimum above the last fork release", () => {
  const state = { sourceVersion: "0.24.0", releasedTags: ["fork-v0.23.5"] };
  assert.throws(() => resolve(["v0.23.6"], state), /current version 0\.24\.0/);
  assert.equal(resolve(["v0.24.1"], state), "0.24.1");
});

test("ambiguous or unsupported version labels are rejected", () => {
  assert.throws(() => resolve(["v0.22.3", "v0.22.4"]), /Keep one version label/);
  assert.throws(() => resolve(["v0.23"]), /Unsupported version label/);
  assert.throws(() => resolve(["v0.23.0-beta.1"]), /Unsupported version label/);
  assert.throws(() => resolve(["v0.023.0"]), /Unsupported version label/);
});
