import type { StoredLead } from "./admin-store";

export type LeadScoreWeights = {
  shipping: Record<string, number>;
  franchise: Record<string, number>;
};

export const defaultLeadScoreWeights: LeadScoreWeights = {
  shipping: {
    monthlyVolume: 30,
    frequency: 20,
    requirementClarity: 15,
    company: 10,
    coverage: 15,
    contactCompleteness: 10,
  },
  franchise: {
    experienceYears: 20,
    operatingLocation: 20,
    startTimeline: 15,
    franchiseInterest: 15,
    gstRegistration: 10,
    postalCode: 10,
    informationCompleteness: 10,
  },
};

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function numericValue(value: string) {
  const parsed = Number(value.match(/\d+(?:\.\d+)?/)?.[0] ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function priorityFor(score: number): StoredLead["priority"] {
  return score >= 75 ? "Hot" : score >= 45 ? "Warm" : "Cold";
}

export function scoreLead(
  type: StoredLead["type"],
  details: Record<string, unknown>,
  contact: { company?: string | null; email?: string | null; phone?: string | null },
  configuredWeights?: Record<string, number>,
) {
  const weights = { ...defaultLeadScoreWeights[type], ...configuredWeights };
  const breakdown: Record<string, number> = {};

  if (type === "shipping") {
    const volume = text(details.monthlyVolume);
    const frequency = text(details.frequency);
    const requirement = text(details.requirements);
    const company = text(contact.company);
    const pickup = text(details.pickupLocation ?? details.location);
    const delivery = text(details.deliveryLocation);
    breakdown.monthlyVolume = volume
      ? Math.round(weights.monthlyVolume * Math.min(1, Math.max(0.2, numericValue(volume) / 50)))
      : 0;
    breakdown.frequency = frequency ? weights.frequency : 0;
    breakdown.requirementClarity = requirement.length >= 40
      ? weights.requirementClarity
      : requirement.length >= 10 ? Math.round(weights.requirementClarity / 2) : 0;
    breakdown.company = company ? weights.company : 0;
    breakdown.coverage = pickup && delivery ? weights.coverage : pickup || delivery ? Math.round(weights.coverage / 2) : 0;
    breakdown.contactCompleteness = contact.email && contact.phone ? weights.contactCompleteness : contact.email || contact.phone
      ? Math.round(weights.contactCompleteness / 2) : 0;
  } else {
    const years = text(details.experienceYears);
    const completeFields = ["postalCode", "experienceYears", "interestedInFranchise", "startTimeline", "operatingLocation", "gstRegistered", "message"]
      .filter((key) => text(details[key])).length;
    breakdown.experienceYears = years
      ? Math.round(weights.experienceYears * Math.min(1, Math.max(0.25, numericValue(years) / 5)))
      : 0;
    breakdown.operatingLocation = text(details.operatingLocation) ? weights.operatingLocation : 0;
    breakdown.startTimeline = text(details.startTimeline) ? weights.startTimeline : 0;
    breakdown.franchiseInterest = text(details.interestedInFranchise).toLowerCase() === "yes"
      ? weights.franchiseInterest
      : 0;
    breakdown.gstRegistration = text(details.gstRegistered).toLowerCase() === "yes"
      ? weights.gstRegistration
      : 0;
    breakdown.postalCode = text(details.postalCode) ? weights.postalCode : 0;
    breakdown.informationCompleteness = Math.round(weights.informationCompleteness * completeFields / 7);
  }

  const score = Math.max(0, Math.min(100, Object.values(breakdown).reduce((total, value) => total + value, 0)));
  return { score, priority: priorityFor(score), breakdown };
}

export function validLeadScoreWeights(value: unknown): value is LeadScoreWeights {
  if (!value || typeof value !== "object") return false;
  const weights = value as Record<string, unknown>;
  return (["shipping", "franchise"] as const).every((type) => {
    const criteria = weights[type];
    if (!criteria || typeof criteria !== "object") return false;
    const values = Object.values(criteria as Record<string, unknown>);
    return values.length === Object.keys(defaultLeadScoreWeights[type]).length &&
      values.every((weight) => Number.isInteger(weight) && Number(weight) >= 0) &&
      values.reduce<number>((total, weight) => total + Number(weight), 0) === 100 &&
      Object.keys(criteria as Record<string, unknown>).every((key) => key in defaultLeadScoreWeights[type]);
  });
}
