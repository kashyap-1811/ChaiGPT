"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  createBranchFromMessage,
  deleteBranch,
  renameBranch,
  switchBranch,
} from "@/features/branches/actions/branch-actions";
import type { ConversationBranchState } from "@/features/branches/types";
import { queryKeys } from "@/features/conversation/utils/query-keys";

/** Creates a new branch from any message and applies the returned branch state. */
export function useCreateBranch(
  conversationId: string,
  onStateChange?: (state: ConversationBranchState) => void
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { messageId: string; name?: string }) =>
      createBranchFromMessage({ conversationId, ...input }),
    onSuccess: (state) => {
      onStateChange?.(state);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.detail(conversationId),
      });
      toast.success(`Switched to new branch`);
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not create branch");
    },
  });
}

/** Switches to an existing branch and updates the visible message list. */
export function useSwitchBranch(
  conversationId: string,
  onStateChange?: (state: ConversationBranchState) => void
) {
  return useMutation({
    mutationFn: (branchId: string) =>
      switchBranch({ conversationId, branchId }),
    onSuccess: (state) => {
      onStateChange?.(state);
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not switch branch");
    },
  });
}

/** Renames a branch and updates the branch list state. */
export function useRenameBranch(
  conversationId: string,
  onStateChange?: (state: ConversationBranchState) => void
) {
  return useMutation({
    mutationFn: (input: { branchId: string; name: string }) =>
      renameBranch(input),
    onSuccess: (state) => {
      onStateChange?.(state);
      toast.success("Branch renamed");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not rename branch");
    },
  });
}

/** Deletes a non-default branch and switches back to the active fallback branch. */
export function useDeleteBranch(
  conversationId: string,
  onStateChange?: (state: ConversationBranchState) => void
) {
  return useMutation({
    mutationFn: (branchId: string) => deleteBranch({ branchId }),
    onSuccess: (state) => {
      onStateChange?.(state);
      toast.success("Branch deleted");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not delete branch");
    },
  });
}
