// Turns a request-schema rejection into one readable line per field.
// Our server sends `{ error, code, issues }` (the same shape the Muse
// Cloudflare runtime sent), so this is a straight port of the SDK's
// request-issues module.

export interface RequestIssue {
  path: string[];
  message: string;
}

export function requestSchemaIssues(body: unknown): RequestIssue[] {
  if (body === null || typeof body !== "object") {
    return [];
  }
  const raw = "issues" in body ? (body as { issues?: unknown }).issues : undefined;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((issue): issue is Record<string, unknown> => issue !== null && typeof issue === "object")
    .map((issue) => {
      const path = Array.isArray(issue.path) ? issue.path.map(String) : [];
      return { path, message: describeIssue(issue) };
    });
}

/** The issues' messages, each said once: list items repeat the same rule. */
export function requestSchemaMessage(issues: RequestIssue[]): string {
  // Joined on new lines so messages without end punctuation stay separate.
  return [...new Set(issues.map((issue) => issue.message))].join("\n");
}

/** The schema's message exactly as written: the runtime's English defaults already name the field. */
function describeIssue(issue: Record<string, unknown>): string {
  const message = typeof issue.message === "string" ? issue.message.trim() : "";
  return message.length === 0 ? "This value is invalid." : message;
}
