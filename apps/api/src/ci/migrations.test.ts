import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const folder = fileURLToPath(new URL("../../drizzle/", import.meta.url));
const journal = JSON.parse(
  readFileSync(`${folder}meta/_journal.json`, "utf-8"),
) as { entries: { idx: number; tag: string }[] };
const files = readdirSync(folder)
  .filter((file) => file.endsWith(".sql"))
  .map((file) => file.replace(/\.sql$/, ""));

const VERBS =
  "add|allow|backfill|change|create|drop|enable|index|link|make|merge|move|remove|rename|replace|require|split|tighten|widen";

describe("migrations", () => {
  it("lists every .sql file in the journal, and nothing else", () => {
    expect(files.sort()).toEqual(
      journal.entries.map((entry) => entry.tag).sort(),
    );
  });

  // drizzle-kit falls back to a random name such as 0007_brave_wolverine.
  it("names each migration NNNN_<action>_<subject>", () => {
    const unnamed = journal.entries
      .map((entry) => entry.tag)
      .filter(
        (tag) => !new RegExp(`^\\d{4}_(baseline|(${VERBS})_\\w+)$`).test(tag),
      );

    expect(
      unnamed,
      "pass --name <action>_<subject> to db:generate, or rename the .sql and its journal tag",
    ).toEqual([]);
  });
});
