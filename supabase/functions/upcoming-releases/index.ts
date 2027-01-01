import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchMusicBrainz(url: string): Promise<Response> {
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Musicboxd/1.0 (https://github.com/nshengelaia6-ai/musicboxd)",
      },
    });

    if (response.ok) return response;

    const retryable = [429, 500, 502, 503, 504].includes(response.status);
    if (!retryable || attempt === maxAttempts) return response;

    const retryAfter = Number(response.headers.get("retry-after"));
    const delay = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 10000)
      : attempt * 1500;

    console.warn(
      `MusicBrainz returned ${response.status}; retrying in ${delay}ms (attempt ${attempt + 1}/${maxAttempts}).`,
    );
    await response.body?.cancel();
    await sleep(delay);
  }

  throw new Error("MusicBrainz request exhausted its retry attempts.");
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const today = new Date();
    const startDate = today.toISOString().slice(0, 10);
    const end = new Date(today);
    end.setFullYear(end.getFullYear() + 1);
    const endDate = end.toISOString().slice(0, 10);

    const params = new URLSearchParams({
      query: `firstreleasedate:[${startDate} TO ${endDate}] AND primarytype:album`,
      fmt: "json",
      limit: "100",
    });

    const response = await fetchMusicBrainz(
      `https://musicbrainz.org/ws/2/release-group/?${params.toString()}`,
    );

    if (!response.ok) {
      const details = await response.text();
      console.error("MusicBrainz request failed after retries:", response.status, details);
      return new Response(
        JSON.stringify({ error: "The album database is temporarily unavailable. Please try again shortly." }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const data = await response.json();
    const albums = (data["release-groups"] || [])
      .filter((item: any) => item["first-release-date"] && item["first-release-date"] >= startDate)
      .map((item: any) => ({
        id: item.id,
        title: item.title || "Untitled album",
        date: item["first-release-date"],
        artist: (item["artist-credit"] || [])
          .map((credit: any) =>
            typeof credit === "string"
              ? credit
              : `${credit.name || credit.artist?.name || ""}${credit.joinphrase || ""}`
          )
          .join("")
          .trim() || "Unknown artist",
      }))
      .sort((a: any, b: any) => a.date.localeCompare(b.date));

    return new Response(JSON.stringify({ albums }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Upcoming releases function failed:", error);
    return new Response(
      JSON.stringify({ error: "Could not load upcoming albums." }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
