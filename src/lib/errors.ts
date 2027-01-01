/** Turns a database error into something an employee can act on. */
export function friendlyError(error: { code?: string }, duplicate: string): Error {
  if (error.code === "23505") return new Error(duplicate);
  if (error.code === "42501") return new Error("You are not allowed to do this.");
  return new Error("The change could not be saved. Please try again.");
}
