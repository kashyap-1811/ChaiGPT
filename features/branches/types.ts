import type { UIMessage } from "ai";

/** Summary metadata for a single conversation branch. */
export type BranchSummary = {
  id: string;
  conversationId: string;
  name: string;
  isDefault: boolean;
  parentBranchId: string | null;
  branchPointMessageId: string | null;
  /** Number of messages visible on this branch (inherited + own). */
  messageCount: number;
  /** Number of messages created directly inside this branch. */
  ownMessageCount: number;
  createdAt: string;
  updatedAt: string;
};

/** Full branch state loaded for a conversation page or after branch operations. */
export type ConversationBranchState = {
  conversationId: string;
  activeBranchId: string;
  branches: BranchSummary[];
  messages: UIMessage[];
  /** Maps each visible message ID to the branch ID that owns it. */
  messageOwners: Record<string, string>;
};
