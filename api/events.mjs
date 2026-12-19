const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ITEMS = new Set(["sauna", "bath", "snack"]);
const ROUND_POINTS = new Set([0, 10, 40, 70, 100]);
const MAX_BODY_SIZE = 2048;
const SHEETS_WEB_APP = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;

function isUuid(value) {
  return typeof value === "string" && UUID.test(value);
}

function toRow(event) {
  if (!event || !isUuid(event.id) || !isUuid(event.visitId) || !isUuid(event.visitorId)) return null;

  const row = {
    event_id: event.id,
    event_type: event.type,
    visit_id: event.visitId,
    visitor_id: event.visitorId,
  };

  if (event.type === "visit") {
    if (event.referralRoundId != null && !isUuid(event.referralRoundId)) return null;
    return { ...row, referral_round_id: event.referralRoundId ?? null };
  }

  if (!isUuid(event.roundId)) return null;
  row.round_id = event.roundId;

  switch (event.type) {
    case "round_completed":
      if (!ITEMS.has(event.item) || !Array.isArray(event.points) || event.points.length !== 5 ||
          !event.points.every((points) => ROUND_POINTS.has(points))) return null;
      return { ...row, item: event.item, score: event.points.reduce((total, points) => total + points, 0) };
    case "ad_clicked":
      if (typeof event.destinationConfigured !== "boolean") return null;
      return { ...row, destination_configured: event.destinationConfigured };
    case "share_link_created":
      return row;
    default:
      return null;
  }
}

export default {
  async fetch(request) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403 });

    const contentType = request.headers.get("content-type")?.split(";")[0]?.trim();
    if (contentType !== "application/json") return new Response(null, { status: 415 });
    if (Number(request.headers.get("content-length")) > MAX_BODY_SIZE) return new Response(null, { status: 413 });

    let event;
    try {
      const body = await request.text();
      if (body.length > MAX_BODY_SIZE) return new Response(null, { status: 413 });
      event = JSON.parse(body);
    } catch {
      return new Response(null, { status: 400 });
    }

    const row = toRow(event);
    if (!row) return new Response(null, { status: 400 });

    const { GOOGLE_SHEETS_WEB_APP_URL, GOOGLE_SHEETS_TOKEN } = process.env;
    if (!SHEETS_WEB_APP.test(GOOGLE_SHEETS_WEB_APP_URL ?? "") || !GOOGLE_SHEETS_TOKEN) {
      return new Response(null, { status: 503 });
    }

    try {
      const signal = AbortSignal.timeout(12_000);
      let result = await fetch(GOOGLE_SHEETS_WEB_APP_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: GOOGLE_SHEETS_TOKEN, event: row }),
        redirect: "manual",
        signal,
      });
      if ([301, 302, 303].includes(result.status)) {
        const location = result.headers.get("location");
        const responseUrl = location && new URL(location, GOOGLE_SHEETS_WEB_APP_URL);
        if (responseUrl?.origin !== "https://script.googleusercontent.com") return new Response(null, { status: 502 });
        result = await fetch(responseUrl, { redirect: "error", signal });
      }
      if (result.ok && (await result.json()).ok === true) return new Response(null, { status: 204 });
      console.error("Google Sheets event write failed", result.status);
    } catch {
      console.error("Google Sheets event endpoint unavailable");
    }
    return new Response(null, { status: 502 });
  },
};
