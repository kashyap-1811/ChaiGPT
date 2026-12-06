"use client";

import * as React from "react";
import { isTextUIPart, isToolUIPart, type ChatStatus, type UIMessage } from "ai";
import {
  AlertCircleIcon,
  CheckIcon,
  CopyIcon,
  GitBranchIcon,
  GitBranchPlusIcon,
  RefreshCwIcon,
  SparklesIcon,
} from "lucide-react";

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Loader } from "@/components/ai-elements/loader";
import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BranchSummary } from "@/features/branches/types";
import { ToolCallCard } from "@/features/conversation/components/tool-call-card";
import { cn } from "@/lib/utils";

/** Extracts plain text from a `UIMessage` by joining all text parts. */
function getMessageText(message: UIMessage) {
  return message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join("");
}

type ChatMessagesProps = {
  messages: UIMessage[];
  status: ChatStatus;
  error?: Error;
  branches: BranchSummary[];
  activeBranchId: string;
  isBranchBusy?: boolean;
  onCreateBranch: (messageId: string, name?: string) => void;
  onSwitchBranch: (branchId: string) => void;
  onRetry?: () => void;
  onContinueFromLastUser?: () => void;
};

/**
 * Renders the active branch's message list, live tool execution cards,
 * inline branch fork navigation, and loading/error states.
 */
export function ChatMessages({
  messages,
  status,
  error,
  branches,
  activeBranchId,
  isBranchBusy = false,
  onCreateBranch,
  onSwitchBranch,
  onRetry,
  onContinueFromLastUser,
}: ChatMessagesProps) {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [branchDialogMessageId, setBranchDialogMessageId] = React.useState<
    string | null
  >(null);
  const [branchNameInput, setBranchNameInput] = React.useState("");

  const isStreaming = status === "streaming" || status === "submitted";
  const isWaiting =
    status === "submitted" && messages.at(-1)?.role === "user";
  const lastMessage = messages.at(-1);
  const showContinueFromUser =
    status === "ready" &&
    lastMessage?.role === "user" &&
    Boolean(onContinueFromLastUser);

  // Index child branches by the message ID where they forked.
  const forksByMessageId = React.useMemo(() => {
    const map = new Map<string, BranchSummary[]>();
    for (const branch of branches) {
      if (!branch.branchPointMessageId) continue;
      const list = map.get(branch.branchPointMessageId);
      if (list) {
        list.push(branch);
      } else {
        map.set(branch.branchPointMessageId, [branch]);
      }
    }
    return map;
  }, [branches]);

  async function handleCopy(message: UIMessage) {
    const text = getMessageText(message);
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopiedId(message.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === message.id ? null : prev)), 1500);
  }

  function openBranchDialog(messageId: string) {
    setBranchDialogMessageId(messageId);
    setBranchNameInput("");
  }

  function submitBranchDialog(event: React.FormEvent) {
    event.preventDefault();
    if (!branchDialogMessageId) return;
    onCreateBranch(branchDialogMessageId, branchNameInput.trim() || undefined);
    setBranchDialogMessageId(null);
    setBranchNameInput("");
  }

  return (
    <>
      <Conversation>
        <ConversationContent className="mx-auto w-full max-w-3xl py-8">
          {messages.map((message, index) => {
            const isLastAssistant =
              index === messages.length - 1 && message.role === "assistant";
            const forkedBranches = forksByMessageId.get(message.id) ?? [];
            const hasText = getMessageText(message).trim().length > 0;
            const hasToolParts = message.parts.some((part) => isToolUIPart(part));

            return (
              <Message key={message.id} from={message.role}>
                <MessageContent
                  className={cn(
                    message.role === "assistant" && "w-full"
                  )}
                >
                  {message.parts.map((part, partIndex) => {
                    if (isToolUIPart(part)) {
                      return (
                        <ToolCallCard
                          key={`${message.id}-tool-${part.toolCallId || partIndex}`}
                          part={part}
                        />
                      );
                    }

                    if (isTextUIPart(part) && part.text.length > 0) {
                      return (
                        <MessageResponse
                          key={`${message.id}-text-${partIndex}`}
                          isAnimating={
                            isLastAssistant && status === "streaming"
                          }
                        >
                          {part.text}
                        </MessageResponse>
                      );
                    }

                    return null;
                  })}

                  {isLastAssistant &&
                  status === "streaming" &&
                  !hasText &&
                  !hasToolParts ? (
                    <Loader />
                  ) : null}
                </MessageContent>

                <div
                  className={cn(
                    "flex flex-wrap items-center gap-1.5",
                    message.role === "user" ? "justify-end" : "justify-start"
                  )}
                >
                  <MessageActions className="opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                    {hasText ? (
                      <MessageAction
                        tooltip={copiedId === message.id ? "Copied" : "Copy"}
                        label="Copy message"
                        onClick={() => void handleCopy(message)}
                      >
                        {copiedId === message.id ? (
                          <CheckIcon className="size-3.5 text-emerald-600" />
                        ) : (
                          <CopyIcon className="size-3.5" />
                        )}
                      </MessageAction>
                    ) : null}

                    <MessageAction
                      tooltip="Branch from this message"
                      label="Branch from this message"
                      disabled={isStreaming || isBranchBusy}
                      onClick={() => openBranchDialog(message.id)}
                    >
                      <GitBranchPlusIcon className="size-3.5" />
                    </MessageAction>
                  </MessageActions>

                  {forkedBranches.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1">
                      {forkedBranches.map((branch) => {
                        const isBranchActive = branch.id === activeBranchId;
                        return (
                          <button
                            key={branch.id}
                            type="button"
                            disabled={isStreaming || isBranchBusy}
                            onClick={() => onSwitchBranch(branch.id)}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors",
                              isBranchActive
                                ? "border-primary/40 bg-primary/10 text-primary"
                                : "border-border bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                            )}
                          >
                            <GitBranchIcon aria-hidden="true" className="size-3" />
                            <span>{branch.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </Message>
            );
          })}

          {isWaiting ? (
            <Message from="assistant">
              <MessageContent>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader />
                  <span>Thinking…</span>
                </div>
              </MessageContent>
            </Message>
          ) : null}

          {showContinueFromUser ? (
            <div className="flex justify-start">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onContinueFromLastUser}
                className="gap-1.5 rounded-full text-xs"
              >
                <SparklesIcon className="size-3.5" />
                Generate assistant reply from this branch point
              </Button>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              <div className="flex items-center gap-2">
                <AlertCircleIcon aria-hidden="true" className="size-4 shrink-0" />
                <span>{error.message || "Failed to generate a response."}</span>
              </div>
              {onRetry ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onRetry}
                  className="h-7 gap-1.5 border-destructive/30 text-xs text-destructive hover:bg-destructive/10"
                >
                  <RefreshCwIcon className="size-3" />
                  Retry
                </Button>
              ) : null}
            </div>
          ) : null}
        </ConversationContent>

        <ConversationScrollButton />
      </Conversation>

      <Dialog
        open={Boolean(branchDialogMessageId)}
        onOpenChange={(open) => {
          if (!open) setBranchDialogMessageId(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={submitBranchDialog} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Create a conversation branch</DialogTitle>
              <DialogDescription>
                Start an independent branch from this message while keeping all
                prior conversation history intact.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="create-branch-name">
                Branch name (optional)
              </Label>
              <Input
                id="create-branch-name"
                value={branchNameInput}
                onChange={(event) => setBranchNameInput(event.target.value)}
                maxLength={60}
                autoFocus
                placeholder="Leave blank for automatic name (e.g. Branch 1)"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setBranchDialogMessageId(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isBranchBusy}>
                Create branch
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
