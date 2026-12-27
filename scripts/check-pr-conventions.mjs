#!/usr/bin/env node
/** Checks a pull request's branch, title and commit subjects; inputs arrive as environment variables. */
import { execFileSync } from "node:child_process";
import process from "node:process";

const { PR_BRANCH, PR_TITLE, BASE_SHA, HEAD_SHA } = process.env;

// claude/ and cursor/ are what cloud agents are given; they cannot rename them.
const BRANCH =
  /^(feat|fix|chore|refactor|docs|test|perf|ci|build|claude|cursor)\/[a-z0-9-]+$/;
const SUBJECT =
  /^(feat|fix|chore|refactor|docs|test|perf|ci|build|revert)(\([a-z0-9,-]+\))?!?: \S.*[^.\s]$/;
const MAX_LENGTH = 72;

/** @type {string[]} */
const problems = [];

/** @param {string} label @param {string} subject */
function checkSubject(label, subject) {
  if (!SUBJECT.test(subject)) {
    problems.push(
      `${label} is not "<type>(<scope>): <summary>" without a trailing period: ${subject}`,
    );
  }
  if (subject.length > MAX_LENGTH) {
    problems.push(
      `${label} is ${subject.length} characters, over ${MAX_LENGTH}: ${subject}`,
    );
  }
}

if (PR_BRANCH && !BRANCH.test(PR_BRANCH)) {
  problems.push(`branch is not <type>/<short-description>: ${PR_BRANCH}`);
}
if (PR_TITLE) checkSubject("title", PR_TITLE);

if (BASE_SHA && HEAD_SHA) {
  execFileSync(
    "git",
    ["log", "--no-merges", "--format=%h %s", `${BASE_SHA}..${HEAD_SHA}`],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter(Boolean)
    .forEach((line) => {
      const [sha, ...subject] = line.split(" ");
      checkSubject(`commit ${sha}`, subject.join(" "));
    });
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("PR conventions OK");
