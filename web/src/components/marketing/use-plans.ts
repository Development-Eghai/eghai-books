"use client";

import { useApi } from "@/lib/api";
import type { PublicPlan } from "@/lib/types";

/** Live plans from GET /api/v1/public/plans (client-side, cached and de-duplicated by SWR). Never hard-code plan data. */
export function usePlans() {
  const { data, error, isLoading, mutate } = useApi<{ plans: PublicPlan[] }>("/public/plans");
  const plans = data ? [...data.plans].sort((a, b) => a.display_order - b.display_order) : undefined;
  return { plans, error, isLoading, retry: () => void mutate() };
}
