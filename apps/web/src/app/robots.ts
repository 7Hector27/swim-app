import type { MetadataRoute } from "next";

import { publicEnv } from "@/lib/env";
import { isIndexableDeployment } from "@/lib/searchIndexing";

// Nothing is disallowed on purpose, on dev included: a crawler that is blocked
// from a page never sees that page's noindex header and can still list the URL.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    ...(isIndexableDeployment(process.env.NEXT_PUBLIC_APP_ENV) && {
      sitemap: new URL("/sitemap.xml", publicEnv.siteUrl).href,
    }),
  };
}
