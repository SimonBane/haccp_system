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
      getStarterChecks("bg").find((s) => s.key === "temperature_check")?.name,
    ).toBe("Проверка на температурата");
    expect(
      getStarterChecks("en").find((s) => s.key === "temperature_check")?.name,
    ).toBe("Temperature check");
  });

  it("offers one temperature starter: a single reading with four corrective answers, several allowed, no note", () => {
    const temperature = getStarterChecks("en").filter(
      (s) => s.category === "temperature",
    );
    expect(temperature.map((s) => s.key)).toEqual(["temperature_check"]);

    const { definition } = temperature[0];
    expect(definition.fields.map((f) => [f.id, f.label])).toEqual([
      ["temperature", "Temperature"],
    ]);
    expect(definition.correctiveAction).toBe("required_on_fail");
    expect(definition.corrective).toEqual({
      answers: [
        { id: "moved_product", label: "Moved product" },
        { id: "adjusted_thermostat", label: "Adjusted thermostat" },
        { id: "notified_manager", label: "Notified manager" },
        { id: "called_service", label: "Called service" },
      ],
      multiple: true,
      allowNote: false,
    });
  });

  it("keeps corrective action off on the other starters", () => {
    for (const starter of getStarterChecks("en")) {
      if (starter.key === "temperature_check") continue;
      expect(starter.definition.correctiveAction).toBe("off");
    }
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
