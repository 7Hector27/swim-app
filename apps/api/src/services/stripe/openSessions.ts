import type { Logger } from "pino";

import { getEnv } from "../../lib/env";
import { getStripe } from "./client";

// Stripe closes a Checkout page by itself 24 hours after it was opened. The
// extra hour covers clock differences.
const CHECKOUT_SESSION_MAX_AGE_SECONDS = 25 * 60 * 60;
const PAGE_SIZE = 100;
// The caller is a parent waiting on a page, so a slow Stripe can't hold it up.
const REQUEST_OPTIONS = { timeout: 5_000, maxNetworkRetries: 0 };

// Closes every Stripe payment page still open for a household that has just
// been deleted, so nobody pays into it. We don't store open pages, so this
// reads them back from Stripe. It never throws: a payment that still gets
// through is caught by the webhook, which alerts the coach.
export async function expireOpenCheckoutSessions(
  householdId: string,
  logger: Logger,
): Promise<void> {
  if (!getEnv().stripe) return;
  try {
    const sessions = getStripe().checkout.sessions;
    const createdSince = Math.floor(Date.now() / 1000) - CHECKOUT_SESSION_MAX_AGE_SECONDS;
    let startingAfter: string | undefined;
    for (;;) {
      const page = await sessions.list(
        {
          status: "open",
          created: { gte: createdSince },
          limit: PAGE_SIZE,
          ...(startingAfter !== undefined && { starting_after: startingAfter }),
        },
        REQUEST_OPTIONS,
      );
      const householdSessions = page.data.filter(
        (session) => session.metadata?.householdId === householdId,
      );
      const results = await Promise.allSettled(
        householdSessions.map((session) => sessions.expire(session.id, {}, REQUEST_OPTIONS)),
      );
      const failedCount = results.filter((result) => result.status === "rejected").length;
      if (failedCount > 0) {
        logger.warn({ failedCount }, "could not close every open stripe checkout session");
      }
      startingAfter = page.data.at(-1)?.id;
      if (!page.has_more || startingAfter === undefined) return;
    }
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "could not close open stripe checkout sessions",
    );
  }
}
