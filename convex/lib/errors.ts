import { ConvexError } from "convex/values";

export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID"
  | "CONFLICT";

export type AppErrorData = { code: AppErrorCode; message: string };

/**
 * Errors thrown on purpose carry a stable code and a message that is safe to
 * show to the user. Anything else is an unexpected server error, and Convex
 * hides its details from the client.
 */
export function appError(code: AppErrorCode, message: string) {
  return new ConvexError<AppErrorData>({ code, message });
}

export const unauthenticated = () =>
  appError("UNAUTHENTICATED", "Please sign in to continue.");

export const forbidden = (message = "You don't have permission to do that.") =>
  appError("FORBIDDEN", message);

export const notFound = (what: string) => appError("NOT_FOUND", `${what} not found.`);

export const invalid = (message: string) => appError("INVALID", message);

export const conflict = (message: string) => appError("CONFLICT", message);
