"use server";

import { isTextUIPart, type UIMessage } from "ai";
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/db";
import { toUIMessageParts } from "@/features/ai/utils/message-parts";
import { resolveBranchChainMessages } from "@/features/branches/utils/resolve-branch";

/** Extracts plain text from an AI SDK `UIMessage` by joining all text parts. */
function getMessageText(message: UIMessage) {
  return message.parts.filter(isTextUIPart).map((part) => part.text).join("");
}

/**
 * Ensures a conversation has a default "Main" branch and assigns any legacy
 * unbranched messages to it.
 */
export async function ensureConversationDefaultBranch(conversationId: string) {
  const existingBranches = await prisma.branch.findMany({
    where: { conversationId },
    orderBy: { createdAt: "asc" },
  });

  if (existingBranches.length > 0) {
    const mainBranch =
      existingBranches.find((b) => b.isDefault) ?? existingBranches[0];

    await prisma.message.updateMany({
      where: { conversationId, branchId: null },
      data: { branchId: mainBranch.id },
    });

    return mainBranch;
  }

  const mainBranch = await prisma.branch.create({
    data: {
      conversationId,
      name: "Main",
      isDefault: true,
    },
  });

  await prisma.message.updateMany({
    where: { conversationId, branchId: null },
    data: { branchId: mainBranch.id },
  });

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { activeBranchId: mainBranch.id },
  });

  return mainBranch;
}

/**
 * Loads messages for the active (or specified) branch of a conversation
 * as AI SDK `UIMessage`s ordered oldest to newest.
 */
export async function loadChatMessages(
  conversationId: string,
  branchId?: string | null
): Promise<UIMessage[]> {
  const mainBranch = await ensureConversationDefaultBranch(conversationId);

  const [conversation, branches, allMessages] = await Promise.all([
    prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { activeBranchId: true },
    }),
    prisma.branch.findMany({
      where: { conversationId },
      orderBy: { createdAt: "asc" },
    }),
    prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);

  const targetBranchId =
    (branchId && branches.some((b) => b.id === branchId) ? branchId : null) ??
    (conversation?.activeBranchId &&
    branches.some((b) => b.id === conversation.activeBranchId)
      ? conversation.activeBranchId
      : null) ??
    mainBranch.id;

  const { messages } = resolveBranchChainMessages(
    branches,
    allMessages,
    targetBranchId
  );

  return messages.map((row) => ({
    id: row.id,
    role: row.role === "ASSISTANT" ? "assistant" : "user",
    parts: toUIMessageParts(row.parts, row.content),
    ...(row.metadata ? { metadata: row.metadata as Record<string, unknown> } : {}),
  }));
}

type SaveChatMessagesOptions = {
  updateTitle?: boolean;
  branchId?: string | null;
  skipMessageIds?: Set<string>;
};

/**
 * Upserts AI SDK `UIMessage`s into the database for a conversation branch,
 * preserving shared ancestor messages untouched and storing full tool parts.
 */
export async function saveChatMessages(
  conversationId: string,
  messages: UIMessage[],
  options: SaveChatMessagesOptions = {}
) {
  const { updateTitle = true, branchId, skipMessageIds } = options;
  const mainBranch = await ensureConversationDefaultBranch(conversationId);

  const targetBranchId = branchId || mainBranch.id;

  // Never overwrite messages owned by ancestor branches.
  const existingRows = await prisma.message.findMany({
    where: {
      conversationId,
      id: { in: messages.map((m) => m.id) },
    },
    select: { id: true, branchId: true },
  });
  const existingOwnerMap = new Map(
    existingRows.map((row) => [row.id, row.branchId])
  );

  for (const message of messages) {
    if (message.role === "system") continue;
    if (skipMessageIds?.has(message.id)) continue;

    const existingOwner = existingOwnerMap.get(message.id);
    if (existingOwner && existingOwner !== targetBranchId) {
      continue;
    }

    const content = getMessageText(message);
    const role = message.role === "assistant" ? "ASSISTANT" : "USER";

    await prisma.message.upsert({
      where: { id: message.id },
      create: {
        id: message.id,
        conversationId,
        branchId: targetBranchId,
        role,
        status: "COMPLETE",
        content,
        parts: message.parts as Prisma.InputJsonValue,
        ...(message.metadata !== undefined
          ? { metadata: message.metadata as Prisma.InputJsonValue }
          : {}),
      },
      update: {
        content,
        parts: message.parts as Prisma.InputJsonValue,
        status: "COMPLETE",
        ...(message.metadata !== undefined
          ? { metadata: message.metadata as Prisma.InputJsonValue }
          : {}),
      },
    });
  }

  const conversation = await prisma.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    select: { title: true },
  });

  const firstUser = messages.find((message) => message.role === "user");
  const firstUserText = firstUser ? getMessageText(firstUser).trim() : "";

  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      lastMessageAt: new Date(),
      title:
        updateTitle && conversation.title === "New Chat" && firstUserText
          ? firstUserText.slice(0, 48)
          : conversation.title,
    },
  });
}
