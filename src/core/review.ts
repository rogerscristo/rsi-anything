import fs from "node:fs";
import path from "node:path";
import type {
  ReviewLedger,
  ReviewRecord,
  ReviewWithStatus,
  WorkspacePaths,
} from "../types.js";
import {
  atomicWriteJson,
  computeFileSha256,
  nowIso,
  readJsonIfExists,
} from "./storage.js";

export interface SubmitReviewInput {
  unit: string;
  artifactPath: string;
  generator: string;
  reviewer: string;
  verdict: "PASS" | "FAIL" | "SUPERSEDED";
  notes?: string;
  defectsFound?: string[];
}

export interface ListReviewsOptions {
  unit?: string;
  includeSuperseded?: boolean;
}

export function createEmptyReviewLedger(): ReviewLedger {
  return {
    version: 1,
    reviews: [],
    updatedAt: nowIso(),
  };
}

export function loadReviewLedger(paths: WorkspacePaths): ReviewLedger {
  return readJsonIfExists<ReviewLedger>(paths.reviewsPath) ?? createEmptyReviewLedger();
}

function nextReviewId(reviews: readonly ReviewRecord[]): string {
  let maxNum = 0;
  for (const review of reviews) {
    const match = /^REV-(\d+)$/i.exec(review.id);
    if (match?.[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `REV-${String(maxNum + 1).padStart(3, "0")}`;
}

function toStoredArtifactPath(rootDir: string, resolvedPath: string): string {
  const relative = path.relative(rootDir, resolvedPath);
  if (relative.length > 0 && !relative.startsWith("..") && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join("/");
  }
  return resolvedPath;
}

function resolveArtifactPath(rootDir: string, artifactPath: string): string {
  return path.isAbsolute(artifactPath)
    ? artifactPath
    : path.resolve(rootDir, artifactPath);
}

export function submitReview(
  paths: WorkspacePaths,
  input: SubmitReviewInput,
): { ledger: ReviewLedger; review: ReviewRecord; supersededIds: string[] } {
  const unit = input.unit.trim();
  const generator = input.generator.trim();
  const reviewer = input.reviewer.trim();
  const rawArtifactPath = input.artifactPath.trim();

  if (!unit) {
    throw new Error("Review unit must be non-empty.");
  }
  if (!generator) {
    throw new Error("Review generator identity must be non-empty.");
  }
  if (!reviewer) {
    throw new Error("Review reviewer identity must be non-empty.");
  }
  if (!rawArtifactPath) {
    throw new Error("Review artifactPath must be non-empty.");
  }
  if (
    input.verdict !== "PASS" &&
    input.verdict !== "FAIL" &&
    input.verdict !== "SUPERSEDED"
  ) {
    throw new Error(
      `Invalid review verdict "${String(input.verdict)}". Expected "PASS", "FAIL", or "SUPERSEDED".`,
    );
  }

  // HARD STRUCTURAL CHECK: reject self-certification.
  if (reviewer.toLowerCase() === generator.toLowerCase()) {
    throw new Error(
      `Self-certification rejected: reviewer "${reviewer}" matches generator "${generator}". Independent adversarial review requires distinct identities.`,
    );
  }

  const resolvedArtifactPath = resolveArtifactPath(paths.rootDir, rawArtifactPath);
  if (!fs.existsSync(resolvedArtifactPath)) {
    throw new Error(`Artifact file does not exist: ${rawArtifactPath}`);
  }
  const stat = fs.statSync(resolvedArtifactPath);
  if (!stat.isFile()) {
    throw new Error(`Artifact path is not a regular file: ${rawArtifactPath}`);
  }

  const artifactSha256 = computeFileSha256(resolvedArtifactPath);
  const storedPath = toStoredArtifactPath(paths.rootDir, resolvedArtifactPath);
  const existingLedger = loadReviewLedger(paths);
  const timestamp = nowIso();
  const id = nextReviewId(existingLedger.reviews);

  const supersededIds: string[] = [];
  const mergedReviews: ReviewRecord[] = existingLedger.reviews.map((prior) => {
    if (
      prior.unit.toLowerCase() === unit.toLowerCase() &&
      prior.verdict !== "SUPERSEDED" &&
      prior.artifactSha256 !== artifactSha256
    ) {
      supersededIds.push(prior.id);
      return {
        ...prior,
        verdict: "SUPERSEDED",
        supersededAt: timestamp,
        supersededBy: id,
      };
    }
    return prior;
  });

  const review: ReviewRecord = {
    id,
    unit,
    artifactPath: storedPath,
    artifactSha256,
    generator,
    reviewer,
    verdict: input.verdict,
    notes: input.notes?.trim() ?? "",
    defectsFound: (input.defectsFound ?? []).map((d) => d.trim()).filter(Boolean),
    createdAt: timestamp,
  };

  mergedReviews.push(review);

  const ledger: ReviewLedger = {
    version: 1,
    reviews: mergedReviews,
    updatedAt: timestamp,
  };

  atomicWriteJson(paths.reviewsPath, ledger);

  return { ledger, review, supersededIds };
}

export function listReviews(
  paths: WorkspacePaths,
  options: ListReviewsOptions = {},
): ReviewWithStatus[] {
  const ledger = loadReviewLedger(paths);
  const unitFilter = options.unit?.trim().toLowerCase();
  const includeSuperseded = options.includeSuperseded ?? true;

  const filtered = ledger.reviews.filter((review) => {
    if (!includeSuperseded && review.verdict === "SUPERSEDED") {
      return false;
    }
    if (unitFilter && review.unit.toLowerCase() !== unitFilter) {
      return false;
    }
    return true;
  });

  return filtered.map((review) => {
    const resolved = resolveArtifactPath(paths.rootDir, review.artifactPath);
    if (!fs.existsSync(resolved)) {
      return {
        ...review,
        stale: true,
        missingArtifact: true,
        currentSha256: null,
      };
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      return {
        ...review,
        stale: true,
        missingArtifact: true,
        currentSha256: null,
      };
    }
    const currentSha256 = computeFileSha256(resolved);
    const stale = currentSha256 !== review.artifactSha256;
    return {
      ...review,
      stale,
      missingArtifact: false,
      currentSha256,
    };
  });
}
