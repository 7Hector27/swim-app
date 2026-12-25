// Public .ics download for the "Add to calendar" button in parent
// booking emails. The URL ships inside the confirmation email, which
// means recipients click it without being logged in — authentication is
// encoded in the signed token itself (see apps/api/src/lib/calendarToken.ts).
//
// Pure passthrough: forwards the upstream's status, Content-Type, and
// Content-Disposition unchanged so iOS Safari pops the native "Add
// All" sheet (upstream sends Content-Disposition: inline) and desktop
// browsers save the file as `lessons.ics`.

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = "private, no-store";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  const { token } = await context.params;
  const upstream = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/calendar/${encodeURIComponent(token)}.ics`,
    { cache: "no-store" },
  );
  const body = await upstream.text();
  const headers = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const disposition = upstream.headers.get("content-disposition");
  if (disposition) headers.set("content-disposition", disposition);
  // Always no-store: the body is a signed-token-scoped calendar file we
  // never want a shared proxy to cache. Overrides whatever the upstream
  // happened to send.
  headers.set("cache-control", NO_STORE);
  return new NextResponse(body, { status: upstream.status, headers });
}
