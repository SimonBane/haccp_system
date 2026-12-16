import {
  API_ERROR_CODE,
  type FormDefinition,
  type FormField,
} from "@haccp/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "../../core/errors/app-errors.js";

const formRepository = vi.hoisted(() => ({
  insertVersion: vi.fn(),
  findTemplateTargetCountsByForm: vi.fn(),
}));

vi.mock("./form.repository.js", () => ({ formRepository }));

const { assertTemplatesFitAppliesTo, publishIfChanged } =
  await import("./form.rules.js");

const ORG_ID = "00000000-0000-4000-8000-0000000000a1";
const FORM_ID = "00000000-0000-4000-8000-0000000000d1";
const TEMPLATE_ID = "00000000-0000-4000-8000-0000000000f1";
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
  form: {
    id: FORM_ID,
    organizationId: ORG_ID,
    name: "Fridge check",
    category: "temperature",
    appliesTo: "per_item",
    onDemand: false,
    archivedAt: null,
    createdAt: new Date("2026-10-01T00:00:00Z"),
    updatedAt: new Date("2026-10-01T00:00:00Z"),
  },
  latestVersion: {
    id: "00000000-0000-4000-8000-0000000000e1",
    formId: FORM_ID,
    organizationId: ORG_ID,
    version: 1,
    definition: v1,
    hasMeasurement: true,
    createdAt: new Date("2026-10-01T00:00:00Z"),
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  formRepository.insertVersion.mockResolvedValue({ id: "v2" });
});

describe("publishIfChanged", () => {
  it("publishes a changed definition as the next version", async () => {
    const v2: FormDefinition = { ...v1, fields: [temperature, doorClosed] };

    await expect(publishIfChanged(db, ORG_ID, current, v2)).resolves.toBe(true);

    expect(formRepository.insertVersion).toHaveBeenCalledWith(db, {
      formId: FORM_ID,
      organizationId: ORG_ID,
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

    await expect(
      publishIfChanged(db, ORG_ID, current, reordered),
    ).resolves.toBe(false);

    expect(formRepository.insertVersion).not.toHaveBeenCalled();
  });

  it("refuses a version that switches a kept field to another parameter", async () => {
    const switched: FormDefinition = {
      ...v1,
      fields: [{ ...temperature, parameter: "humidity", unit: "percent" }],
    };

    const attempt = publishIfChanged(db, ORG_ID, current, switched);

    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toMatchObject({
      code: API_ERROR_CODE.FORM_FIELD_PARAMETER_CHANGED,
      details: { fieldIds: ["temperature"] },
    });
    expect(formRepository.insertVersion).not.toHaveBeenCalled();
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

    await expect(publishIfChanged(db, ORG_ID, current, v2)).resolves.toBe(true);
  });
});

describe("assertTemplatesFitAppliesTo", () => {
  it("passes when every schedule still fits", async () => {
    formRepository.findTemplateTargetCountsByForm.mockResolvedValue([
      { templateId: TEMPLATE_ID, targetCount: 0 },
    ]);

    await expect(
      assertTemplatesFitAppliesTo(db, FORM_ID, "location"),
    ).resolves.toBeUndefined();
  });

  it("refuses whole-location while a schedule still checks items", async () => {
    formRepository.findTemplateTargetCountsByForm.mockResolvedValue([
      { templateId: TEMPLATE_ID, targetCount: 0 },
      { templateId: "00000000-0000-4000-8000-0000000000f2", targetCount: 2 },
    ]);

    await expect(
      assertTemplatesFitAppliesTo(db, FORM_ID, "location"),
    ).rejects.toMatchObject({ code: API_ERROR_CODE.FORM_APPLIES_TO_IN_USE });
  });
});
