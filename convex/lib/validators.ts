import { v } from "convex/values";
import { literals } from "convex-helpers/validators";
import {
  CATEGORIES,
  CONDITIONS,
  LOAN_EVENT_TYPES,
  LOAN_STATUSES,
  ROLES,
} from "./constants";

export const vCategory = literals(...CATEGORIES);
export const vCondition = literals(...CONDITIONS);
export const vRole = literals(...ROLES);
export const vLoanStatus = literals(...LOAN_STATUSES);
export const vLoanEventType = literals(...LOAN_EVENT_TYPES);

/**
 * Outbox row lifecycle for Convex -> n8n webhook deliveries:
 * pending -> sending -> delivered, or back to pending (retry), or failed (dead letter).
 */
export const vOutboxStatus = literals("pending", "sending", "delivered", "failed");

export const vAutomationKind = literals("request_notification", "overdue_reminder");
export const vAutomationStatus = literals("sent", "failed");

/** A calendar date, "YYYY-MM-DD". Format is checked in lib/dates.ts. */
export const vDate = v.string();
