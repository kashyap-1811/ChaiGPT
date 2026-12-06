import { tool } from "ai";
import { z } from "zod";

export type WebSearchResultItem = {
  title: string;
  url: string;
  snippet: string;
  source: string;
  publishedAt?: string;
};

export type WebSearchOutput = {
  query: string;
  provider: string;
  answer?: string;
  results: WebSearchResultItem[];
  searchedAt: string;
  error?: string;
};

const SEARCH_TIMEOUT_MS = 8000;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** Decodes common HTML/XML entities and strips markup tags. */
function cleanText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extracts a hostname label (e.g. `nextjs.org`) from a URL safely. */
function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "web";
  }
}

/** Scores a result by query keyword overlap so relevant results float to the top. */
function scoreRelevance(item: WebSearchResultItem, query: string): number {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 2);
  if (terms.length === 0) return 0;

  const haystack = `${item.title} ${item.snippet}`.toLowerCase();
  return terms.reduce(
    (score, term) => (haystack.includes(term) ? score + 1 : score),
    0
  );
}

/** Searches via Tavily when `TAVILY_API_KEY` is configured. */
async function searchTavily(
  query: string,
  maxResults: number
): Promise<WebSearchOutput> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("TAVILY_API_KEY is not configured");
  }

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      include_answer: true,
      search_depth: "basic",
    }),
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Tavily search failed (${response.status})`);
  }

  const data = (await response.json()) as {
    answer?: string;
    results?: Array<{
      title?: string;
      url?: string;
      content?: string;
      published_date?: string;
    }>;
  };

  const results: WebSearchResultItem[] = (data.results ?? [])
    .filter((item) => item.url && item.title)
    .slice(0, maxResults)
    .map((item) => ({
      title: cleanText(item.title ?? ""),
      url: item.url ?? "",
      snippet: cleanText(item.content ?? ""),
      source: getHostname(item.url ?? ""),
      ...(item.published_date ? { publishedAt: item.published_date } : {}),
    }));

  return {
    query,
    provider: "tavily",
    ...(data.answer ? { answer: cleanText(data.answer) } : {}),
    results,
    searchedAt: new Date().toISOString(),
  };
}

/** Fetches live web search items from Bing's public RSS feed. */
async function searchBingRss(query: string): Promise<WebSearchResultItem[]> {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`;
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Bing RSS failed (${response.status})`);
  }

  const xml = await response.text();
  const items: WebSearchResultItem[] = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);

  for (const match of itemMatches) {
    const block = match[1] ?? "";
    const getTag = (tag: string) =>
      block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`))?.[1] ?? "";

    const title = cleanText(getTag("title"));
    const link = cleanText(getTag("link"));
    const snippet = cleanText(getTag("description"));
    const pubDate = cleanText(getTag("pubDate"));

    if (!title || !link) continue;
    items.push({
      title,
      url: link,
      snippet,
      source: getHostname(link),
      ...(pubDate ? { publishedAt: pubDate } : {}),
    });
  }

  return items;
}

/** Fetches encyclopedic results from Wikipedia's OpenSearch/query API. */
async function searchWikipedia(query: string): Promise<WebSearchResultItem[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&format=json&srlimit=3&origin=*`;
  const response = await fetch(url, {
    headers: { "User-Agent": "ChaiGPT/1.0" },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Wikipedia search failed (${response.status})`);
  }

  const data = (await response.json()) as {
    query?: {
      search?: Array<{ title?: string; snippet?: string; timestamp?: string }>;
    };
  };

  return (data.query?.search ?? []).map((entry) => {
    const title = cleanText(entry.title ?? "");
    const wikiUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(
      title.replace(/\s+/g, "_")
    )}`;
    return {
      title: `${title} — Wikipedia`,
      url: wikiUrl,
      snippet: cleanText(entry.snippet ?? ""),
      source: "en.wikipedia.org",
      ...(entry.timestamp ? { publishedAt: entry.timestamp } : {}),
    };
  });
}

/** Fetches instant answers and abstract summaries from DuckDuckGo's JSON API. */
async function searchDuckDuckGoInstant(query: string): Promise<{
  answer?: string;
  items: WebSearchResultItem[];
}> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(
    query
  )}&format=json&no_html=1&skip_disambig=1`;
  const response = await fetch(url, {
    headers: { "User-Agent": "ChaiGPT/1.0" },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`DuckDuckGo IA failed (${response.status})`);
  }

  const data = (await response.json()) as {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    RelatedTopics?: Array<{
      Text?: string;
      FirstURL?: string;
    }>;
  };

  const items: WebSearchResultItem[] = [];
  if (data.AbstractText && data.AbstractURL) {
    items.push({
      title: data.Heading || getHostname(data.AbstractURL),
      url: data.AbstractURL,
      snippet: cleanText(data.AbstractText),
      source: getHostname(data.AbstractURL),
    });
  }

  for (const topic of (data.RelatedTopics ?? []).slice(0, 3)) {
    if (topic.Text && topic.FirstURL) {
      items.push({
        title: cleanText(topic.Text).slice(0, 80),
        url: topic.FirstURL,
        snippet: cleanText(topic.Text),
        source: getHostname(topic.FirstURL),
      });
    }
  }

  return {
    answer: data.AbstractText ? cleanText(data.AbstractText) : undefined,
    items,
  };
}

/**
 * Executes a live web search. Uses Tavily when `TAVILY_API_KEY` is present,
 * otherwise aggregates zero-config public web sources (Bing RSS, Wikipedia, DuckDuckGo IA).
 */
export async function executeWebSearch(
  query: string,
  maxResults = 5
): Promise<WebSearchOutput> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      query,
      provider: "web",
      results: [],
      searchedAt: new Date().toISOString(),
      error: "Search query cannot be empty.",
    };
  }

  const clampedMax = Math.min(Math.max(maxResults, 1), 8);

  if (process.env.TAVILY_API_KEY?.trim()) {
    try {
      return await searchTavily(trimmed, clampedMax);
    } catch (error) {
      console.warn("Tavily search failed, falling back to public web:", error);
    }
  }

  const [bingRes, wikiRes, ddgRes] = await Promise.allSettled([
    searchBingRss(trimmed),
    searchWikipedia(trimmed),
    searchDuckDuckGoInstant(trimmed),
  ]);

  const combined: WebSearchResultItem[] = [];
  let instantAnswer: string | undefined;

  if (ddgRes.status === "fulfilled") {
    instantAnswer = ddgRes.value.answer;
    combined.push(...ddgRes.value.items);
  }
  if (bingRes.status === "fulfilled") {
    combined.push(...bingRes.value);
  }
  if (wikiRes.status === "fulfilled") {
    combined.push(...wikiRes.value);
  }

  const allFailed =
    bingRes.status === "rejected" &&
    wikiRes.status === "rejected" &&
    ddgRes.status === "rejected";

  if (allFailed) {
    return {
      query: trimmed,
      provider: "web",
      results: [],
      searchedAt: new Date().toISOString(),
      error:
        "Unable to reach web search providers right now. Please check your internet connection and try again.",
    };
  }

  const seenUrls = new Set<string>();
  const deduped = combined.filter((item) => {
    const normalized = item.url.replace(/\/$/, "").toLowerCase();
    if (!normalized || seenUrls.has(normalized)) return false;
    seenUrls.add(normalized);
    return true;
  });

  const ranked = deduped
    .map((item, index) => ({
      item,
      score: scoreRelevance(item, trimmed),
      index,
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, clampedMax)
    .map((entry) => entry.item);

  return {
    query: trimmed,
    provider: "web",
    ...(instantAnswer ? { answer: instantAnswer } : {}),
    results: ranked,
    searchedAt: new Date().toISOString(),
    ...(ranked.length === 0
      ? { error: "No web results matched that search query." }
      : {}),
  };
}

/** AI SDK tool allowing the LLM to search the web for real-time information. */
export const webSearchTool = tool({
  description:
    "Search the live web for current events, real-time facts, recent software releases, prices, weather, news, or anything you are not certain about.",
  inputSchema: z.object({
    query: z
      .string()
      .min(1)
      .describe("Concise, specific web search query to look up."),
    maxResults: z
      .number()
      .int()
      .min(1)
      .max(8)
      .optional()
      .describe("Maximum number of results to return (default 5)."),
  }),
  execute: async ({ query, maxResults }) => executeWebSearch(query, maxResults),
});
