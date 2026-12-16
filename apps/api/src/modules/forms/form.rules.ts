import {
  API_ERROR_CODE,
  changedParameterFieldIds,
  type FormDefinition,
} from "@haccp/shared";
import type { DbClient } from "../../core/db/client.js";
import { ConflictError, InternalError } from "../../core/errors/app-errors.js";
import {
  formRepository,
  type FormWithLatestVersion,
} from "./form.repository.js";

export function nameExists(): ConflictError {
  return new ConflictError("A form with this name already exists", {
    code: API_ERROR_CODE.FORM_NAME_EXISTS,
  });
}

/** jsonb hands keys back in its own order, so equality is checked on a key-sorted encoding. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : inner,
  );
}

/** Publishes the definition as the next version unless it matches the latest; true when it did. */
export async function publishIfChanged(
  tx: DbClient,
  current: FormWithLatestVersion,
  definition: FormDefinition,
): Promise<boolean> {
  if (
    canonicalJson(current.latestVersion.definition) ===
    canonicalJson(definition)
  ) {
    return false;
  }

  const switchedFieldIds = changedParameterFieldIds(
    current.latestVersion.definition,
    definition,
  );
  if (switchedFieldIds.length > 0) {
    throw new ConflictError(
      "A published measurement keeps what it measures; add a new field instead",
      {
        code: API_ERROR_CODE.FORM_FIELD_PARAMETER_CHANGED,
        details: { fieldIds: switchedFieldIds },
      },
    );
  }

  const version = await formRepository.insertVersion(tx, {
    formId: current.form.id,
    locationId: current.form.locationId,
    organizationId: current.form.organizationId,
    version: current.latestVersion.version + 1,
    definition,
  });
  if (!version) throw new InternalError("Failed to create form version");

  return true;
}
