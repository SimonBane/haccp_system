import { getLocalizedPath } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { routing, splitLocalizedPath } from "./routing";

describe("splitLocalizedPath", () => {
  it.each(routing.locales)("undoes the prefix of %s", (locale) => {
    for (const path of ["/", "/dashboard", "/dashboard/checks/new"]) {
      expect(splitLocalizedPath(getLocalizedPath(locale, path))).toEqual({
        locale,
        path,
      });
    }
  });

  it("reads an address without a trailing slash as the start page", () => {
    expect(splitLocalizedPath("/en")).toEqual({ locale: "en", path: "/" });
  });

  it("leaves a name that only starts like a language alone", () => {
    expect(splitLocalizedPath("/entry")).toEqual({
      locale: "bg",
      path: "/entry",
    });
  });
});
