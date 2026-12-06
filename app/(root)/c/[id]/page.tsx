import { getActiveModelInfo } from "@/features/ai/utils/model";
import { loadConversationBranchState } from "@/features/branches/actions/branch-actions";
import { getConversation } from "@/features/conversation/actions/conversation-actions";
import { ConversationView } from "@/features/conversation/components/conversation-view";
import { notFound } from "next/navigation";
import React from "react";

type ConversationPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ branch?: string }>;
};

/**
 * Conversation page — loads branch state, messages, and model info for `/c/[id]`.
 */
const page = async ({ params, searchParams }: ConversationPageProps) => {
  const [{ id }, { branch }] = await Promise.all([params, searchParams]);

  let conversation;
  try {
    conversation = await getConversation(id);
  } catch {
    notFound();
  }

  const initialBranchState = await loadConversationBranchState(id, branch);
  const modelInfo = getActiveModelInfo(conversation.model);

  return (
    <ConversationView
      key={id}
      conversationId={id}
      initialBranchState={initialBranchState}
      modelInfo={modelInfo}
    />
  );
};

export default page;
