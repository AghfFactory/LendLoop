import { toast } from "sonner";
import { errorMessage } from "./format";

/** Run a mutation and report the outcome in a toast named after the action. */
export async function runWithToast(action: () => Promise<unknown>, done: string) {
  try {
    await action();
    toast.success(done);
  } catch (e) {
    toast.error(errorMessage(e));
  }
}
