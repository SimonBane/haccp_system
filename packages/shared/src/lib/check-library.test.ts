import { describe, expect, it } from "vitest";
import { formDefinitionSchema } from "../schemas/form.js";
import { getStarterChecks } from "./check-library.js";

describe("getStarterChecks", () => {
  it.each(["bg", "en"] as const)("builds valid %s definitions", (locale) => {
    for (const starter of getStarterChecks(locale)) {
      expect(formDefinitionSchema.safeParse(starter.definition).success).toBe(
        true,
      );
    }
  });

  it("keeps field ids identical across languages", () => {
    const bg = getStarterChecks("bg");
    const en = getStarterChecks("en");

    expect(bg.map((starter) => starter.key)).toEqual(
      en.map((starter) => starter.key),
    );
    bg.forEach((starter, index) => {
      expect(starter.definition.fields.map((field) => field.id)).toEqual(
        en[index].definition.fields.map((field) => field.id),
      );
    });
  });

  it("names checks in the requested language", () => {
    expect(
      getStarterChecks("bg").find((s) => s.key === "fridge_check")?.name,
    ).toBe("Проверка на температурата в хладилник");
    expect(
      getStarterChecks("en").find((s) => s.key === "fridge_check")?.name,
    ).toBe("Fridge temperature check");
  });

  it("describes every starter", () => {
    for (const starter of getStarterChecks("en")) {
      expect(starter.description.trim()).not.toBe("");
    }
  });

  it("only uses categories the check schema accepts", () => {
    expect(
      new Set(getStarterChecks("en").map((starter) => starter.category)),
    ).toEqual(
      new Set([
        "temperature",
        "cleaning",
        "hygiene",
        "pest_control",
        "goods_in",
      ]),
    );
  });
});
