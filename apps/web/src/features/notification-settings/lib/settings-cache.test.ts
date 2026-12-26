import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  type UpdateNotificationSettings,
  type WorkingHours,
} from "@haccp/shared";
import {
  focusManager,
  MutationObserver,
  onlineManager,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyPause,
  applyResume,
  applyUpdate,
  refreshSettingsOnPing,
  settingsMutationOptions,
  settingsRefetchOptions,
} from "./settings-cache.js";
import { failureKey, tellElsewhere } from "./save-failure.js";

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

/** A control's element: in the document, in a popup that may be closing. */
function element() {
  return {
    isConnected: true,
    closing: false,
    closest() {
      return this.closing ? this : null;
    },
  };
}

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
  const observe = () =>
    new QueryObserver<NotificationSettings>(client, {
      queryKey: KEY,
      queryFn: reads.send,
      retry: false,
      // Stale at once, so every trigger would read again.
      ...settingsRefetchOptions(client, KEY),
    }).subscribe(() => {});
  observe();
  reads.log[0]?.answer(initial);
  await settled();
  const person = { signedIn: true };
  const rejected: unknown[] = [];
  /** The element of whichever control is on screen. */
  const control = { current: element() };
  const gone: unknown[] = [];

  async function start<V>(
    variables: V,
    preview?: (current: NotificationSettings, v: V) => NotificationSettings,
  ) {
    const mutation = new MutationObserver(
      client,
      settingsMutationOptions<V>(client, KEY, {
        send: sends.send,
        preview,
        isCurrent: () => person.signedIn,
        control: () => control.current,
        whenGone: (error) => gone.push(error),
      }),
    );
    void mutation.mutate(variables).catch((error) => rejected.push(error));
    await settled();
  }

  return {
    client,
    reads: reads.log,
    sends: sends.log,
    person,
    rejected,
    control,
    gone,
    observe,
    data: () => client.getQueryData<NotificationSettings>(KEY),
    start,
    change: (variables: UpdateNotificationSettings) =>
      start(variables, applyUpdate),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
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
    expect(reads).toHaveLength(2);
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
        isCurrent: () => true,
        control: () => null,
        whenGone: () => {},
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

    sends[0]?.answer(
      settings({ workingHours: hours("08:00"), pausedUntil: PAUSED_UNTIL }),
    );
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

    const answer = settings({
      workingHours: hours("09:00"),
      pausedUntil: PAUSED_UNTIL,
    });
    sends[1]?.answer(answer);
    await settled();

    expect(data()).toEqual(answer);
    expect(reads).toHaveLength(2);
  });

  it("goes back to before a later change that fails, and asks again", async () => {
    const { reads, sends, data, change } = await loaded();

    await change({ workingHours: hours("08:00") });
    await change({ enabled: false });
    const accepted = settings({
      workingHours: hours("08:00"),
      pausedUntil: PAUSED_UNTIL,
    });
    sends[0]?.answer(accepted);
    await settled();
    sends[1]?.fail();
    await settled();

    expect(data()).toEqual(accepted);
    expect(reads).toHaveLength(2);
  });

  it("goes back to the original when both changes and the refetch fail", async () => {
    const { reads, sends, data, change } = await loaded();

    await change({ enabled: false });
    await change({ workingHours: hours("09:00") });
    sends[0]?.fail();
    await settled();
    sends[1]?.fail();
    await settled();
    reads[1]?.fail();
    await settled();

    expect(data()).toEqual(settings());
  });

  it("keeps an accepted answer when a later change and the refetch fail", async () => {
    const { reads, sends, data, start, change } = await loaded();
    const accepted = settings({ pausedUntil: PAUSED_UNTIL });

    await start({ until: "hour" });
    await change({ workingHours: hours("09:00") });
    sends[0]?.answer(accepted);
    await settled();
    sends[1]?.fail();
    await settled();
    reads[1]?.fail();
    await settled();

    expect(data()).toEqual(accepted);
  });

  it("goes back to what was read since the changes before", async () => {
    const { reads, sends, data, change } = await loaded();
    await change({ enabled: false });
    sends[0]?.answer(settings({ enabled: false }));
    await settled();
    // Changed on another device meanwhile.
    const elsewhere = settings({ workingHours: hours("10:00") });
    reads[1]?.answer(elsewhere);
    await settled();

    await change({ enabled: false });
    sends[1]?.fail();
    await settled();
    reads[2]?.fail();
    await settled();

    expect(data()).toEqual(elsewhere);
  });

  it("does not send a queued change once someone else has signed in", async () => {
    const { sends, person, rejected, data, change } = await loaded();
    await change({ workingHours: hours("08:00") });
    await change({ enabled: false });

    person.signedIn = false;
    sends[0]?.answer(settings({ workingHours: hours("08:00") }));
    await settled();

    expect(sends).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(data()).toEqual(settings({ workingHours: hours("08:00") }));
  });

  it("fails at once without a connection, before anything is sent", async () => {
    // The request would wait about 15 s for a token: here it is never answered.
    const { sends, rejected, data, change } = await loaded();
    vi.stubGlobal("navigator", { onLine: false });
    onlineManager.setOnline(false);

    await change({ enabled: false });

    expect(sends).toHaveLength(0);
    expect(rejected).toEqual([expect.objectContaining({ kind: "network" })]);
    expect(data()).toEqual(settings());
  });

  it("leaves a failure to the control that asked while it is there", async () => {
    const { sends, gone, change } = await loaded();

    await change({ enabled: false });
    sends[0]?.fail();
    await settled();

    expect(gone).toEqual([]);
  });

  it("tells a failure elsewhere once its control has gone", async () => {
    const { sends, control, gone, change } = await loaded();

    await change({ enabled: false });
    control.current.isConnected = false;
    sends[0]?.fail();
    await settled();

    expect(gone).toHaveLength(1);
  });

  it("tells a failure elsewhere while its popup is closing", async () => {
    const { sends, control, gone, change } = await loaded();

    await change({ enabled: false });
    // Still in the document, for the closing animation.
    control.current.closing = true;
    sends[0]?.fail();
    await settled();

    expect(gone).toHaveLength(1);
  });

  it("is not taken in by the same control opened again", async () => {
    const { sends, control, gone, change } = await loaded();

    await change({ enabled: false });
    control.current.isConnected = false;
    control.current = element();
    sends[0]?.fail();
    await settled();

    expect(gone).toHaveLength(1);
  });

  it("says nothing of a failure to whoever signed in since", async () => {
    const { sends, person, control, gone, change } = await loaded();

    await change({ enabled: false });
    control.current.isConnected = false;
    person.signedIn = false;
    sends[0]?.fail();
    await settled();

    expect(gone).toEqual([]);
  });

  it("forgets a kept failure when a later change succeeds", async () => {
    const { client, sends, change } = await loaded();
    tellElsewhere(client, KEY, new Error("down"), {
      isPhone: true,
      toast: () => {},
    });

    await change({ enabled: false });
    sends[0]?.answer(settings({ enabled: false }));
    await settled();

    expect(client.getQueryData(failureKey(KEY))).toBeNull();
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

describe("pause and resume previews", () => {
  // Saturday, 16:44 in Sofia.
  const NOW = new Date("2026-12-26T14:44:00Z");
  const IN_AN_HOUR = "2026-12-26T15:44:00.000Z";
  const preview = applyPause("Europe/Sofia");
  const sunday: WorkingHours = {
    ...hours("09:00"),
    sunday: { from: "08:30", to: "17:00" },
  };

  beforeEach(() => vi.setSystemTime(NOW));

  it.each([
    ["for an hour", { until: "hour" }, null, IN_AN_HOUR],
    [
      "until tomorrow at 6:00 without working hours",
      { until: "tomorrow" },
      null,
      "2026-12-27T04:00:00.000Z",
    ],
    [
      "until tomorrow's first working minute",
      { until: "tomorrow" },
      sunday,
      "2026-12-27T06:30:00.000Z",
    ],
    [
      "until tomorrow at 6:00 when tomorrow is not worked",
      { until: "tomorrow" },
      hours("09:00"),
      "2026-12-27T04:00:00.000Z",
    ],
    [
      "until the chosen moment",
      { until: "moment", date: "2026-12-28", time: "09:30" },
      null,
      "2026-12-28T07:30:00.000Z",
    ],
  ] as const)("pauses %s", (_name, choice, workingHours, pausedUntil) => {
    expect(preview(settings({ workingHours }), choice)).toEqual(
      settings({ workingHours, pausedUntil }),
    );
  });

  it.each([
    ["has passed", "2026-12-26", "16:30"],
    ["is over a year ahead", "2027-12-27", "09:00"],
  ])("changes nothing for a moment that %s", (_name, date, time) => {
    const before = settings({ pausedUntil: IN_AN_HOUR });

    expect(preview(before, { until: "moment", date, time })).toBe(before);
  });

  it("ends the pause on resume, and keeps the rest", () => {
    const paused = settings({
      workingHours: sunday,
      pausedUntil: IN_AN_HOUR,
    });

    expect(applyResume(paused)).toEqual(settings({ workingHours: sunday }));
  });

  it("shows the pause at once, then the end the API answers with", async () => {
    const { sends, data, start } = await loaded();

    await start({ until: "hour" }, preview);
    expect(data()).toEqual(settings({ pausedUntil: IN_AN_HOUR }));

    const answer = settings({ pausedUntil: "2026-12-26T15:44:02.000Z" });
    sends[0]?.answer(answer);
    await settled();

    expect(data()).toEqual(answer);
  });

  it("goes back when the pause fails", async () => {
    const { sends, data, start } = await loaded();

    await start({ until: "hour" }, preview);
    sends[0]?.fail();
    await settled();

    expect(data()).toEqual(settings());
  });

  it("shows the resume at once, and the pause again when it fails", async () => {
    const paused = settings({ pausedUntil: IN_AN_HOUR });
    const { sends, data, start } = await loaded(paused);

    await start(undefined, applyResume);
    expect(data()).toEqual(settings());

    sends[0]?.fail();
    await settled();

    expect(data()).toEqual(paused);
  });
});

describe("settingsRefetchOptions", () => {
  const comeBack = () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  };
  const reconnect = () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  };

  it.each([
    ["the tab is shown again", comeBack],
    ["the connection returns", reconnect],
  ])("reads again when %s", async (_when, trigger) => {
    const { client, reads } = await loaded();
    client.mount();

    trigger();
    await settled();
    client.unmount();

    expect(reads).toHaveLength(2);
  });

  it.each([
    ["the tab is shown again", comeBack],
    ["the connection returns", reconnect],
  ])(
    "does not read over a change under way when %s",
    async (_when, trigger) => {
      const { client, reads, data, change } = await loaded();
      client.mount();
      await change({ enabled: false });

      trigger();
      await settled();
      client.unmount();

      expect(reads).toHaveLength(1);
      expect(data()).toEqual(settings({ enabled: false }));
    },
  );

  it("does not read over a change under way when a popup opens", async () => {
    const { reads, observe, start } = await loaded();
    await start({ until: "hour" });

    observe();
    await settled();

    expect(reads).toHaveLength(1);
  });
});

describe("refreshSettingsOnPing", () => {
  it("leads to exactly one read after the change, when pinged during it", async () => {
    const { client, reads, sends, data, change } = await loaded();
    await change({ enabled: false });

    void refreshSettingsOnPing(client, KEY);
    await settled();
    expect(reads).toHaveLength(1);

    sends[0]?.answer(settings({ enabled: false }));
    await settled();
    expect(reads).toHaveLength(2);
    reads[1]?.answer(settings({ pausedUntil: PAUSED_UNTIL }));
    await settled();
    expect(data()).toEqual(settings({ pausedUntil: PAUSED_UNTIL }));

    void refreshSettingsOnPing(client, KEY);
    await settled();
    expect(reads).toHaveLength(3);
  });
});
