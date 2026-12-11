import type { LeadStatus } from "@prisma/client";

/** Statuses offered in the UI, in pipeline order. */
export const LEAD_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: "NEW", label: "New" },
  { value: "QUOTED", label: "Quoted" },
  { value: "FOLLOW_UP_1", label: "1st Follow up" },
  { value: "FOLLOW_UP_2", label: "2nd Follow up" },
  { value: "FOLLOW_UP_3", label: "3rd Follow up" },
  { value: "BOOKED", label: "Booked" },
  { value: "LOST", label: "Lost" },
];

export const statusLabel = (s: LeadStatus) =>
  LEAD_STATUSES.find((x) => x.value === s)?.label ?? (s === "FOLLOW_UP" || s === "NURTURE" ? "1st Follow up" : s);

export const isLeadStatus = (s: string): s is LeadStatus => LEAD_STATUSES.some((x) => x.value === s);
