import path from "node:path";

/** Repo root, from apps/api/dist/scripts. */
export const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
export const DOCS_DIR = path.join(REPO_ROOT, "data", "docs");
export const EVALS_DIR = path.join(REPO_ROOT, "evals");
