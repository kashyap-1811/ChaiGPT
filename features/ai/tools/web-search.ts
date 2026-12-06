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

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "you",
  "all",
  "can",
  "was",
  "one",
  "our",
  "out",
  "has",
  "have",
  "what",
  "who",
  "when",
  "where",
  "why",
  "how",
  "with",
  "from",
  "that",
  "this",
  "about",
  "tell",
  "into",
  "recent",
  "latest",
  "today",
  "current",
]);

/** Decodes common HTML/XML entities and strips markup tags. */
function cleanText(raw: string): string {
  const unescaped = raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");

  return unescaped
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extracts a hostname label (e.g. `reuters.com`) from a URL safely. */
function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "web";
  }
}

/** Extracts meaningful query keywords for relevance filtering and ranking. */
function extractKeywords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9.+#]+/)
    .filter((term) => term.length >= 2 && !STOP_WORDS.has(term));
}

/** Scores a result by meaningful keyword overlap. */
function scoreRelevance(
  item: WebSearchResultItem,
  keywords: string[]
): number {
  if (keywords.length === 0) return 1;
  const haystack = `${item.title} ${item.snippet} ${item.source}`.toLowerCase();
  return keywords.reduce(
    (score, term) => (haystack.includes(term) ? score + 1 : score),
    0
  );
}

/** Formats an RSS date string concisely when valid. */
function formatPublishedDate(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toISOString().slice(0, 10);
}

/** Extracts the real destination URL from Bing News redirect links when present. */
function unwrapBingNewsUrl(rawLink: string): string {
  try {
    const parsed = new URL(rawLink);
    const target = parsed.searchParams.get("url");
    if (target && /^https?:\/\//i.test(target)) {
      return target;
    }
  } catch {
    // Fall back to rawLink
  }
  return rawLink;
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

/** Fetches live news and current-event articles from Google News RSS. */
async function searchGoogleNewsRss(
  query: string
): Promise<WebSearchResultItem[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
    query
  )}&hl=en-US&gl=US&ceid=US:en`;
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Google News RSS failed (${response.status})`);
  }

  const xml = await response.text();
  const items: WebSearchResultItem[] = [];

  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = match[1] ?? "";
    const getTag = (tag: string) =>
      block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))?.[1] ??
      "";

    const rawTitle = cleanText(getTag("title"));
    const link = cleanText(getTag("link"));
    const sourceName = cleanText(getTag("source"));
    const publishedAt = formatPublishedDate(cleanText(getTag("pubDate")));
    const descriptionText = cleanText(getTag("description"));

    if (!rawTitle || !link) continue;

    const cleanTitle =
      sourceName && rawTitle.endsWith(` - ${sourceName}`)
        ? rawTitle.slice(0, -` - ${sourceName}`.length).trim()
        : rawTitle;

    const snippet =
      descriptionText &&
      descriptionText.toLowerCase() !== rawTitle.toLowerCase()
        ? descriptionText
        : `Reported by ${sourceName || "Google News"}${
            publishedAt ? ` on ${publishedAt}` : ""
          }.`;

    items.push({
      title: cleanTitle,
      url: link,
      snippet,
      source: sourceName || getHostname(link),
      ...(publishedAt ? { publishedAt } : {}),
    });
  }

  return items.slice(0, 6);
}

/** Fetches live articles and descriptions from Bing News RSS. */
async function searchBingNewsRss(
  query: string
): Promise<WebSearchResultItem[]> {
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(
    query
  )}&format=rss`;
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Bing News RSS failed (${response.status})`);
  }

  const xml = await response.text();
  const items: WebSearchResultItem[] = [];

  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = match[1] ?? "";
    const getTag = (tag: string) =>
      block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))?.[1] ??
      "";

    const title = cleanText(getTag("title"));
    const link = unwrapBingNewsUrl(cleanText(getTag("link")));
    const snippet = cleanText(getTag("description"));
    const sourceName = cleanText(getTag("News:Source"));
    const publishedAt = formatPublishedDate(cleanText(getTag("pubDate")));

    if (!title || !link) continue;

    items.push({
      title,
      url: link,
      snippet,
      source: sourceName || getHostname(link),
      ...(publishedAt ? { publishedAt } : {}),
    });
  }

  return items.slice(0, 5);
}

/** Fetches encyclopedic articles and intro extracts from Wikipedia. */
async function searchWikipedia(query: string): Promise<WebSearchResultItem[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=3&prop=extracts|info&exintro=1&explaintext=1&exchars=320&inprop=url&format=json&origin=*`;
  const response = await fetch(url, {
    headers: { "User-Agent": "ChaiGPT/1.0" },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Wikipedia search failed (${response.status})`);
  }

  const data = (await response.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          index?: number;
          title?: string;
          extract?: string;
          fullurl?: string;
        }
      >;
    };
  };

  const pages = Object.values(data.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 99) - (b.index ?? 99)
  );

  return pages
    .filter((page) => page.title && page.extract)
    .map((page) => ({
      title: `${cleanText(page.title ?? "")} — Wikipedia`,
      url:
        page.fullurl ||
        `https://en.wikipedia.org/wiki/${encodeURIComponent(
          (page.title ?? "").replace(/\s+/g, "_")
        )}`,
      snippet: cleanText(page.extract ?? ""),
      source: "en.wikipedia.org",
    }));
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

  for (const topic of (data.RelatedTopics ?? []).slice(0, 2)) {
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
 * otherwise aggregates Google News RSS, Bing News RSS, Wikipedia, and
 * DuckDuckGo Instant Answers with keyword relevance filtering.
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

  const [googleNewsRes, bingNewsRes, wikiRes, ddgRes] =
    await Promise.allSettled([
      searchGoogleNewsRss(trimmed),
      searchBingNewsRss(trimmed),
      searchWikipedia(trimmed),
      searchDuckDuckGoInstant(trimmed),
    ]);

  const combined: WebSearchResultItem[] = [];
  let instantAnswer: string | undefined;

  if (ddgRes.status === "fulfilled") {
    instantAnswer = ddgRes.value.answer;
    combined.push(...ddgRes.value.items);
  }
  if (googleNewsRes.status === "fulfilled") {
    combined.push(...googleNewsRes.value);
  }
  if (bingNewsRes.status === "fulfilled") {
    combined.push(...bingNewsRes.value);
  }
  if (wikiRes.status === "fulfilled") {
    combined.push(...wikiRes.value);
  }

  const allFailed =
    googleNewsRes.status === "rejected" &&
    bingNewsRes.status === "rejected" &&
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

  const seenKeys = new Set<string>();
  const deduped = combined.filter((item) => {
    const normalizedUrl = item.url.replace(/\/$/, "").toLowerCase();
    const normalizedTitle = item.title.toLowerCase();
    if (!normalizedUrl || seenKeys.has(normalizedUrl) || seenKeys.has(normalizedTitle)) {
      return false;
    }
    seenKeys.add(normalizedUrl);
    seenKeys.add(normalizedTitle);
    return true;
  });

  const keywords = extractKeywords(trimmed);
  const scored = deduped.map((item, index) => ({
    item,
    score: scoreRelevance(item, keywords),
    index,
  }));

  // Drop zero-overlap noise whenever at least one relevant match exists.
  const relevant = scored.filter((entry) => entry.score > 0);
  const pool = relevant.length > 0 ? relevant : scored;

  const ranked = pool
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const dateA = a.item.publishedAt ?? "";
      const dateB = b.item.publishedAt ?? "";
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      return a.index - b.index;
    })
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
    "Search the live web for real-time information, links, recent news, job postings, websites, software releases, prices, weather, or any current facts.",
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
