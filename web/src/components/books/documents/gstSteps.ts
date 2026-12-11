import type { StepOpts } from "@/components/ui/stepper";
import { COMMON_GST_RATES } from "@/lib/books/types";

/** GST % arrows move between the standard rates (0, 0.25, 3, 5, 12, 18, 28, 40). */
export const GST_STEPS: StepOpts = { decimals: 3, max: 100, stops: COMMON_GST_RATES };
