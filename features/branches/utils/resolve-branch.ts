export type BranchNode = {
  id: string;
  conversationId: string;
  name: string;
  isDefault: boolean;
  parentBranchId: string | null;
  branchPointMessageId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type BranchMessageNode = {
  id: string;
  branchId: string | null;
  createdAt: Date;
};

/**
 * Resolves the ordered list of messages visible on `targetBranchId` by walking
 * the ancestor chain (`parentBranchId` + `branchPointMessageId`) so shared
 * history is preserved without duplicating records.
 */
export function resolveBranchChainMessages<T extends BranchMessageNode>(
  branches: BranchNode[],
  allMessages: T[],
  targetBranchId: string
): {
  chain: BranchNode[];
  messages: T[];
  ancestorMessageIds: Set<string>;
} {
  const branchMap = new Map(branches.map((branch) => [branch.id, branch]));
  const target = branchMap.get(targetBranchId);
  if (!target) {
    return { chain: [], messages: [], ancestorMessageIds: new Set() };
  }

  // Walk from target up to root while guarding against malformed cycles.
  const reversedChain: BranchNode[] = [];
  const visited = new Set<string>();
  let cursor: BranchNode | undefined = target;
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    reversedChain.push(cursor);
    cursor = cursor.parentBranchId
      ? branchMap.get(cursor.parentBranchId)
      : undefined;
  }
  const chain = reversedChain.reverse();

  const rootBranchId = chain[0]?.id ?? targetBranchId;
  const messagesByBranch = new Map<string, T[]>();
  for (const msg of allMessages) {
    const ownerId = msg.branchId ?? rootBranchId;
    const list = messagesByBranch.get(ownerId);
    if (list) {
      list.push(msg);
    } else {
      messagesByBranch.set(ownerId, [msg]);
    }
  }

  const resolved: T[] = [];
  const ancestorMessageIds = new Set<string>();

  for (let i = 0; i < chain.length; i += 1) {
    const current = chain[i];
    const branchMessages = messagesByBranch.get(current.id) ?? [];
    const isTarget = i === chain.length - 1;

    if (isTarget) {
      resolved.push(...branchMessages);
      continue;
    }

    const nextChild = chain[i + 1];
    const forkMessageId = nextChild.branchPointMessageId;
    if (!forkMessageId) continue;

    const forkIndex = branchMessages.findIndex(
      (msg) => msg.id === forkMessageId
    );
    if (forkIndex === -1) continue;

    const sharedSlice = branchMessages.slice(0, forkIndex + 1);
    for (const msg of sharedSlice) {
      ancestorMessageIds.add(msg.id);
    }
    resolved.push(...sharedSlice);
  }

  return { chain, messages: resolved, ancestorMessageIds };
}

/**
 * Generates a unique, readable branch name (e.g., "Branch 1", "Branch 2", or
 * a sanitized user-supplied name).
 */
export function buildNextBranchName(
  existingBranches: Pick<BranchNode, "name">[],
  requestedName?: string
): string {
  const trimmed = requestedName?.trim();
  if (trimmed) return trimmed.slice(0, 60);

  const existingNames = new Set(
    existingBranches.map((b) => b.name.trim().toLowerCase())
  );
  let counter = 1;
  while (existingNames.has(`branch ${counter}`)) {
    counter += 1;
  }
  return `Branch ${counter}`;
}
