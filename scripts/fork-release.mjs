// Resolves the version that a pull request releases for this fork, from its labels.
// See docs/fork-release.md.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isMainModule } from "./is-main-module.mjs";
import { compareReleaseVersions } from "./release-version-utils.mjs";

export const FORK_TAG_PREFIX = "fork-v";

const versionLikeLabelPattern = /^v?\d+(?:\.\d+)+/;
const versionLabelPattern = /^v?(?<version>(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;

function newestVersion(versions) {
  return versions.reduce((newest, version) =>
    compareReleaseVersions(version, newest) > 0 ? version : newest,
  );
}

/**
 * Returns the version to release, or null when no label names one. Throws when
 * the version does not come after both the source version and every fork release.
 */
export function resolveForkReleaseVersion({ labels, sourceVersion, releasedTags }) {
  const candidates = labels
    .map((label) => label.trim())
    .filter((label) => versionLikeLabelPattern.test(label));
  if (candidates.length === 0) {
    return null;
  }
  if (candidates.length > 1) {
    throw new Error(`Keep one version label on the pull request. Found: ${candidates.join(", ")}.`);
  }

  const version = candidates[0].match(versionLabelPattern)?.groups?.version;
  if (!version) {
    throw new Error(`Unsupported version label "${candidates[0]}". Expected a label like v0.23.0.`);
  }

  const releasedVersions = releasedTags
    .filter((tag) => tag.startsWith(FORK_TAG_PREFIX))
    .map((tag) => tag.slice(FORK_TAG_PREFIX.length));
  const current = newestVersion([sourceVersion, ...releasedVersions]);
  if (compareReleaseVersions(version, current) <= 0) {
    throw new Error(`Version ${version} must be higher than the current version ${current}.`);
  }
  return version;
}

function readLabels(repo, pullRequest) {
  // Read live labels, so that a re-run sees a label corrected after the event.
  const output = execFileSync(
    "gh",
    ["pr", "view", pullRequest, "--repo", repo, "--json", "labels"],
    { encoding: "utf8" },
  );
  return JSON.parse(output).labels.map((label) => label.name);
}

function readReleasedTags() {
  // Tags outlive a deleted GitHub Release, so its version stays used.
  return execFileSync(
    "git",
    ["ls-remote", "--tags", "--refs", "origin", `refs/tags/${FORK_TAG_PREFIX}*`],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t")[1].replace("refs/tags/", ""));
}

if (isMainModule(import.meta.url)) {
  const [repo, pullRequest] = process.argv.slice(2);
  if (!repo || !pullRequest) {
    throw new Error("Usage: node scripts/fork-release.mjs <owner/repo> <pull request number>");
  }
  try {
    const version = resolveForkReleaseVersion({
      labels: readLabels(repo, pullRequest),
      sourceVersion: JSON.parse(readFileSync("package.json", "utf8")).version,
      releasedTags: readReleasedTags(),
    });
    console.error(version ? `This pull request releases ${version}.` : "No version label.");
    process.stdout.write(
      `version=${version ?? ""}\ntag=${version ? FORK_TAG_PREFIX + version : ""}\n`,
    );
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
