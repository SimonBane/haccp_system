import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  type UpdateNotificationSettings,
  type WorkingHours,
} from "@haccp/shared";
import {
  MutationObserver,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyUpdate,
  refreshSettingsOnPing,
  settingsMutationOptions,
} from "./settings-cache.js";

const KEY = ["notification-settings", "ada"];
const PAUSED_UNTIL = "2026-01-15T10:00:00.000Z";

const hours = (from: string): WorkingHours => ({
  monday: { from, to: "17:00" },
  tuesday: null,
  wednesday: null,
  thursday: null,
  friday: null,
  saturday: null,
  sunday: null,
});

const settings = (
  change: Partial<NotificationSettings> = {},
): NotificationSettings => ({ ...DEFAULT_NOTIFICATION_SETTINGS, ...change });

const settled = () =>
  vi.isFakeTimers()
    ? vi.advanceTimersByTimeAsync(1)
    : new Promise((resolve) => setTimeout(resolve, 0));

type Request<T> = {
  answer: (value: T) => void;
  fail: () => void;
};

/** Requests answered by hand. */
function requestLog<T>() {
  const log: Request<T>[] = [];
  const send = () =>
    new Promise<T>((answer, reject) =>
      log.push({ answer, fail: () => reject(new Error("down")) }),
    );
  return { log, send };
}

/** A mounted settings query, loaded, with its requests and changes answered by hand. */
async function loaded(initial = settings()) {
  const client = new QueryClient();
  const reads = requestLog<NotificationSettings>();
  const sends = requestLog<NotificationSettings>();
  new QueryObserver<NotificationSettings>(client, {
    queryKey: KEY,
    queryFn: reads.send,
    retry: false,
  }).subscribe(() => {});
  reads.log[0]?.answer(initial);
  await settled();

  async function start<V>(
    variables: V,
    preview?: (current: NotificationSettings, v: V) => NotificationSettings,
  ) {
    const mutation = new MutationObserver(
      client,
      settingsMutationOptions<V>(client, KEY, { send: sends.send, preview }),
    );
    void mutation.mutate(variables).catch(() => {});
    await settled();
  }

  return {
    client,
    reads: reads.log,
    sends: sends.log,
    data: () => client.getQueryData<NotificationSettings>(KEY),
    start,
    change: (variables: UpdateNotificationSettings) =>
      start(variables, applyUpdate),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("applyUpdate", () => {
  it.each([true, false])(
    "ends the pause in the preview when enabled is sent as %s",
    (enabled) => {
      const paused = settings({ pausedUntil: PAUSED_UNTIL });

      expect(applyUpdate(paused, { enabled })).toEqual(settings({ enabled }));
    },
  );

  it("keeps the pause when only the working hours change", () => {
    const paused = settings({
      workingHours: hours("08:00"),
      pausedUntil: PAUSED_UNTIL,
    });

    expect(applyUpdate(paused, { workingHours: null })).toEqual(
      settings({ pausedUntil: PAUSED_UNTIL }),
    );
  });
});

describe("settingsMutationOptions", () => {
  it("shows a change at once, and goes back when it fails", async () => {
    const { reads, sends, data, change } = await loaded();

    await change({ enabled: false });
    expect(data()).toEqual(settings({ enabled: false }));

    sends[0]?.fail();
    await settled();

    expect(data()).toEqual(settings());
    expect(reads).toHaveLength(2);
  });

  it("shows a change without a preview only once it is answered", async () => {
    const { reads, sends, data, start } = await loaded();
    const answer = settings({ pausedUntil: PAUSED_UNTIL });

    await start({ until: "hour" });
    expect(data()).toEqual(settings());

    sends[0]?.answer(answer);
    await settled();

    expect(data()).toEqual(answer);
    expect(reads).toHaveLength(1);
  });

  it.each([
    [50, 10],
    [10, 50],
  ])(
    "ends on the last of two quick changes, when they take %s and %s ms",
    async (...delays) => {
      vi.useFakeTimers();
      const client = new QueryClient();
      let server = settings();
      client.setQueryData(KEY, server);
      const send = vi.fn(async (variables: UpdateNotificationSettings) => {
        const delay = delays[send.mock.calls.length - 1];
        await new Promise((resolve) => setTimeout(resolve, delay));
        server = applyUpdate(server, variables);
        return server;
      });
      const options = settingsMutationOptions(client, KEY, {
        send,
        preview: applyUpdate,
      });

      for (const from of ["08:00", "09:00"]) {
        void new MutationObserver(client, options).mutate({
          workingHours: hours(from),
        });
      }
      await vi.runAllTimersAsync();

      const last = settings({ workingHours: hours("09:00") });
      expect(send).toHaveBeenCalledTimes(2);
      expect(server).toEqual(last);
      expect(client.getQueryData(KEY)).toEqual(last);
    },
  );

  it("keeps a later change on screen while an earlier one is answered", async () => {
    const { sends, data, change } = await loaded();

    await change({ workingHours: hours("08:00") });
    await change({ workingHours: hours("09:00") });
    expect(data()).toEqual(settings({ workingHours: hours("09:00") }));
    expect(sends).toHaveLength(1);

    sends[0]?.answer(settings({ workingHours: hours("08:00") }));
    await settled();
    expect(data()).toEqual(settings({ workingHours: hours("09:00") }));

    const answer = settings({
      workingHours: hours("09:00"),
      pausedUntil: PAUSED_UNTIL,
    });
    sends[1]?.answer(answer);
    await settled();
    expect(data()).toEqual(answer);
  });

  it("keeps a later change when an earlier one fails", async () => {
    const { reads, sends, data, change } = await loaded();

    await change({ workingHours: hours("08:00") });
    await change({ workingHours: hours("09:00") });
    sends[0]?.fail();
    await settled();

    expect(data()).toEqual(settings({ workingHours: hours("09:00") }));
    expect(reads).toHaveLength(1);

    sends[1]?.answer(settings({ workingHours: hours("09:00") }));
    await settled();

    expect(data()).toEqual(settings({ workingHours: hours("09:00") }));
  });

  it("goes back to before a later change that fails, and asks again", async () => {
    const { reads, sends, data, change } = await loaded();

    await change({ workingHours: hours("08:00") });
    await change({ enabled: false });
    sends[0]?.answer(settings({ workingHours: hours("08:00") }));
    await settled();
    sends[1]?.fail();
    await settled();

    expect(data()).toEqual(settings({ workingHours: hours("08:00") }));
    expect(reads).toHaveLength(2);
  });

  it("is not overwritten by a refetch already in flight", async () => {
    const { client, reads, sends, data, change } = await loaded();
    void client.refetchQueries({ queryKey: KEY });
    await change({ enabled: false });
    reads[1]?.answer(settings());
    await settled();
    expect(data()).toEqual(settings({ enabled: false }));

    // As on coming back to the tab while the change is still on its way.
    void client.refetchQueries({ queryKey: KEY });
    sends[0]?.answer(settings({ enabled: false }));
    await settled();
    reads[2]?.answer(settings());
    await settled();

    expect(data()).toEqual(settings({ enabled: false }));
  });
});

describe("refreshSettingsOnPing", () => {
  it("ignores a ping while a change is under way, and refreshes after it", async () => {
    const { client, reads, sends, data, change } = await loaded();
    await change({ enabled: false });

    void refreshSettingsOnPing(client, KEY);
    await settled();
    expect(reads).toHaveLength(1);

    sends[0]?.answer(settings({ enabled: false }));
    await settled();
    void refreshSettingsOnPing(client, KEY);
    await settled();

    expect(reads).toHaveLength(2);
    reads[1]?.answer(settings({ pausedUntil: PAUSED_UNTIL }));
    await settled();
    expect(data()).toEqual(settings({ pausedUntil: PAUSED_UNTIL }));
  });
});
