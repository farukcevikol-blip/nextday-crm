import type { Frequency, LeadSource, LeadStatus } from "@prisma/client";

/** Statuses offered in the UI, in pipeline order. */
export const LEAD_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: "NEW", label: "New" },
  { value: "QUOTED", label: "Quoted" },
  { value: "FOLLOW_UP_1", label: "1st Follow up" },
  { value: "FOLLOW_UP_2", label: "2nd Follow up" },
  { value: "FOLLOW_UP_3", label: "3rd Follow up" },
  { value: "BOOKED", label: "Booked" },
  { value: "RECURRING", label: "Recurring" },
  { value: "LOST", label: "Lost" },
  { value: "SPAM", label: "Spam" },
  { value: "EXISTING_CUSTOMER", label: "Booked (existing)" },
];

/** A booking made this long before someone gets in touch means they were already a customer (agents book during the call). */
export const EXISTING_GAP_MS = 2 * 36e5;

/** A customer whose last cleaning is older than this is a lead again when they get in touch (user rule, Dec 29, 2026). */
export const RETURNING_AFTER_MS = 365 * 864e5;

/** Existing customers with a recurring plan are not listed on Leads, not even under the existing filter (user rule, Dec 29, 2026). */
export const NOT_RECURRING_CLIENT = {
  OR: [{ status: { not: "EXISTING_CUSTOMER" as const } }, { recurringClient: null }, { recurringClient: false }],
};
/**
 * Not leads: left out of the Leads page, counts and conversion; listed only when their own filter is
 * picked. A customer who already booked is not a lead, whatever they call about, unless their last
 * cleaning was over 12 months ago (user rules, Dec 29, 2026).
 */
export const NOT_LEAD_STATUSES: LeadStatus[] = ["SPAM", "EXISTING_CUSTOMER"];

export const statusLabel = (s: LeadStatus) =>
  LEAD_STATUSES.find((x) => x.value === s)?.label ?? (s === "FOLLOW_UP" || s === "NURTURE" ? "1st Follow up" : s);

export const isLeadStatus = (s: string): s is LeadStatus => LEAD_STATUSES.some((x) => x.value === s);

/** Lead sources offered in the UI. */
export const LEAD_SOURCES: { value: LeadSource; label: string }[] = [
  { value: "GOOGLE", label: "Google" },
  { value: "REFERRAL", label: "Referral" },
  { value: "EXISTING", label: "Existing" },
  { value: "YELP", label: "Yelp" },
  { value: "OTHER", label: "Other" },
];

export const isLeadSource = (s: string): s is LeadSource => LEAD_SOURCES.some((x) => x.value === s) || s === "ANGI";
export const sourceLabel = (s: LeadSource) => LEAD_SOURCES.find((x) => x.value === s)?.label ?? (s === "ANGI" ? "Angi" : s);

/** Cleaning frequency (recurring) options. */
export const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: "ONE_TIME", label: "One time" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "BIWEEKLY", label: "Every 2 weeks" },
  { value: "MONTHLY", label: "Every 4 weeks" },
];

export const isFrequency = (s: string): s is Frequency => FREQUENCIES.some((x) => x.value === s);

/** May an answered call give this lead to the agent who took it? Not once someone picked the agent by hand. */
export const callSetsAgent = (l: { agentId: string | null; agentLocked: boolean; status: LeadStatus }) =>
  !l.agentId || (l.status === "NEW" && !l.agentLocked);
