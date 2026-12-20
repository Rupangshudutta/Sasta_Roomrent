import type { MetadataRoute } from "next";

import { publicEnv } from "@/lib/config/public-env";
import { createClient } from "@/lib/supabase/server";

export const revalidate = 3600;

/** Supabase's max_rows; a page larger than this would be cut short and end the loop early. */
const SITEMAP_PAGE_SIZE = 1000;
const SITEMAP_MAX_LISTINGS = 5000;

/**
 * Static pages plus every approved listing. Reads through the anon-scoped
 * client, so RLS guarantees only public listings can ever appear here.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = publicEnv.NEXT_PUBLIC_SITE_URL;
  const staticPages: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/properties`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/locations`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/contact`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/safety`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.2 },
  ];

  const supabase = await createClient();
  // The Data API returns at most 1,000 rows per request whatever `.limit()` asks for, so read
  // the newest listings a page at a time (issue #44). `id` breaks ties so pages never overlap.
  const rows: { id: string; updated_at: string }[] = [];
  for (let from = 0; from < SITEMAP_MAX_LISTINGS; from += SITEMAP_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("properties")
      .select("id, updated_at")
      .eq("status", "approved")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, Math.min(from + SITEMAP_PAGE_SIZE, SITEMAP_MAX_LISTINGS) - 1);
    if (error) {
      console.error("sitemap listings failed", { code: error.code, from });
      break;
    }
    rows.push(...(data ?? []));
    if ((data ?? []).length < SITEMAP_PAGE_SIZE) break;
  }

  const listings: MetadataRoute.Sitemap = rows.map((p) => ({
    url: `${base}/properties/${p.id}`,
    lastModified: p.updated_at,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...staticPages, ...listings];
}
