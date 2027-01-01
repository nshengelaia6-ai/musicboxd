import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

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

    const response = await fetch(
      `https://musicbrainz.org/ws/2/release-group/?${params.toString()}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "Musicboxd/1.0 (https://github.com/nshengelaia6-ai/musicboxd)",
        },
      },
    );

    if (!response.ok) {
      const details = await response.text();
      console.error("MusicBrainz request failed:", response.status, details);
      return new Response(
        JSON.stringify({ error: "The album database is temporarily unavailable." }),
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
