"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { DefaultChatTransport } from "ai";
import { GitBranchIcon } from "lucide-react";
import { toast } from "sonner";

import type { WebSearchMode } from "@/app/api/chat/route";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import type { AIProviderKind } from "@/features/ai/utils/model";
import { loadConversationBranchState } from "@/features/branches/actions/branch-actions";
import {
  useCreateBranch,
  useDeleteBranch,
  useRenameBranch,
  useSwitchBranch,
} from "@/features/branches/hooks/use-branches";
import type { ConversationBranchState } from "@/features/branches/types";
import { BranchNavigator } from "@/features/conversation/components/branch-navigator";
import { ChatComposer } from "@/features/conversation/components/chat-composer";
import { ChatEmpty } from "@/features/conversation/components/chat-empty";
import { ChatMessages } from "@/features/conversation/components/chat-messages";
import { useConversations } from "@/features/conversation/hooks/use-conversation";
import { queryKeys } from "@/features/conversation/utils/query-keys";

type ConversationViewProps = {
  conversationId: string;
  initialBranchState: ConversationBranchState;
  modelInfo: {
    provider: AIProviderKind;
    model: string;
    label: string;
  };
};

/**
 * Main chat view — header with branch navigation, message list with tool cards
 * and inline fork controls, and composer with web search controls.
 */
export const ConversationView = ({
  conversationId,
  initialBranchState,
  modelInfo,
}: ConversationViewProps) => {
  const queryClient = useQueryClient();
  const { data: conversations } = useConversations();

  const [branchState, setBranchState] =
    useState<ConversationBranchState>(initialBranchState);
  const [webSearchMode, setWebSearchMode] = useState<WebSearchMode>("auto");

  const activeBranchIdRef = useRef(branchState.activeBranchId);
  useEffect(() => {
    activeBranchIdRef.current = branchState.activeBranchId;
  }, [branchState.activeBranchId]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages: outgoingMessages, body }) => ({
          body: {
            ...body,
            id: conversationId,
            message: outgoingMessages.at(-1),
          },
        }),
      }),
    [conversationId]
  );

  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    stop,
    status,
    error,
  } = useChat({
    id: conversationId,
    messages: branchState.messages,
    transport,
    onFinish: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.all,
      });
      void loadConversationBranchState(
        conversationId,
        activeBranchIdRef.current
      )
        .then((fresh) => {
          setBranchState(fresh);
        })
        .catch(() => {
          // Non-fatal: local useChat messages remain intact.
        });
    },
    onError: (err) => {
      toast.error(err.message || "Failed to stream response");
    },
  });

  function applyBranchState(nextState: ConversationBranchState) {
    activeBranchIdRef.current = nextState.activeBranchId;
    setBranchState(nextState);
    setMessages(nextState.messages);
  }

  const createBranchMutation = useCreateBranch(conversationId, applyBranchState);
  const switchBranchMutation = useSwitchBranch(conversationId, applyBranchState);
  const renameBranchMutation = useRenameBranch(conversationId, applyBranchState);
  const deleteBranchMutation = useDeleteBranch(conversationId, applyBranchState);

  const isBranchBusy =
    createBranchMutation.isPending ||
    switchBranchMutation.isPending ||
    renameBranchMutation.isPending ||
    deleteBranchMutation.isPending;

  const activeBranch = branchState.branches.find(
    (b) => b.id === branchState.activeBranchId
  );
  const parentBranch = activeBranch?.parentBranchId
    ? branchState.branches.find((b) => b.id === activeBranch.parentBranchId)
    : undefined;

  const title =
    conversations?.find((item) => item.id === conversationId)?.title ?? "Chat";

  async function handleContinueFromLastUser() {
    const lastUser = [...messages]
      .reverse()
      .find((msg) => msg.role === "user");
    if (!lastUser) return;
    await regenerate({
      body: {
        id: conversationId,
        message: lastUser,
        branchId: branchState.activeBranchId,
        webSearchMode,
      },
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3">
        <div className="flex min-w-0 items-center gap-2">
          <SidebarTrigger />
          <Separator orientation="vertical" className="mx-1 h-4" />
          <h1 className="truncate text-sm font-medium">{title}</h1>
          {parentBranch ? (
            <Badge
              variant="secondary"
              className="hidden items-center gap-1 text-[11px] sm:inline-flex"
            >
              <GitBranchIcon aria-hidden="true" className="size-3" />
              <span>from {parentBranch.name}</span>
            </Badge>
          ) : null}
        </div>

        <BranchNavigator
          branches={branchState.branches}
          activeBranchId={branchState.activeBranchId}
          latestMessageId={messages.at(-1)?.id}
          isBusy={isBranchBusy || status !== "ready"}
          onSwitchBranch={(branchId) => switchBranchMutation.mutate(branchId)}
          onCreateBranch={(messageId, name) =>
            createBranchMutation.mutate({ messageId, name })
          }
          onRenameBranch={(branchId, name) =>
            renameBranchMutation.mutate({ branchId, name })
          }
          onDeleteBranch={(branchId) => deleteBranchMutation.mutate(branchId)}
        />
      </header>

      {messages.length === 0 ? (
        <ChatEmpty />
      ) : (
        <ChatMessages
          messages={messages}
          status={status}
          error={error}
          branches={branchState.branches}
          activeBranchId={branchState.activeBranchId}
          isBranchBusy={isBranchBusy}
          onCreateBranch={(messageId, name) =>
            createBranchMutation.mutate({ messageId, name })
          }
          onSwitchBranch={(branchId) => switchBranchMutation.mutate(branchId)}
          onRetry={() =>
            void regenerate({
              body: {
                branchId: branchState.activeBranchId,
                webSearchMode,
              },
            })
          }
          onContinueFromLastUser={() => void handleContinueFromLastUser()}
        />
      )}

      <ChatComposer
        onSend={(text) => {
          void sendMessage(
            { text },
            {
              body: {
                branchId: branchState.activeBranchId,
                webSearchMode,
              },
            }
          );
        }}
        onStop={() => void stop()}
        isSending={status !== "ready" || isBranchBusy}
        webSearchMode={webSearchMode}
        onWebSearchModeChange={setWebSearchMode}
        modelLabel={modelInfo.label}
        autoFocus
      />
    </div>
  );
};
