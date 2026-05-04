import { NextResponse } from "next/server";
import { buildPayload, type Bakery } from "../../lib/csv";

const HAPPYROBOT_WEBHOOK =
  "https://workflows.platform.happyrobot.ai/hooks/development/4lxtpdoxs4wq";

export async function POST(request: Request) {
  let payload: Bakery;
  try {
    payload = (await request.json()) as Bakery;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 },
    );
  }

  const enriched = buildPayload(payload);

  const res = await fetch(HAPPYROBOT_WEBHOOK, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(enriched),
  });

  const text = await res.text();
  return NextResponse.json(
    {
      ok: res.ok,
      status: res.status,
      sent: enriched,
      response: text,
    },
    { status: res.ok ? 200 : 502 },
  );
}
