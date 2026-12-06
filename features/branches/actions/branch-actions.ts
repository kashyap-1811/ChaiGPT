"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/features/auth/action/require-user";
import { prisma } from "@/lib/db";
import { ensureConversationDefaultBranch } from "@/features/ai/actions/chat-store";
import { toUIMessageParts } from "@/features/ai/utils/message-parts";
import type {
  BranchSummary,
  ConversationBranchState,
} from "@/features/branches/types";
import {
  buildNextBranchName,
  resolveBranchChainMessages,
} from "@/features/branches/utils/resolve-branch";

/** Verifies conversation existence and ownership for the current user. */
async function assertOwnsConversation(conversationId: string, userId: string) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, userId },
  });
  if (!conversation) {
    throw new Error("Conversation not found");
  }
  return conversation;
}

/** Builds the complete `ConversationBranchState` snapshot for a conversation. */
async function buildBranchState(
  conversationId: string,
  requestedBranchId?: string | null
): Promise<ConversationBranchState> {
  const mainBranch = await ensureConversationDefaultBranch(conversationId);

  const [conversation, branches, allMessages] = await Promise.all([
    prisma.conversation.findUniqueOrThrow({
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
    (requestedBranchId && branches.some((b) => b.id === requestedBranchId)
      ? requestedBranchId
      : null) ??
    (conversation.activeBranchId &&
    branches.some((b) => b.id === conversation.activeBranchId)
      ? conversation.activeBranchId
      : null) ??
    mainBranch.id;

  const ownCounts = new Map<string, number>();
  for (const msg of allMessages) {
    const owner = msg.branchId ?? mainBranch.id;
    ownCounts.set(owner, (ownCounts.get(owner) ?? 0) + 1);
  }

  const branchSummaries: BranchSummary[] = branches.map((branch) => {
    const resolved = resolveBranchChainMessages(
      branches,
      allMessages,
      branch.id
    );
    return {
      id: branch.id,
      conversationId: branch.conversationId,
      name: branch.name,
      isDefault: branch.isDefault,
      parentBranchId: branch.parentBranchId,
      branchPointMessageId: branch.branchPointMessageId,
      messageCount: resolved.messages.length,
      ownMessageCount: ownCounts.get(branch.id) ?? 0,
      createdAt: branch.createdAt.toISOString(),
      updatedAt: branch.updatedAt.toISOString(),
    };
  });

  const activeResolved = resolveBranchChainMessages(
    branches,
    allMessages,
    targetBranchId
  );

  const messageOwners: Record<string, string> = {};
  const messages = activeResolved.messages.map((row) => {
    messageOwners[row.id] = row.branchId ?? mainBranch.id;
    return {
      id: row.id,
      role: (row.role === "ASSISTANT" ? "assistant" : "user") as
        | "assistant"
        | "user",
      parts: toUIMessageParts(row.parts, row.content),
      ...(row.metadata
        ? { metadata: row.metadata as Record<string, unknown> }
        : {}),
    };
  });

  return {
    conversationId,
    activeBranchId: targetBranchId,
    branches: branchSummaries,
    messages,
    messageOwners,
  };
}

/** Loads all branches and resolved messages for a conversation. */
export async function loadConversationBranchState(
  conversationId: string,
  requestedBranchId?: string | null
): Promise<ConversationBranchState> {
  const user = await requireUser();
  await assertOwnsConversation(conversationId, user.id);
  return buildBranchState(conversationId, requestedBranchId);
}

/**
 * Creates a new branch starting after `messageId` (sharing all history up to
 * and including `messageId`) and switches the conversation to that branch.
 */
export async function createBranchFromMessage(input: {
  conversationId: string;
  messageId: string;
  name?: string;
}): Promise<ConversationBranchState> {
  const user = await requireUser();
  await assertOwnsConversation(input.conversationId, user.id);
  const mainBranch = await ensureConversationDefaultBranch(input.conversationId);

  const targetMessage = await prisma.message.findFirst({
    where: {
      id: input.messageId,
      conversationId: input.conversationId,
    },
  });

  if (!targetMessage) {
    throw new Error("Message not found in this conversation");
  }

  const existingBranches = await prisma.branch.findMany({
    where: { conversationId: input.conversationId },
    select: { name: true },
  });

  const branchName = buildNextBranchName(existingBranches, input.name);
  const parentBranchId = targetMessage.branchId ?? mainBranch.id;

  const created = await prisma.branch.create({
    data: {
      conversationId: input.conversationId,
      name: branchName,
      isDefault: false,
      parentBranchId,
      branchPointMessageId: targetMessage.id,
    },
  });

  await prisma.conversation.update({
    where: { id: input.conversationId },
    data: { activeBranchId: created.id },
  });

  revalidatePath(`/c/${input.conversationId}`);
  return buildBranchState(input.conversationId, created.id);
}

/** Switches the active branch for a conversation and returns its resolved state. */
export async function switchBranch(input: {
  conversationId: string;
  branchId: string;
}): Promise<ConversationBranchState> {
  const user = await requireUser();
  await assertOwnsConversation(input.conversationId, user.id);

  const branch = await prisma.branch.findFirst({
    where: {
      id: input.branchId,
      conversationId: input.conversationId,
    },
  });

  if (!branch) {
    throw new Error("Branch not found");
  }

  await prisma.conversation.update({
    where: { id: input.conversationId },
    data: { activeBranchId: branch.id },
  });

  revalidatePath(`/c/${input.conversationId}`);
  return buildBranchState(input.conversationId, branch.id);
}

/** Renames an existing branch. */
export async function renameBranch(input: {
  branchId: string;
  name: string;
}): Promise<ConversationBranchState> {
  const user = await requireUser();
  const trimmed = input.name.trim();
  if (!trimmed) {
    throw new Error("Branch name cannot be empty");
  }

  const branch = await prisma.branch.findUnique({
    where: { id: input.branchId },
    include: { conversation: { select: { userId: true } } },
  });

  if (!branch || branch.conversation.userId !== user.id) {
    throw new Error("Branch not found");
  }

  await prisma.branch.update({
    where: { id: branch.id },
    data: { name: trimmed.slice(0, 60) },
  });

  revalidatePath(`/c/${branch.conversationId}`);
  return buildBranchState(branch.conversationId);
}

/**
 * Deletes a non-default branch. If child branches forked from messages owned by
 * the deleted branch, those shared prefix messages are safely reassigned to the
 * child branches in a transaction so child history is never lost.
 */
export async function deleteBranch(input: {
  branchId: string;
}): Promise<ConversationBranchState> {
  const user = await requireUser();

  const branch = await prisma.branch.findUnique({
    where: { id: input.branchId },
    include: { conversation: { select: { userId: true, activeBranchId: true } } },
  });

  if (!branch || branch.conversation.userId !== user.id) {
    throw new Error("Branch not found");
  }

  if (branch.isDefault) {
    throw new Error("The Main branch cannot be deleted");
  }

  const conversationId = branch.conversationId;

  await prisma.$transaction(async (tx) => {
    const [allBranches, ownMessages] = await Promise.all([
      tx.branch.findMany({
        where: { conversationId },
        orderBy: { createdAt: "asc" },
      }),
      tx.message.findMany({
        where: { conversationId, branchId: branch.id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);

    const mainBranch = allBranches.find((b) => b.isDefault) ?? allBranches[0];
    const directChildren = allBranches.filter(
      (b) => b.parentBranchId === branch.id
    );

    if (directChildren.length > 0) {
      const msgIndex = new Map(ownMessages.map((m, idx) => [m.id, idx]));
      const sortedChildren = [...directChildren].sort((a, b) => {
        const idxA = a.branchPointMessageId
          ? (msgIndex.get(a.branchPointMessageId) ?? -1)
          : -1;
        const idxB = b.branchPointMessageId
          ? (msgIndex.get(b.branchPointMessageId) ?? -1)
          : -1;
        return idxA - idxB;
      });

      let previousRecipientId: string | null = null;
      let previousCutoff = -1;

      for (const child of sortedChildren) {
        const forkIdx = child.branchPointMessageId
          ? (msgIndex.get(child.branchPointMessageId) ?? -1)
          : -1;

        if (!previousRecipientId) {
          await tx.branch.update({
            where: { id: child.id },
            data: {
              parentBranchId: branch.parentBranchId ?? mainBranch.id,
              branchPointMessageId: branch.branchPointMessageId,
            },
          });

          if (forkIdx >= 0) {
            const sliceIds = ownMessages
              .slice(0, forkIdx + 1)
              .map((m) => m.id);
            if (sliceIds.length > 0) {
              await tx.message.updateMany({
                where: { id: { in: sliceIds } },
                data: { branchId: child.id },
              });
            }
          }
        } else {
          const prevForkMessageId =
            previousCutoff >= 0 ? ownMessages[previousCutoff]?.id ?? null : null;

          await tx.branch.update({
            where: { id: child.id },
            data: {
              parentBranchId: previousRecipientId,
              branchPointMessageId: prevForkMessageId,
            },
          });

          if (forkIdx > previousCutoff) {
            const sliceIds = ownMessages
              .slice(previousCutoff + 1, forkIdx + 1)
              .map((m) => m.id);
            if (sliceIds.length > 0) {
              await tx.message.updateMany({
                where: { id: { in: sliceIds } },
                data: { branchId: child.id },
              });
            }
          }
        }

        previousRecipientId = child.id;
        previousCutoff = Math.max(previousCutoff, forkIdx);
      }
    }

    if (branch.conversation.activeBranchId === branch.id) {
      await tx.conversation.update({
        where: { id: conversationId },
        data: { activeBranchId: branch.parentBranchId ?? mainBranch.id },
      });
    }

    await tx.branch.delete({ where: { id: branch.id } });
  });

  revalidatePath(`/c/${conversationId}`);
  return buildBranchState(conversationId);
}
