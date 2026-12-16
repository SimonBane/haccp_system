import { resolveLimits, type ResolvedLimits } from "@haccp/shared";
import { correctiveText } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { createRng, generateEntry, type AnswerContext } from "./answers.js";
import { SEED_CHECKS, SEED_TARGETS, type SeedCheck } from "./catalog.js";

const STAFF = ["Иван Петров", "Мария Георгиева"];

function checkByKey(key: string): SeedCheck {
  return SEED_CHECKS.find((check) => check.key === key)!;
}

function contextFor(
  check: SeedCheck,
  seed: string,
  overrides: Partial<AnswerContext> = {},
): AnswerContext {
  const definition = check.versions.at(-1)!.definition;
  return {
    check,
    definition,
    resolvedLimits: resolveLimits(definition, null),
    entryDate: "2026-11-20",
    staffNames: STAFF,
    rng: createRng(seed),
    ...overrides,
  };
}

describe("generateEntry", () => {
  it("reproduces the same entries from the same seed", () => {
    const check = checkByKey("cooking");
    const first = generateEntry(contextFor(check, "same"));
    const second = generateEntry(contextFor(check, "same"));
    expect(second).toEqual(first);
  });

  it("fails roughly at the check's rate and always records a corrective action", () => {
    const check = { ...checkByKey("sterilizer"), failRate: 0.5 };
    const rng = createRng("rate");
    const entries = Array.from({ length: 400 }, () =>
      generateEntry(contextFor(check, "unused", { rng })),
    );
    const failed = entries.filter((entry) => entry.result === "fail");

    expect(failed.length).toBeGreaterThan(140);
    expect(failed.length).toBeLessThan(260);
    for (const entry of failed) {
      expect(correctiveText(entry.corrective)).toBeTruthy();
      expect(entry.failedFieldIds.length).toBeGreaterThan(0);
    }
    for (const entry of entries.filter((e) => e.result !== "fail")) {
      expect(entry.corrective).toBeNull();
    }
  });

  it("judges against the item's own limits", () => {
    const check = { ...checkByKey("storage"), failRate: 0 };
    const freezer = SEED_TARGETS.find((target) => target.key === "chamber1")!;
    const definition = check.versions.at(-1)!.definition;
    const resolvedLimits: ResolvedLimits = resolveLimits(
      definition,
      freezer.limits,
    );
    const rng = createRng("freezer");

    for (let index = 0; index < 50; index += 1) {
      const entry = generateEntry(
        contextFor(check, "unused", {
          rng,
          resolvedLimits,
          typicalTemperature: freezer.typicalTemperature,
        }),
      );
      const reading = entry.values.temperature;
      expect(entry.result).toBe("pass");
      expect(reading?.type === "measurement" && reading.value! <= -12).toBe(
        true,
      );
    }
  });

  it("names the employee a per-person check is about", () => {
    const entry = generateEntry(
      contextFor(checkByKey("hygiene"), "person", {
        employeeName: "Елена Николова",
      }),
    );
    expect(entry.values.employee).toEqual({
      type: "text",
      value: "Елена Николова",
    });
  });
});
