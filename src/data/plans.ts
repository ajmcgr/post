export type PlanId = "free" | "pro" | "growth" | "business";
export type BillingInterval = "monthly" | "yearly";

export interface ProductPlan {
  id: PlanId;
  name: string;
  monthly: number;
  yearly: number | null;
  description: string;
  features: string[];
  cta: string;
  highlighted: boolean;
  availableForPurchase: boolean;
  socialAccountLimit: number | null;
  scheduledPostLimit: number | null;
}

const proFeatures = (mcpAccess = "Read-only MCP access") => [
  "Connect all 7 supported platforms",
  "Unlimited scheduled posts",
  "Single and bulk image/video publishing",
  "Calendar, queue and posting time slots",
  "Draft, scheduled and published post views",
  mcpAccess,
  "Failure email notifications",
  "Priority support",
];

export const growthPlan: ProductPlan = {
  id: "growth",
  name: "Growth",
  monthly: 39,
  yearly: null,
  description: "For creators who want to draft and publish from their MCP client.",
  features: [
    ...proFeatures("MCP read, draft, and publishing access"),
    "Create text drafts via MCP",
    "Queue confirmed text posts via MCP",
  ],
  cta: "Start Free Trial",
  highlighted: false,
  availableForPurchase: import.meta.env?.VITE_GROWTH_CHECKOUT_ENABLED === "true",
  socialAccountLimit: 7,
  scheduledPostLimit: null,
};

export const productPlans: ProductPlan[] = [
  {
    id: "free",
    name: "Free",
    monthly: 0,
    yearly: 0,
    description: "Everything you need to publish your first campaigns.",
    features: [
      "Connect up to 2 social platforms",
      "10 scheduled posts per month",
      "Single post composer",
      "Calendar view",
      "Drafts library",
      "Read-only MCP access",
      "1 user",
    ],
    cta: "Get Started",
    highlighted: false,
    availableForPurchase: true,
    socialAccountLimit: 2,
    scheduledPostLimit: 10,
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 19,
    yearly: 190,
    description: "For creators publishing consistently across every platform.",
    features: proFeatures(),
    cta: "Start Free Trial",
    highlighted: true,
    availableForPurchase: true,
    socialAccountLimit: 7,
    scheduledPostLimit: null,
  },
  growthPlan,
  {
    id: "business",
    name: "Business",
    monthly: 49,
    yearly: 490,
    description: "For teams and agencies managing multiple brands.",
    features: [
      "Everything in Pro",
      "Read-only MCP access",
      "Unlimited connected social accounts",
      "Team workspaces with role-based access",
      "Unlimited team invitations",
      "Multi-brand workspace switching",
      "10GB media storage",
      "Dedicated onboarding and support",
    ],
    cta: "Start Free Trial",
    highlighted: false,
    availableForPurchase: false,
    socialAccountLimit: null,
    scheduledPostLimit: null,
  },
];

export const getPlan = (planId: PlanId) =>
  productPlans.find((plan) => plan.id === planId) ?? productPlans[0];

export const publicPricingPlans = productPlans.filter((plan) => plan.availableForPurchase || plan.id === "growth");
