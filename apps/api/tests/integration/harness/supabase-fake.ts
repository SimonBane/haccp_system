import { TEST_SUPABASE_SECRET_KEY, TEST_SUPABASE_URL } from "./test-env.js";

const BROADCAST_URL = `${TEST_SUPABASE_URL}/realtime/v1/api/broadcast`;

type LiveMessage = {
  topic: string;
  event: string;
  payload: object;
  private: boolean;
};

/** The messages of each request, in order. */
const requests: LiveMessage[][] = [];
/** Calls to anywhere else; the setup file fails the test on them. */
const strays: string[] = [];
let held: Promise<void> | null = null;

/** Supabase's broadcast endpoint, standing in for `fetch`. */
async function fakeFetch(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url !== BROADCAST_URL || init?.method !== "POST") {
    strays.push(url);
    throw new Error(`Integration tests don't reach the network: ${url}`);
  }
  if (new Headers(init.headers).get("apikey") !== TEST_SUPABASE_SECRET_KEY) {
    return new Response(null, { status: 401 });
  }

  requests.push(
    (JSON.parse(init.body as string) as { messages: LiveMessage[] }).messages,
  );
  await held;
  return new Response(null, { status: 202 });
}

export const supabaseFake = {
  requests,
  strays,
  fetch: fakeFetch,

  /** Leaves requests unanswered until the returned function is called. */
  hold(): () => void {
    let release!: () => void;
    held = new Promise((resolve) => {
      release = () => {
        held = null;
        resolve();
      };
    });
    return release;
  },

  /** For the middle of a test, where a stray call must still count. */
  clearRequests(): void {
    requests.length = 0;
  },

  reset(): void {
    requests.length = 0;
    strays.length = 0;
    held = null;
  },
};
