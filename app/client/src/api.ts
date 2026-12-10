// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `/actions` and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime. With `verbatimModuleSyntax: true`, dropping
// `type` is a compile error.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "./sdk/actionClient";

// Side-effect import of the standalone SDK base styles (safe-area vars,
// full-viewport root, interaction defaults) — same position in the CSS
// bundle the Muse SDK's styles used to occupy.
import "./sdk/sdk-base.css";

export const api = createActionClient<typeof Actions>();

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are also available directly from "./sdk/actionClient".
export type { ApiRequest, ApiResponse } from "./sdk/actionClient";
