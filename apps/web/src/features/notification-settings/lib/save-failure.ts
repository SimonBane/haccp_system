import {
  skipToken,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";

/** A failed change whose control had gone on a phone, waiting for a popup to show it. */
export type KeptFailure = { error: Error; viewer?: symbol };

export const failureKey = (queryKey: QueryKey) => [...queryKey, "failure"];

/** For whoever watches: the default gc time would drop one still to be shown. */
export function failureQueryOptions(queryKey: QueryKey) {
  return {
    queryKey: failureKey(queryKey),
    queryFn: skipToken,
    gcTime: Infinity,
  } as const;
}

/** An element a failure is read in or beside. */
export type Readable = {
  isConnected: boolean;
  closest: (selector: string) => unknown;
} | null;

/** In the document, and not in a popup on its way out. */
export function canBeRead(element: Readable): boolean {
  // Base UI marks a closing popup so, and keeps it for the animation.
  return Boolean(element?.isConnected) && !element?.closest("[data-closed]");
}

const toldElsewhere = new WeakSet<Error>();

/** A control that stays mounted keeps its error, which must not be told twice. */
export function shownBeside(error: Error | null): Error | null {
  return error && !toldElsewhere.has(error) ? error : null;
}

/** For a failure whose control has gone. */
export function tellElsewhere(
  queryClient: QueryClient,
  queryKey: QueryKey,
  error: Error,
  { isPhone, toast }: { isPhone: boolean; toast: (error: Error) => void },
): void {
  toldElsewhere.add(error);
  if (!isPhone) {
    toast(error);
    return;
  }
  const key = failureKey(queryKey);
  // Nothing may be watching yet.
  queryClient.setQueryDefaults(key, { gcTime: Infinity });
  queryClient.setQueryData<KeptFailure>(key, { error });
}

/** What the popup known as `viewer` shows of it: nothing unless it claimed it. */
export function failureFor(
  kept: KeptFailure | null | undefined,
  viewer: symbol,
): Error | null {
  return kept?.viewer === viewer ? kept.error : null;
}

export function claimFailure(
  queryClient: QueryClient,
  queryKey: QueryKey,
  viewer: symbol,
  element: Readable,
): void {
  const key = failureKey(queryKey);
  const kept = queryClient.getQueryData<KeptFailure | null>(key);
  if (kept && !kept.viewer && canBeRead(element)) {
    queryClient.setQueryData<KeptFailure>(key, { ...kept, viewer });
  }
}

export function forgetFailure(
  queryClient: QueryClient,
  queryKey: QueryKey,
): void {
  // Set, not removed: a popup showing it has to hear.
  queryClient.setQueryData<KeptFailure | null>(failureKey(queryKey), (kept) =>
    kept ? null : kept,
  );
}

/** `queryKey` is the settings key of the person signed in now: root, then person. */
export function forgetOthersFailures(
  queryClient: QueryClient,
  [root, person]: QueryKey,
): void {
  queryClient.removeQueries({
    predicate: ({ queryKey: [first, owner, last] }) =>
      first === root && owner !== person && last === "failure",
  });
}
