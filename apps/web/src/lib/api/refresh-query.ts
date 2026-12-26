import type { QueryClient, QueryKey } from "@tanstack/react-query";

export async function refreshQuery(
  queryClient: QueryClient,
  queryKey: QueryKey,
): Promise<void> {
  // A fetch in flight may predate the change, and invalidating alone keeps a first load running.
  await queryClient.cancelQueries({ queryKey, exact: true });
  // Several components ask at once: the first starts the fetch and the others join it.
  await queryClient.invalidateQueries(
    { queryKey, exact: true },
    { cancelRefetch: false },
  );
}
