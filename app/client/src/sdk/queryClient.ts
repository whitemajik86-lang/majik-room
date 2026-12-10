// Shared TanStack Query client — standalone replacement for
// `spaceQueryClient` from `@hatch/space-sdk/client`.
//
// Same defaults the app was built against: queries retry only retryable
// action errors with bounded jittered backoff, stay fresh for 30s, and do
// not refetch on window focus. After a mutation, queries invalidate
// automatically (a full invalidate when the mutation has no onSuccess /
// onSettled of its own, so fresh data is refetched; a refetchType: "none"
// invalidate otherwise, so the mutation's own handlers stay in charge).
// A mutation with no onError / onSettled of its own shows its failure as a
// short notice at the bottom of the page, so a save with no handler is
// never silent.
//
// Dropped: the Muse host's cross-viewer invalidation bridge and the audit
// settle probe — both only exist inside Muse.

import { MutationCache, QueryClient } from "@tanstack/react-query";
import { actionRetryDelay, shouldRetryAction } from "./actionClient";
import { showFailureNotice } from "./failure-notice";

export { setFailureNoticeText } from "./failure-notice";

export const spaceQueryClient = new QueryClient({
  mutationCache: new MutationCache({
    onSuccess: (_data, _variables, _context, mutation) => {
      if (mutation.meta?.skipAutoInvalidate === true) {
        return;
      }
      if (mutation.options.onSuccess === undefined && mutation.options.onSettled === undefined) {
        void spaceQueryClient.invalidateQueries();
      } else {
        void spaceQueryClient.invalidateQueries({ refetchType: "none" });
      }
    },
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError === undefined && mutation.options.onSettled === undefined) {
        showFailureNotice(error);
      }
    },
  }),
  defaultOptions: {
    queries: {
      retry: shouldRetryAction,
      retryDelay: actionRetryDelay,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

// Evict inactive invalidated queries only after the mutation's "updated"
// success event, which fires after options.onSuccess, options.onSettled, and
// per-call mutate() observer callbacks have finished patching cached data.
spaceQueryClient.getMutationCache().subscribe((event) => {
  if (
    event.type === "updated" &&
    event.action.type === "success" &&
    event.mutation.meta?.skipAutoInvalidate !== true
  ) {
    spaceQueryClient.removeQueries({
      type: "inactive",
      predicate: (query) => query.state.isInvalidated,
    });
  }
});

// Evict an invalidated query once its last observer detaches (for example
// when switching tabs after saving) so returning to that view waits for
// fresh server data instead of synchronously hydrating pre-save cache into
// one-shot useState/useRef state.
spaceQueryClient.getQueryCache().subscribe((event) => {
  if (
    event.type === "observerRemoved" &&
    event.query.getObserversCount() === 0 &&
    event.query.state.isInvalidated
  ) {
    spaceQueryClient.getQueryCache().remove(event.query);
  }
});
