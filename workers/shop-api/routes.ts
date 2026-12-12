/**
 * The shopper API routes (and leftover public reads) this Worker runs: the same route handlers as the
 * Next.js site (src/app/api/...), without the Next.js router, so each request
 * costs a few ms CPU instead of 10-14 ms warm / 54-218 ms cold (Workers Free
 * allows 10 ms). The guard sends these paths here (SHOP_API_ROUTES in
 * workers/guard/index.js; scripts/build-shop-api.mjs checks both lists match).
 * Add a route: import it below, add its pattern, and add it to the guard list.
 */
import * as r0 from "@/app/api/checkout/route";
import * as r1 from "@/app/api/checkout/lead/route";
import * as r2 from "@/app/api/coupons/validate/route";
import * as r3 from "@/app/api/payments/route";
import * as r4 from "@/app/api/payments/online/[paymentId]/route";
import * as r5 from "@/app/api/payments/retrospective/route";
import * as r6 from "@/app/api/payments/webhooks/[gateway]/route";
import * as r7 from "@/app/api/courier/webhooks/[courier]/route";
import * as r8 from "@/app/api/track/route";
import * as r9 from "@/app/api/account/orders/route";
import * as r10 from "@/app/api/account/points/route";
import * as r11 from "@/app/api/cancellations/route";
import * as r12 from "@/app/api/cancellations/[id]/route";
import * as r13 from "@/app/api/profile/route";
import * as r14 from "@/app/api/returns/route";
import * as r15 from "@/app/api/reviews/route";
import * as r16 from "@/app/api/reviews/photo/route";
import * as r17 from "@/app/api/questions/route";
import * as r18 from "@/app/api/custom-jersey/config/route";
import * as r19 from "@/app/api/custom-jersey/orders/route";
import * as r20 from "@/app/api/custom-jersey/orders/[token]/route";
import * as r21 from "@/app/api/custom-jersey/payments/[id]/route";
import * as r22 from "@/app/api/custom-jersey/upload/route";
import * as r23 from "@/app/api/custom-jersey/file/route";
import * as r24 from "@/app/api/orders/[id]/financials/route";
import * as r25 from "@/app/api/orders/[id]/confirmation/route";
import * as r26 from "@/app/api/auth/callback/route";
import * as r27 from "@/app/api/e/route";
import * as r28 from "@/app/api/shop/products/route";
import * as r29 from "@/app/api/shop/suggest/route";
import * as r30 from "@/app/api/shop/categories/route";
import * as r31 from "@/app/api/sizes/route";
import * as r32 from "@/app/api/catalog/badges/route";
import * as r33 from "@/app/api/catalog/nav/route";
import * as r34 from "@/app/api/pricing/badges/route";
import * as r35 from "@/app/api/pricing/quote/route";
import * as r36 from "@/app/api/promotions/active/route";
import * as r37 from "@/app/api/custom-jersey/designs/route";

import type { Route, RouteModule } from "./serve";

export const ROUTES: Route[] = [
  { path: "/api/checkout", pattern: /^\/api\/checkout$/, mod: r0 as RouteModule },
  { path: "/api/checkout/lead", pattern: /^\/api\/checkout\/lead$/, mod: r1 as RouteModule },
  { path: "/api/coupons/validate", pattern: /^\/api\/coupons\/validate$/, mod: r2 as RouteModule },
  { path: "/api/payments", pattern: /^\/api\/payments$/, mod: r3 as RouteModule },
  { path: "/api/payments/online/[paymentId]", pattern: /^\/api\/payments\/online\/(?<paymentId>[^\/]+)$/, mod: r4 as RouteModule },
  { path: "/api/payments/retrospective", pattern: /^\/api\/payments\/retrospective$/, mod: r5 as RouteModule },
  { path: "/api/payments/webhooks/[gateway]", pattern: /^\/api\/payments\/webhooks\/(?<gateway>[^\/]+)$/, mod: r6 as RouteModule },
  { path: "/api/courier/webhooks/[courier]", pattern: /^\/api\/courier\/webhooks\/(?<courier>[^\/]+)$/, mod: r7 as RouteModule },
  { path: "/api/track", pattern: /^\/api\/track$/, mod: r8 as RouteModule },
  { path: "/api/account/orders", pattern: /^\/api\/account\/orders$/, mod: r9 as RouteModule },
  { path: "/api/account/points", pattern: /^\/api\/account\/points$/, mod: r10 as RouteModule },
  { path: "/api/cancellations", pattern: /^\/api\/cancellations$/, mod: r11 as RouteModule },
  { path: "/api/cancellations/[id]", pattern: /^\/api\/cancellations\/(?<id>[^\/]+)$/, mod: r12 as RouteModule },
  { path: "/api/profile", pattern: /^\/api\/profile$/, mod: r13 as RouteModule },
  { path: "/api/returns", pattern: /^\/api\/returns$/, mod: r14 as RouteModule },
  { path: "/api/reviews", pattern: /^\/api\/reviews$/, mod: r15 as RouteModule },
  { path: "/api/reviews/photo", pattern: /^\/api\/reviews\/photo$/, mod: r16 as RouteModule },
  { path: "/api/questions", pattern: /^\/api\/questions$/, mod: r17 as RouteModule },
  { path: "/api/custom-jersey/config", pattern: /^\/api\/custom-jersey\/config$/, mod: r18 as RouteModule },
  { path: "/api/custom-jersey/orders", pattern: /^\/api\/custom-jersey\/orders$/, mod: r19 as RouteModule },
  { path: "/api/custom-jersey/orders/[token]", pattern: /^\/api\/custom-jersey\/orders\/(?<token>[^\/]+)$/, mod: r20 as RouteModule },
  { path: "/api/custom-jersey/payments/[id]", pattern: /^\/api\/custom-jersey\/payments\/(?<id>[^\/]+)$/, mod: r21 as RouteModule },
  { path: "/api/custom-jersey/upload", pattern: /^\/api\/custom-jersey\/upload$/, mod: r22 as RouteModule },
  { path: "/api/custom-jersey/file", pattern: /^\/api\/custom-jersey\/file$/, mod: r23 as RouteModule },
  { path: "/api/orders/[id]/financials", pattern: /^\/api\/orders\/(?<id>[^\/]+)\/financials$/, mod: r24 as RouteModule },
  { path: "/api/orders/[id]/confirmation", pattern: /^\/api\/orders\/(?<id>[^\/]+)\/confirmation$/, mod: r25 as RouteModule },
  { path: "/api/auth/callback", pattern: /^\/api\/auth\/callback$/, mod: r26 as RouteModule },
  { path: "/api/e", pattern: /^\/api\/e$/, mod: r27 as RouteModule },
  // Public reads the site itself no longer calls (the browser reads Supabase directly), kept
  // for old links and bots, so they do not wake the Next.js Worker either.
  { path: "/api/shop/products", pattern: /^\/api\/shop\/products$/, mod: r28 as RouteModule },
  { path: "/api/shop/suggest", pattern: /^\/api\/shop\/suggest$/, mod: r29 as RouteModule },
  { path: "/api/shop/categories", pattern: /^\/api\/shop\/categories$/, mod: r30 as RouteModule },
  { path: "/api/sizes", pattern: /^\/api\/sizes$/, mod: r31 as RouteModule },
  { path: "/api/catalog/badges", pattern: /^\/api\/catalog\/badges$/, mod: r32 as RouteModule },
  { path: "/api/catalog/nav", pattern: /^\/api\/catalog\/nav$/, mod: r33 as RouteModule },
  { path: "/api/pricing/badges", pattern: /^\/api\/pricing\/badges$/, mod: r34 as RouteModule },
  { path: "/api/pricing/quote", pattern: /^\/api\/pricing\/quote$/, mod: r35 as RouteModule },
  { path: "/api/promotions/active", pattern: /^\/api\/promotions\/active$/, mod: r36 as RouteModule },
  { path: "/api/custom-jersey/designs", pattern: /^\/api\/custom-jersey\/designs$/, mod: r37 as RouteModule },
];
