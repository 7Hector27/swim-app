// Parent-facing .ics download proxy. The browser hits this with the
// session cookie attached; we extract the Supabase access token and
// forward to the Express API's GET /lessons/:id/calendar.ics, which
// enforces requireParent + requireHouseholdMember and returns an
// RFC 5545 body built with the lesson's current calendar_sequence.
//
// Returns the body verbatim with the upstream Content-Type /
// Content-Disposition so iOS Safari and Google Calendar handle it as
// a calendar download rather than JSON.

import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const upstream = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/lessons/${encodeURIComponent(id)}/calendar.ics`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );
  if (!upstream.ok) {
    const errorBody: unknown = await upstream.json().catch(() => null);
    return NextResponse.json(errorBody, { status: upstream.status });
  }
  const body = await upstream.text();
  const headers = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const disposition = upstream.headers.get("content-disposition");
  if (disposition) headers.set("content-disposition", disposition);
  headers.set("cache-control", "private, no-store");
  return new NextResponse(body, { status: 200, headers });
}
