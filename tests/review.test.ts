import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listReviews, submitReview } from "../src/core/review.js";
import { getWorkspacePaths } from "../src/core/storage.js";
import { initWorkspace } from "../src/core/templates.js";

describe("Independent Adversarial Review ledger", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-review-test-"));
    initWorkspace(tmpDir, { name: "review-test" });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("rejects self-certification case-insensitively with whitespace trimmed", () => {
    const paths = getWorkspacePaths(tmpDir);
    const artifact = path.join(tmpDir, "unit-a.txt");
    fs.writeFileSync(artifact, "artifact v1\n", "utf8");

    expect(() =>
      submitReview(paths, {
        unit: "unit-a",
        artifactPath: artifact,
        generator: "Agent-Alpha",
        reviewer: "  agent-alpha  ",
        verdict: "PASS",
      }),
    ).toThrow(/Self-certification rejected/i);
  });

  it("requires artifact file to exist on disk", () => {
    const paths = getWorkspacePaths(tmpDir);
    expect(() =>
      submitReview(paths, {
        unit: "unit-missing",
        artifactPath: "does-not-exist.txt",
        generator: "builder",
        reviewer: "auditor",
        verdict: "PASS",
      }),
    ).toThrow(/does not exist/i);
  });

  it("merges non-destructively across units and supersedes prior reviews on changed SHA-256", () => {
    const paths = getWorkspacePaths(tmpDir);
    const unitA = path.join(tmpDir, "unit-a.txt");
    const unitB = path.join(tmpDir, "unit-b.txt");
    fs.writeFileSync(unitA, "unit a v1\n", "utf8");
    fs.writeFileSync(unitB, "unit b v1\n", "utf8");

    const firstA = submitReview(paths, {
      unit: "unit-a",
      artifactPath: unitA,
      generator: "builder-agent",
      reviewer: "critic-agent",
      verdict: "PASS",
      notes: "Clean v1",
    });
    const firstB = submitReview(paths, {
      unit: "unit-b",
      artifactPath: unitB,
      generator: "builder-agent",
      reviewer: "critic-agent",
      verdict: "PASS",
      notes: "Clean unit b",
    });

    // Mutate unit-a: existing review should now be detected as stale.
    fs.writeFileSync(unitA, "unit a v2\n", "utf8");
    const beforeReReview = listReviews(paths, { unit: "unit-a" });
    expect(beforeReReview[0]?.stale).toBe(true);
    expect(beforeReReview[0]?.currentSha256).not.toBe(beforeReReview[0]?.artifactSha256);

    // Re-review unit-a: prior unit-a review becomes SUPERSEDED, unit-b remains PASS and fresh.
    const secondA = submitReview(paths, {
      unit: "unit-a",
      artifactPath: unitA,
      generator: "builder-agent",
      reviewer: "critic-agent",
      verdict: "PASS",
      notes: "Clean v2",
    });
    expect(secondA.supersededIds).toEqual([firstA.review.id]);

    const allReviews = listReviews(paths);
    const recA1 = allReviews.find((r) => r.id === firstA.review.id);
    const recA2 = allReviews.find((r) => r.id === secondA.review.id);
    const recB1 = allReviews.find((r) => r.id === firstB.review.id);

    expect(recA1?.verdict).toBe("SUPERSEDED");
    expect(recA1?.supersededBy).toBe(secondA.review.id);
    expect(recA2?.verdict).toBe("PASS");
    expect(recA2?.stale).toBe(false);
    expect(recB1?.verdict).toBe("PASS");
    expect(recB1?.stale).toBe(false);
  });

  it("allows SUPERSEDED verdict while enforcing independent reviewer and artifact check", () => {
    const paths = getWorkspacePaths(tmpDir);
    const artifact = path.join(tmpDir, "old.txt");
    fs.writeFileSync(artifact, "old artifact\n", "utf8");

    expect(() =>
      submitReview(paths, {
        unit: "clip_02",
        artifactPath: artifact,
        generator: "media-gen-a",
        reviewer: "media-gen-a",
        verdict: "SUPERSEDED",
      }),
    ).toThrow(/Self-certification rejected/i);

    const res = submitReview(paths, {
      unit: "clip_02",
      artifactPath: artifact,
      generator: "media-gen-a",
      reviewer: "storyboard-qa-b",
      verdict: "SUPERSEDED",
      notes: "Replaced by clip_02_v2",
    });
    expect(res.review.verdict).toBe("SUPERSEDED");
    expect(res.review.artifactSha256).toMatch(/^[a-f0-9]{64}$/i);
  });
});
