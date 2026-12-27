import {
  API_ERROR_CODE,
  type FormDefinition,
  type FormField,
} from "@haccp/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "../../core/errors/app-errors.js";

const checkRepository = vi.hoisted(() => ({
  insertVersion: vi.fn(),
}));

vi.mock("./check.repository.js", () => ({ checkRepository }));

const { publishIfChanged } = await import("./check.rules.js");

const CHECK_ID = "00000000-0000-4000-8000-0000000000d1";
const LOCATION_ID = "00000000-0000-4000-8000-0000000000b1";
const db = {} as never;

const temperature: FormField = {
  id: "temperature",
  type: "measurement",
  label: "Temperature",
  required: true,
  parameter: "temperature",
  unit: "celsius",
  limits: { min: 0, max: 5 },
};
const doorClosed: FormField = {
  id: "door_closed",
  type: "checkbox",
  label: "Door closed",
  required: true,
};
const v1: FormDefinition = {
  fields: [temperature],
  correctiveAction: "required_on_fail",
};

const current = {
  check: {
    id: CHECK_ID,
    locationId: LOCATION_ID,
    name: "Fridge check",
    category: "temperature",
    appliesTo: "per_item",
    onDemand: false,
    archivedAt: null,
    createdAt: Temporal.Instant.from("2026-10-01T00:00:00Z"),
    updatedAt: Temporal.Instant.from("2026-10-01T00:00:00Z"),
  },
  latestVersion: {
    id: "00000000-0000-4000-8000-0000000000e1",
    checkId: CHECK_ID,
    locationId: LOCATION_ID,
    version: 1,
    definition: v1,
    hasMeasurement: true,
    createdAt: Temporal.Instant.from("2026-10-01T00:00:00Z"),
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  checkRepository.insertVersion.mockResolvedValue({ id: "v2" });
});

describe("publishIfChanged", () => {
  it("publishes a changed definition as the next version", async () => {
    const v2: FormDefinition = { ...v1, fields: [temperature, doorClosed] };

    await expect(publishIfChanged(db, current, v2)).resolves.toBe(true);

    expect(checkRepository.insertVersion).toHaveBeenCalledWith(db, {
      checkId: CHECK_ID,
      locationId: LOCATION_ID,
      version: 2,
      definition: v2,
    });
  });

  it("does not publish an unchanged definition, even with keys in another order", async () => {
    const reordered = JSON.parse(
      JSON.stringify({
        correctiveAction: v1.correctiveAction,
        fields: v1.fields,
      }),
    ) as FormDefinition;

    await expect(publishIfChanged(db, current, reordered)).resolves.toBe(false);

    expect(checkRepository.insertVersion).not.toHaveBeenCalled();
  });

  it("refuses a version that switches a kept field to another parameter", async () => {
    const switched: FormDefinition = {
      ...v1,
      fields: [{ ...temperature, parameter: "humidity", unit: "percent" }],
    };

    const attempt = publishIfChanged(db, current, switched);

    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toMatchObject({
      code: API_ERROR_CODE.FORM_FIELD_PARAMETER_CHANGED,
      details: { fieldIds: ["temperature"] },
    });
    expect(checkRepository.insertVersion).not.toHaveBeenCalled();
  });

  it("publishes a new field for the other parameter beside the kept one", async () => {
    const v2: FormDefinition = {
      ...v1,
      fields: [
        temperature,
        {
          ...temperature,
          id: "humidity",
          parameter: "humidity",
          unit: "percent",
        },
      ],
    };

    await expect(publishIfChanged(db, current, v2)).resolves.toBe(true);
  });
});
