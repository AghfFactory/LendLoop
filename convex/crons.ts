import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Safety net for the webhook outbox: re-run deliveries whose scheduled run was lost.
crons.interval("retry stuck webhook deliveries", { minutes: 10 }, internal.notifications.sweep);

export default crons;
