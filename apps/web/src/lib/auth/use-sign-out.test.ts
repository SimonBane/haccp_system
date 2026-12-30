import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSignOut } from "@/lib/auth/use-sign-out";

const clerk = vi.hoisted(() => ({
  signOut: vi.fn<(done: () => void) => Promise<void>>(),
}));
const leaveApp = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/leave-app", () => ({ leaveApp }));

vi.mock("@clerk/nextjs", () => ({
  useClerk: () => clerk,
  useAuth: () => ({ getToken: () => Promise.resolve("token") }),
}));
vi.mock("next-intl", () => ({ useLocale: () => "en" }));

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/device";

/** Each menu that opens mounts its own button. */
function mountButton(): () => Promise<void> {
  let signOut: (() => Promise<void>) | undefined;
  function Button() {
    signOut = useSignOut();
    return null;
  }
  renderToString(createElement(Button));
  if (!signOut) throw new Error("Not rendered");
  return signOut;
}

const unsubscribe = vi.fn();
const fetchApi = vi.fn<typeof globalThis.fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  clerk.signOut.mockReset().mockResolvedValue(undefined);
  leaveApp.mockReset();
  unsubscribe.mockReset().mockResolvedValue(true);
  fetchApi
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
  vi.stubGlobal("fetch", fetchApi);
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: () =>
        Promise.resolve({
          pushManager: {
            getSubscription: () =>
              Promise.resolve({ endpoint: ENDPOINT, unsubscribe }),
          },
        }),
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useSignOut", () => {
  it("removes this device, then signs out to the sign-in page", async () => {
    clerk.signOut.mockImplementation(() => {
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(fetchApi).toHaveBeenCalledTimes(1);
      return Promise.resolve();
    });

    await mountButton()();

    const [url, init] = fetchApi.mock.calls[0] ?? [];
    expect(url).toMatch(/\/push-subscriptions$/);
    expect(init).toMatchObject({
      method: "DELETE",
      body: JSON.stringify({ endpoint: ENDPOINT }),
    });
    // A full page load: Clerk's own redirect would leave what was typed in the page.
    expect(leaveApp).not.toHaveBeenCalled();
    clerk.signOut.mock.lastCall?.[0]();
    expect(leaveApp).toHaveBeenCalledExactlyOnceWith("en", "/sign-in");
  });

  it.each([
    [
      "the API refuses",
      () => Promise.resolve(new Response(null, { status: 403 })),
    ],
    ["the device is offline", () => Promise.reject(new TypeError("offline"))],
    ["the API never answers", () => new Promise<Response>(() => undefined)],
  ])("signs out within 3 seconds when %s", async (_case, answer) => {
    fetchApi.mockImplementation(answer);

    const signingOut = mountButton()();
    await vi.advanceTimersByTimeAsync(3_000);
    await signingOut;

    expect(clerk.signOut).toHaveBeenCalledTimes(1);
  });

  it("starts once for two taps, also from a menu opened again", async () => {
    await Promise.all([mountButton()(), mountButton()()]);

    expect(fetchApi).toHaveBeenCalledTimes(1);
    expect(clerk.signOut).toHaveBeenCalledTimes(1);
  });

  it("can be tried again after it failed", async () => {
    clerk.signOut.mockRejectedValueOnce(new Error("offline"));
    await expect(mountButton()()).rejects.toThrow("offline");

    await mountButton()();

    expect(clerk.signOut).toHaveBeenCalledTimes(2);
  });
});
