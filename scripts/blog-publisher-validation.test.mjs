import assert from "node:assert/strict";
import test from "node:test";
import { hasDuplicateBlogTitle, normalizeBlogTitle } from "./blog-publisher-validation.mjs";

test("normalizes equivalent blog titles", () => {
  assert.equal(
    normalizeBlogTitle("How to schedule posts: a practical guide!"),
    "how to schedule posts a practical guide",
  );
});

test("detects duplicate generated blog titles despite punctuation and case", () => {
  const existing = new Set([normalizeBlogTitle("How to schedule posts: a practical guide")]);
  assert.equal(hasDuplicateBlogTitle("HOW TO SCHEDULE POSTS — A PRACTICAL GUIDE", existing), true);
  assert.equal(hasDuplicateBlogTitle("How to plan content for a launch", existing), false);
});
