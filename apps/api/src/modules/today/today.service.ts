import type { TodayResponse } from "@haccp/shared";
import { isValidTimeZone, currentInstant } from "@haccp/shared";
import type { Db } from "../../core/db/client.js";
import { InternalError } from "../../core/errors/app-errors.js";
import { toCheckVersionSummaryMap } from "../checks/check.mapper.js";
import { checkRepository } from "../checks/check.repository.js";
import { targetRepository } from "../targets/target.repository.js";
import {
  sortItemsByScheduledTime,
  toTodayEntryItem,
  toTodayOnDemandCheck,
  toTodayCheckItem,
} from "./today.mapper.js";
import { todayRepository } from "./today.repository.js";

export const todayService = {
  async getToday(
    db: Db,
    locationId: string,
    date: string,
    currentUserId: string,
    timeZone: string,
  ): Promise<TodayResponse> {
    if (!isValidTimeZone(timeZone)) {
      throw new InternalError("Organization timezone configuration is invalid");
    }

    const now = currentInstant();

    const [rows, entryRows, onDemandRows, items] = await Promise.all([
      todayRepository.findOccurrencesWithRecords(db, locationId, date),
      todayRepository.findOnDemandEntries(db, locationId, date),
      checkRepository.findManyActiveOnDemandWithLatestVersion(db, locationId),
      targetRepository.findActiveItemsByLocation(db, locationId),
    ]);

    const onDemandChecks = onDemandRows.map(toTodayOnDemandCheck);

    const sections: TodayResponse["sections"] = {
      morning: [],
      afternoon: [],
      evening: [],
    };

    const versionRows = await checkRepository.findVersionSummariesByIds(db, [
      ...new Set([
        ...rows.map((row) => row.checkVersionId),
        ...entryRows.map((row) => row.checkVersionId),
        ...onDemandChecks.map((check) => check.checkVersionId),
      ]),
    ]);

    for (const row of rows) {
      const item = toTodayCheckItem(row, now);
      sections[item.timeSlot].push(item);
    }

    return {
      date,
      locationId,
      currentUserId,
      checkVersions: toCheckVersionSummaryMap(versionRows),
      sections: {
        morning: sortItemsByScheduledTime(sections.morning),
        afternoon: sortItemsByScheduledTime(sections.afternoon),
        evening: sortItemsByScheduledTime(sections.evening),
      },
      onDemand: {
        checks: onDemandChecks,
        items: items.map(({ targetId, targetLabel, limits }) => ({
          targetId,
          targetName: targetLabel,
          limits,
        })),
        entries: entryRows.map(toTodayEntryItem),
      },
    };
  },
};
