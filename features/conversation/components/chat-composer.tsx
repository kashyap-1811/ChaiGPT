"use client";

import * as React from "react";
import { ArrowUpIcon, GlobeIcon, SparklesIcon, SquareIcon } from "lucide-react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import type { WebSearchMode } from "@/app/api/chat/route";
import { cn } from "@/lib/utils";

type ChatComposerProps = {
  onSend: (content: string) => Promise<void> | void;
  onStop?: () => void;
  isSending?: boolean;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  webSearchMode?: WebSearchMode;
  onWebSearchModeChange?: (mode: WebSearchMode) => void;
  modelLabel?: string;
};

const SEARCH_MODES: Array<{
  value: WebSearchMode;
  label: string;
  hint: string;
}> = [
  {
    value: "auto",
    label: "Web Search: Auto",
    hint: "Model decides when to search the web",
  },
  {
    value: "always",
    label: "Web Search: Always",
    hint: "Always search the web before answering",
  },
  {
    value: "off",
    label: "Web Search: Off",
    hint: "Answer from model knowledge only",
  },
];

/**
 * Message input form with send button, web-search mode toggle, and model badge.
 */
export function ChatComposer({
  onSend,
  onStop,
  isSending = false,
  placeholder = "Message ChaiGPT…",
  className,
  autoFocus = false,
  webSearchMode = "auto",
  onWebSearchModeChange,
  modelLabel,
}: ChatComposerProps) {
  const [value, setValue] = React.useState("");
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    if (autoFocus) {
      textareaRef.current?.focus();
    }
  }, [autoFocus]);

  /** Submits the current message when the form is submitted or Enter is pressed. */
  async function handleSubmit(event?: React.FormEvent) {
    event?.preventDefault();
    const content = value.trim();
    if (!content || isSending) return;

    setValue("");
    await onSend(content);
    textareaRef.current?.focus();
  }

  /** Handles keyboard shortcuts — Enter to send, Shift+Enter for a new line. */
  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSubmit();
    }
  }

  function cycleSearchMode() {
    if (!onWebSearchModeChange) return;
    const currentIndex = SEARCH_MODES.findIndex(
      (mode) => mode.value === webSearchMode
    );
    const nextMode = SEARCH_MODES[(currentIndex + 1) % SEARCH_MODES.length];
    onWebSearchModeChange(nextMode.value);
  }

  const activeSearchMeta =
    SEARCH_MODES.find((mode) => mode.value === webSearchMode) ??
    SEARCH_MODES[0];
  const canSend = value.trim().length > 0 && !isSending;

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className={cn("mx-auto w-full max-w-3xl px-4 pb-4 md:px-6", className)}
    >
      <InputGroup className="h-auto min-h-14 flex-col rounded-3xl border-border/80 bg-background shadow-sm dark:bg-input/40">
        <div className="flex w-full items-end">
          <InputGroupTextarea
            ref={textareaRef}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={isSending}
            rows={1}
            className="max-h-48 min-h-12 py-3.5 pl-4 text-[15px] leading-relaxed"
          />
          <InputGroupAddon align="inline-end" className="self-end pr-2 pb-2">
            {isSending && onStop ? (
              <InputGroupButton
                type="button"
                size="icon-sm"
                variant="secondary"
                onClick={onStop}
                className="size-9 rounded-full"
                aria-label="Stop generating"
                title="Stop generating"
              >
                <SquareIcon className="size-3.5 fill-current" />
              </InputGroupButton>
            ) : (
              <InputGroupButton
                type="submit"
                size="icon-sm"
                variant="default"
                disabled={!canSend}
                className="size-9 rounded-full"
                aria-label="Send message"
              >
                <ArrowUpIcon />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </div>

        <div className="flex w-full items-center justify-between gap-2 px-3 pb-2.5 pt-0.5 text-xs">
          <div className="flex items-center gap-1.5">
            {onWebSearchModeChange ? (
              <button
                type="button"
                onClick={cycleSearchMode}
                title={activeSearchMeta.hint}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                  webSearchMode === "always"
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : webSearchMode === "auto"
                    ? "border-border bg-muted/60 text-foreground hover:bg-muted"
                    : "border-border/60 bg-transparent text-muted-foreground hover:bg-muted/50"
                )}
              >
                <GlobeIcon aria-hidden="true" className="size-3" />
                <span>{activeSearchMeta.label}</span>
              </button>
            ) : null}
          </div>

          {modelLabel ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <SparklesIcon aria-hidden="true" className="size-3" />
              <span>{modelLabel}</span>
            </span>
          ) : null}
        </div>
      </InputGroup>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        ChaiGPT can make mistakes. Check important info.
      </p>
    </form>
  );
}
