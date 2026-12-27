import { API_ERROR_CODE } from "@haccp/shared";
import { expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { seedOrganization } from "./harness/fixtures.js";
import { apiRequest, asAdmin } from "./harness/request.js";

it.each([
  ["a form it can't read", { "content-type": "multipart/form-data" }],
  ["something that is no form", { "content-type": "text/plain" }],
])("refuses a logo sent as %s", async (_, headers) => {
  const org = await seedOrganization(db, { slug: "logo" });

  const response = await apiRequest("/organizations/current/logo", {
    method: "PUT",
    actor: asAdmin(org),
    headers,
    body: "not a form",
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: API_ERROR_CODE.VALIDATION,
  });
});
