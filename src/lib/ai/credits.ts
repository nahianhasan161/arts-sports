/**
 * Cloudflare counts its free AI in Neurons (10,000 a day), a number that means
 * nothing to the shop. The screens show credits instead: 100 a day, where a
 * product text is about 1 and a jersey piece about 5.
 */
export const NEURONS_PER_CREDIT = 100;

export const toCredits = (neurons: number) => neurons / NEURONS_PER_CREDIT;

/** What a job costs: whole credits, rounded up so it is never more than shown. */
export const creditCost = (neurons: number) => Math.max(1, Math.ceil(neurons / NEURONS_PER_CREDIT));

/** What is left: whole credits, rounded down. */
export const creditsLeft = (neurons: number) => Math.max(0, Math.floor(neurons / NEURONS_PER_CREDIT));
