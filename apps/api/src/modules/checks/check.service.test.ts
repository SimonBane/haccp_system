import type { FormDefinition, UpdateCheckInput } from "@haccp/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "../../core/errors/app-errors.js";

const formRepository = vi.hoisted(() => ({
  findActiveWithLatestVersion: vi.fn(),
  updateActive: vi.fn(),
  archiveActive: vi.fn(),
  archiveActiveTemplatesByForm: vi.fn(),
  findActiveTemplateIdsByForm: vi.fn(),
  findTemplateTargetCountsByForm: vi.fn(),
  insertVersion: vi.fn(),
}));
const taskTemplateRepository = vi.hoisted(() => ({
  findActiveVersionsByFormAndLocation: vi.fn(),
  findActiveTargetIdsAtLocation: vi.fn(),
  archiveManyByIdsAndLocation: vi.fn(),
  findManyActiveWithFormByFormAndLocation: vi.fn(),
  findTargetsByTemplateIds: vi.fn(),
}));
const taskOccurrenceService = vi.hoisted(() => ({
  reconcileTemplateIds: vi.fn(),
}));

vi.mock("../forms/form.repository.js", () => ({ formRepository }));
vi.mock("../task-templates/task-template.repository.js", () => ({
  taskTemplateRepository,
}));
vi.mock("../task-occurrences/task-occurrence.service.js", () => ({
  taskOccurrenceService,
}));

const { checkService } = await import("./check.service.js");

const ORG_ID = "00000000-0000-4000-8000-0000000000a1";
const LOCATION_ID = "00000000-0000-4000-8000-0000000000b1";
const FORM_ID = "00000000-0000-4000-8000-0000000000d1";
const ELSEWHERE_TEMPLATE_ID = "00000000-0000-4000-8000-0000000000f1";
const scope = {
  organizationId: ORG_ID,
  locationId: LOCATION_ID,
  timeZone: "Europe/Sofia",
};

const dbHandle: { transaction: (fn: (tx: unknown) => unknown) => unknown } = {
  transaction: (fn) => fn(dbHandle),
};
const db = dbHandle as never;

const definition: FormDefinition = {
  fields: [{ id: "done", type: "checkbox", label: "Done", required: true }],
  correctiveAction: "required_on_fail",
};
const UPDATED_AT = new Date("2026-10-01T00:00:00Z");

function stored(overrides: { onDemand?: boolean } = {}) {
  return {
    form: {
      id: FORM_ID,
      organizationId: ORG_ID,
      name: "Cleaning",
      category: "cleaning",
      appliesTo: "location",
      onDemand: overrides.onDemand ?? false,
      archivedAt: null,
      createdAt: UPDATED_AT,
      updatedAt: UPDATED_AT,
    },
    latestVersion: {
      id: "00000000-0000-4000-8000-0000000000e1",
      formId: FORM_ID,
      organizationId: ORG_ID,
      version: 1,
      definition,
      hasMeasurement: false,
      createdAt: UPDATED_AT,
    },
  };
}

function save(overrides: Partial<UpdateCheckInput> = {}): UpdateCheckInput {
  return {
    name: "Cleaning",
    category: "cleaning",
    appliesTo: "location",
    onDemand: false,
    definition,
    schedules: [],
    base: { updatedAt: UPDATED_AT.toISOString(), schedules: [] },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  formRepository.findActiveWithLatestVersion.mockResolvedValue(stored());
  formRepository.findActiveTemplateIdsByForm.mockResolvedValue([
    ELSEWHERE_TEMPLATE_ID,
  ]);
  formRepository.archiveActiveTemplatesByForm.mockResolvedValue([
    ELSEWHERE_TEMPLATE_ID,
  ]);
  taskTemplateRepository.findActiveVersionsByFormAndLocation.mockResolvedValue(
    [],
  );
  taskTemplateRepository.findActiveTargetIdsAtLocation.mockResolvedValue(
    new Set(),
  );
  taskTemplateRepository.archiveManyByIdsAndLocation.mockResolvedValue([]);
  taskTemplateRepository.findManyActiveWithFormByFormAndLocation.mockResolvedValue(
    [],
  );
  taskTemplateRepository.findTargetsByTemplateIds.mockResolvedValue([]);
});

describe("checkService.delete", () => {
  it("archives the check and reconciles the schedules it stopped", async () => {
    formRepository.archiveActive.mockResolvedValue(true);

    await checkService.delete(db, scope, FORM_ID);

    expect(formRepository.archiveActive).toHaveBeenCalledWith(
      db,
      ORG_ID,
      FORM_ID,
    );
    expect(taskOccurrenceService.reconcileTemplateIds).toHaveBeenCalledWith(
      db,
      { templateIds: [ELSEWHERE_TEMPLATE_ID], timeZone: scope.timeZone },
    );
  });

  it("is not found when there is no active check", async () => {
    formRepository.archiveActive.mockResolvedValue(false);

    await expect(
      checkService.delete(db, scope, FORM_ID),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(formRepository.archiveActiveTemplatesByForm).not.toHaveBeenCalled();
  });
});

describe("checkService.update", () => {
  it("renames the upcoming checks of every schedule when the name changes", async () => {
    await checkService.update(db, scope, FORM_ID, save({ name: "Deep clean" }));

    expect(taskOccurrenceService.reconcileTemplateIds).toHaveBeenCalledWith(
      db,
      { templateIds: [ELSEWHERE_TEMPLATE_ID], timeZone: scope.timeZone },
    );
  });

  it("leaves upcoming checks alone when neither the name nor the fields changed", async () => {
    await checkService.update(db, scope, FORM_ID, save());

    expect(formRepository.findActiveTemplateIdsByForm).not.toHaveBeenCalled();
    expect(taskOccurrenceService.reconcileTemplateIds).toHaveBeenCalledWith(
      db,
      { templateIds: [], timeZone: scope.timeZone },
    );
  });

  it("stops every schedule when the check switches to logging when needed", async () => {
    await checkService.update(db, scope, FORM_ID, save({ onDemand: true }));

    expect(formRepository.archiveActiveTemplatesByForm).toHaveBeenCalledWith(
      db,
      FORM_ID,
    );
    expect(taskOccurrenceService.reconcileTemplateIds).toHaveBeenCalledWith(
      db,
      { templateIds: [ELSEWHERE_TEMPLATE_ID], timeZone: scope.timeZone },
    );
  });

  it("stops nothing for a check already logged when needed", async () => {
    formRepository.findActiveWithLatestVersion.mockResolvedValue(
      stored({ onDemand: true }),
    );

    await checkService.update(db, scope, FORM_ID, save({ onDemand: true }));

    expect(formRepository.archiveActiveTemplatesByForm).not.toHaveBeenCalled();
  });

  it("is not found for an archived or foreign check", async () => {
    formRepository.findActiveWithLatestVersion.mockResolvedValue(null);

    await expect(
      checkService.update(db, scope, FORM_ID, save()),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
