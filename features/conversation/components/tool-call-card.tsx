"use client";

import type { DynamicToolUIPart, ToolUIPart } from "ai";
import { getToolName } from "ai";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  ExternalLinkIcon,
  GlobeIcon,
  SearchIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import type { WebSearchOutput } from "@/features/ai/tools/web-search";
import { cn } from "@/lib/utils";

type AnyToolPart = ToolUIPart | DynamicToolUIPart;

type ToolCallCardProps = {
  part: AnyToolPart;
};

/** Type guard for structured web search tool outputs. */
function isWebSearchOutput(value: unknown): value is WebSearchOutput {
  return (
    typeof value === "object" &&
    value !== null &&
    "results" in value &&
    Array.isArray((value as WebSearchOutput).results)
  );
}

/** Extracts the search query string from partial or complete tool inputs. */
function getSearchQuery(input: unknown): string {
  if (typeof input === "object" && input !== null && "query" in input) {
    const query = (input as { query?: unknown }).query;
    if (typeof query === "string") return query;
  }
  return "";
}

/**
 * Renders live execution status, errors, and retrieved web sources for an AI tool call.
 * Built on native `<details>/<summary>` for keyboard and screen-reader accessibility.
 */
export function ToolCallCard({ part }: ToolCallCardProps) {
  const toolName = getToolName(part);
  const query = getSearchQuery(part.input);
  const isRunning =
    part.state === "input-streaming" || part.state === "input-available";
  const output = part.state === "output-available" ? part.output : undefined;
  const webOutput = isWebSearchOutput(output) ? output : undefined;
  const errorMessage =
    part.state === "output-error"
      ? part.errorText
      : webOutput?.error && webOutput.results.length === 0
      ? webOutput.error
      : undefined;

  const isWebSearch = toolName === "webSearch";
  const resultCount = webOutput?.results.length ?? 0;

  return (
    <details
      className={cn(
        "group/tool my-2 w-full rounded-xl border bg-muted/40 text-xs transition-colors",
        errorMessage
          ? "border-destructive/40 bg-destructive/5"
          : "border-border/80"
      )}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 select-none [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronRightIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-open/tool:rotate-90"
          />
          {isRunning ? (
            <Spinner className="size-3.5 shrink-0 text-primary" />
          ) : errorMessage ? (
            <AlertCircleIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-destructive"
            />
          ) : isWebSearch ? (
            <GlobeIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
            />
          ) : (
            <CheckCircle2Icon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
            />
          )}

          <span className="font-medium text-foreground">
            {isRunning
              ? isWebSearch
                ? "Searching the web"
                : `Running ${toolName}`
              : errorMessage
              ? isWebSearch
                ? "Web search failed"
                : `${toolName} failed`
              : isWebSearch
              ? "Searched the web"
              : `Used ${toolName}`}
          </span>

          {query ? (
            <span className="truncate text-muted-foreground">
              “{query}”
            </span>
          ) : null}
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          {isRunning ? (
            <Badge variant="secondary" className="h-5 px-2 text-[11px]">
              Live
            </Badge>
          ) : errorMessage ? (
            <Badge variant="destructive" className="h-5 px-2 text-[11px]">
              Error
            </Badge>
          ) : isWebSearch ? (
            <Badge variant="outline" className="h-5 px-2 text-[11px]">
              {resultCount} {resultCount === 1 ? "source" : "sources"}
            </Badge>
          ) : null}
        </span>
      </summary>

      <div className="space-y-2.5 border-t border-border/60 px-3 py-2.5">
        {query ? (
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <SearchIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="font-medium text-foreground/80">Query:</span>
            <span className="break-all">{query}</span>
          </div>
        ) : null}

        {isRunning ? (
          <p className="text-muted-foreground">
            Fetching live web results and synthesizing an answer…
          </p>
        ) : null}

        {errorMessage ? (
          <p className="rounded-lg bg-destructive/10 px-2.5 py-2 text-destructive">
            {errorMessage}
          </p>
        ) : null}

        {webOutput?.answer ? (
          <div className="rounded-lg border border-border/60 bg-background/70 px-2.5 py-2 text-foreground/90">
            <span className="mb-0.5 block text-[11px] font-medium text-muted-foreground">
              Instant Summary
            </span>
            <p className="leading-relaxed">{webOutput.answer}</p>
          </div>
        ) : null}

        {webOutput && webOutput.results.length > 0 ? (
          <ul className="grid gap-1.5">
            {webOutput.results.map((item, idx) => (
              <li key={`${item.url}-${idx}`}>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group/link block rounded-lg border border-border/60 bg-background/80 p-2 transition-colors hover:border-border hover:bg-background"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 font-medium text-foreground group-hover/link:underline">
                      {item.title}
                    </span>
                    <ExternalLinkIcon
                      aria-hidden="true"
                      className="mt-0.5 size-3 shrink-0 text-muted-foreground"
                    />
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {item.source}
                    {item.publishedAt ? ` · ${item.publishedAt}` : ""}
                  </div>
                  {item.snippet ? (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                      {item.snippet}
                    </p>
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        ) : null}

        {!isWebSearch && output !== undefined ? (
          <pre className="max-h-48 overflow-auto rounded-lg bg-background/80 p-2 text-[11px] text-foreground/90">
            {JSON.stringify(output, null, 2)}
          </pre>
        ) : null}
      </div>
    </details>
  );
}
