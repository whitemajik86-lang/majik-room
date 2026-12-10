// Generate `app/client/src/sdk/fields.generated.ts` from the real action
// request schemas in `app/server/src/actions.ts`.
//
// This replaces the Muse SDK's `actionFields` Bun macro, which did the same
// thing at client-build time: for every action, describe its zod request
// schema as the form-input attributes (`maxLength`, `required`, `min` …)
// the app spreads onto its inputs. Generating from the live schemas means
// the attributes can never drift from what the server enforces.
//
// Run with `bun run gen:fields` (from the deploy root) after changing any
// action's request schema, then rebuild the client. The generated file is
// checked in so a plain `bun run build` works without running this first.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { Actions } from "../app/server/src/actions";
import { describeRequest } from "../app/client/src/sdk/field-props";

const outPath = path.resolve(import.meta.dir, "../app/client/src/sdk/fields.generated.ts");

const fields: Record<string, unknown> = {};
for (const [name, definition] of Object.entries(Actions)) {
  fields[name] = describeRequest(definition.request);
}

const header = `// GENERATED — do not edit by hand.
// Produced by \`bun run gen:fields\` (scripts/gen-fields.ts) from the live
// request schemas in server/src/actions.ts. Regenerate after changing any
// action's request schema, then rebuild the client.

import type { Actions } from "../../../server/src/actions";
import type { ActionFields } from "./field-props";

/** Input attributes for each action's request fields, keyed by action name and then field name. */
export const FIELDS: ActionFields<typeof Actions> = `;

await writeFile(outPath, `${header}${JSON.stringify(fields, null, 2)} as const;\n`);
console.log(`wrote ${outPath} (${Object.keys(fields).length} actions)`);
