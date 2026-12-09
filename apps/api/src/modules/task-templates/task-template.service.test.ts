import {
  API_ERROR_CODE,
  type CreateTaskTemplateInput,
  type FormDefinition,
} from "@haccp/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-errors.js";

const taskTemplateRepository = vi.hoisted(() => ({
  findManyActiveWithFormByLocation: vi.fn(),
  findActiveWithFormById: vi.fn(),
  findTargetsByTemplateIds: vi.fn(),
  findActiveFormForLocation: vi.fn(),
  lockActiveFormOnDemand: vi.fn(),
  findActiveTargetIdsAtLocation: vi.fn(),
  insert: vi.fn(),
  updateActiveByIdAndLocation: vi.fn(),
  replaceTargets: vi.fn(),
  archiveByIdAndLocation: vi.fn(),
}));
const taskOccurrenceService = vi.hoisted(() => ({
  reconcileTemplate: vi.fn(),
}));

vi.mock("./task-template.repository.js", () => ({ taskTemplateRepository }));
vi.mock("../task-occurrences/task-occurrence.service.js", () => ({
  taskOccurrenceService,
}));

const { taskTemplateService } = await import("./task-template.service.js");

const LOCATION_ID = "00000000-0000-4000-8000-0000000000a1";
const FORM_ID = "00000000-0000-4000-8000-0000000000b1";
const TARGET_ID = "00000000-0000-4000-8000-0000000000c1";
const OTHER_TARGET_ID = "00000000-0000-4000-8000-0000000000c2";
const TEMPLATE_ID = "00000000-0000-4000-8000-0000000000d1";

const FRIDGE: FormDefinition = {
  fields: [
    {
      id: "temperature",
      type: "measurement",
      label: "Temperature",
      required: true,
      parameter: "temperature",
      unit: "celsius",
      limits: { min: 0, max: 5 },
    },
    {
      id: "door_closed",
      type: "checkbox",
      label: "Door closed",
      required: true,
    },
  ],
  correctiveAction: "required_on_fail",
};

const templateRow = {
  id: TEMPLATE_ID,
  locationId: LOCATION_ID,
  formId: FORM_ID,
  weekdays: ["monday"],
  scheduledTimes: ["08:00"],
  completionOpensBeforeMinutes: 1440,
  completionDueAfterMinutes: 0,
  archivedAt: null,
  createdAt: new Date("2026-10-01T00:00:00Z"),
  updatedAt: new Date("2026-10-01T00:00:00Z"),
};

function input(
  overrides: Partial<CreateTaskTemplateInput> = {},
): CreateTaskTemplateInput {
  return {
    formId: FORM_ID,
    weekdays: ["monday"],
    scheduledTimes: ["08:00"],
    targets: [{ targetId: TARGET_ID }],
    completionOpensBeforeMinutes: 1440,
    completionDueAfterMinutes: 0,
    ...overrides,
  };
}

// `tx` inside the service is this same object, so `toHaveBeenCalledWith(db, ...)` holds.
const dbHandle: { transaction: (fn: (tx: unknown) => unknown) => unknown } = {
  transaction: (fn) => fn(dbHandle),
};
const db = dbHandle as never;

beforeEach(() => {
  vi.clearAllMocks();
  taskTemplateRepository.findActiveFormForLocation.mockResolvedValue({
    formId: FORM_ID,
    formName: "Fridge check",
    formCategory: "temperature",
    appliesTo: "per_item",
    definition: FRIDGE,
  });
  taskTemplateRepository.findActiveTargetIdsAtLocation.mockResolvedValue(
    new Set([TARGET_ID]),
  );
  taskTemplateRepository.lockActiveFormOnDemand.mockResolvedValue({
    onDemand: false,
  });
  taskTemplateRepository.insert.mockResolvedValue(templateRow);
  taskTemplateRepository.updateActiveByIdAndLocation.mockResolvedValue(
    templateRow,
  );
  taskTemplateRepository.findActiveWithFormById.mockResolvedValue({
    template: templateRow,
    formName: "Fridge check",
    formCategory: "temperature",
  });
  taskTemplateRepository.findTargetsByTemplateIds.mockResolvedValue([
    {
      taskTemplateId: TEMPLATE_ID,
      targetId: TARGET_ID,
      targetLabel: "Fish fridge",
    },
  ]);
});

describe("schedules of a check logged when needed", () => {
  it("refuses to create one, without inserting", async () => {
    taskTemplateRepository.lockActiveFormOnDemand.mockResolvedValue({
      onDemand: true,
    });

    await expect(
      taskTemplateService.create(db, LOCATION_ID, input()),
    ).rejects.toMatchObject({ code: API_ERROR_CODE.FORM_ON_DEMAND });
    expect(taskTemplateRepository.lockActiveFormOnDemand).toHaveBeenCalledWith(
      db,
      FORM_ID,
    );
    expect(taskTemplateRepository.insert).not.toHaveBeenCalled();
  });

  it("refuses to update one, without writing", async () => {
    taskTemplateRepository.lockActiveFormOnDemand.mockResolvedValue({
      onDemand: true,
    });

    await expect(
      taskTemplateService.update(db, LOCATION_ID, TEMPLATE_ID, input()),
    ).rejects.toMatchObject({ code: API_ERROR_CODE.FORM_ON_DEMAND });
    expect(
      taskTemplateRepository.updateActiveByIdAndLocation,
    ).not.toHaveBeenCalled();
  });

  it("is not found when the form was archived meanwhile", async () => {
    taskTemplateRepository.lockActiveFormOnDemand.mockResolvedValue(null);

    await expect(
      taskTemplateService.create(db, LOCATION_ID, input()),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(taskTemplateRepository.insert).not.toHaveBeenCalled();
  });
});

describe("taskTemplateService.create", () => {
  it("rejects a form that is archived or from another organisation, without inserting", async () => {
    taskTemplateRepository.findActiveFormForLocation.mockResolvedValue(null);

    await expect(
      taskTemplateService.create(db, LOCATION_ID, input()),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(taskTemplateRepository.insert).not.toHaveBeenCalled();
  });

  it("rejects a target that is not active at this location, without inserting", async () => {
    await expect(
      taskTemplateService.create(
        db,
        LOCATION_ID,
        input({
          targets: [
            { targetId: TARGET_ID },
            { targetId: OTHER_TARGET_ID },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(
      taskTemplateRepository.findActiveTargetIdsAtLocation,
    ).toHaveBeenCalledWith(db, LOCATION_ID, [TARGET_ID, OTHER_TARGET_ID]);
    expect(taskTemplateRepository.insert).not.toHaveBeenCalled();
  });

  it("inserts, links its targets and reconciles in one transaction", async () => {
    const targets = [{ targetId: TARGET_ID }];

    const result = await taskTemplateService.create(
      db,
      LOCATION_ID,
      input({ targets }),
    );

    expect(taskTemplateRepository.insert).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        locationId: LOCATION_ID,
        formId: FORM_ID,
        completionOpensBeforeMinutes: 1440,
        completionDueAfterMinutes: 0,
      }),
    );
    expect(taskTemplateRepository.replaceTargets).toHaveBeenCalledWith(
      db,
      TEMPLATE_ID,
      LOCATION_ID,
      [TARGET_ID],
    );
    expect(taskOccurrenceService.reconcileTemplate).toHaveBeenCalledWith(
      db,
      LOCATION_ID,
      TEMPLATE_ID,
    );
    expect(result).toMatchObject({
      id: TEMPLATE_ID,
      formName: "Fridge check",
      targets: [{ targetId: TARGET_ID, targetName: "Fish fridge" }],
    });
  });

  it("accepts no targets for a whole-location form", async () => {
    taskTemplateRepository.findActiveFormForLocation.mockResolvedValue({
      formId: FORM_ID,
      formName: "Goods in",
      formCategory: "goods_in",
      appliesTo: "location",
      definition: FRIDGE,
    });
    taskTemplateRepository.findActiveTargetIdsAtLocation.mockResolvedValue(
      new Set(),
    );

    await taskTemplateService.create(db, LOCATION_ID, input({ targets: [] }));

    expect(taskTemplateRepository.replaceTargets).toHaveBeenCalledWith(
      db,
      TEMPLATE_ID,
      LOCATION_ID,
      [],
    );
  });

  it("requires a target for a per-item form", async () => {
    taskTemplateRepository.findActiveTargetIdsAtLocation.mockResolvedValue(
      new Set(),
    );

    await expect(
      taskTemplateService.create(db, LOCATION_ID, input({ targets: [] })),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(taskTemplateRepository.insert).not.toHaveBeenCalled();
  });

  it("lets a per-item form check any mix of equipment, areas and components", async () => {
    taskTemplateRepository.findActiveTargetIdsAtLocation.mockResolvedValue(
      new Set([TARGET_ID, OTHER_TARGET_ID]),
    );

    await taskTemplateService.create(
      db,
      LOCATION_ID,
      input({
        targets: [
          { targetId: TARGET_ID },
          { targetId: OTHER_TARGET_ID },
        ],
      }),
    );

    expect(taskTemplateRepository.insert).toHaveBeenCalled();
  });
});
