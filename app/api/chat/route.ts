import {
  ensureConversationDefaultBranch,
  loadChatMessages,
  saveChatMessages,
} from "@/features/ai/actions/chat-store";
import { webSearchTool } from "@/features/ai/tools/web-search";
import {
  DEFAULT_OLLAMA_BASE_URL,
  getActiveModelInfo,
  getChatModel,
} from "@/features/ai/utils/model";
import { requireUser } from "@/features/auth/action/require-user";
import { prisma } from "@/lib/db";
import { auth } from "@clerk/nextjs/server";
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isTextUIPart,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
  type UIMessageChunk,
  type UIMessageStreamWriter,
} from "ai";

export type WebSearchMode = "auto" | "always" | "off";

type ChatRequestBody = {
  message?: UIMessage;
  id: string;
  branchId?: string | null;
  webSearchMode?: WebSearchMode;
  /** Optional regeneration trigger when continuing from a branch ending on a user message. */
  regenerateFromLastUser?: boolean;
};

/** Formats provider/connection errors into actionable user-facing messages. */
function formatStreamError(error: unknown, modelLabel: string): string {
  const message =
    error instanceof Error ? error.message : "An unexpected error occurred.";

  if (
    /ECONNREFUSED|fetch failed|Failed to fetch|connect/i.test(message) &&
    modelLabel.startsWith("Ollama")
  ) {
    return `Could not reach Ollama at ${DEFAULT_OLLAMA_BASE_URL}. Make sure the Ollama app or server is running and the model is pulled.`;
  }

  return message;
}

/** Pipes every UI message chunk sequentially into a stream writer. */
async function pipeStreamToWriter(
  stream: ReadableStream<UIMessageChunk>,
  writer: UIMessageStreamWriter<UIMessage>
) {
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      writer.write(value);
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * POST /api/chat — Streams an AI assistant reply for a conversation branch.
 *
 * Supports automatic LLM tool calling (`webSearch`), multi-step tool loops,
 * tool-free fallback synthesis if a model exhausts tool steps, and full
 * branch-scoped persistence of tool calls and responses.
 */
export async function POST(req: Request) {
  await auth.protect();

  const {
    message,
    id,
    branchId,
    webSearchMode = "auto",
    regenerateFromLastUser = false,
  }: ChatRequestBody = await req.json();

  if (!id || (!message && !regenerateFromLastUser)) {
    return new Response("Missing message or conversation id", { status: 400 });
  }

  const user = await requireUser();

  const conversation = await prisma.conversation.findFirst({
    where: {
      id,
      userId: user.id,
    },
  });

  if (!conversation) {
    return new Response("Conversation not found", { status: 404 });
  }

  const mainBranch = await ensureConversationDefaultBranch(id);
  let targetBranchId = mainBranch.id;

  if (branchId) {
    const requestedBranch = await prisma.branch.findFirst({
      where: { id: branchId, conversationId: id },
      select: { id: true },
    });
    if (!requestedBranch) {
      return new Response("Branch not found", { status: 404 });
    }
    targetBranchId = requestedBranch.id;
  } else if (conversation.activeBranchId) {
    const activeBranch = await prisma.branch.findFirst({
      where: { id: conversation.activeBranchId, conversationId: id },
      select: { id: true },
    });
    if (activeBranch) {
      targetBranchId = activeBranch.id;
    }
  }

  if (conversation.activeBranchId !== targetBranchId) {
    await prisma.conversation.update({
      where: { id },
      data: { activeBranchId: targetBranchId },
    });
  }

  const previousMessages = await loadChatMessages(id, targetBranchId);

  let messages: UIMessage[];
  if (message) {
    const alreadySaved = previousMessages.some(
      (storedMessage) => storedMessage.id === message.id
    );
    messages = alreadySaved ? previousMessages : [...previousMessages, message];

    if (!alreadySaved) {
      await saveChatMessages(id, [message], {
        branchId: targetBranchId,
        updateTitle: true,
      });
    }
  } else {
    if (previousMessages.length === 0) {
      return new Response("No messages in branch to continue from", {
        status: 400,
      });
    }
    messages = previousMessages;
  }

  const modelInfo = getActiveModelInfo(conversation.model);
  const today = new Date().toISOString().slice(0, 10);
  const baseSystem =
    conversation.systemPrompt?.trim() ||
    `You are ChaiGPT, a helpful, accurate AI assistant. Today's date is ${today}. Keep answers concise, well-structured, and never repeat the same point or list item.`;

  const systemPrompt =
    webSearchMode === "off"
      ? baseSystem
      : `${baseSystem}
You have a live \`webSearch\` tool enabled right now. NEVER say you cannot access the internet, browse, or search the web.
ALWAYS call \`webSearch\` before answering whenever the user asks to find, look up, search, get links, or asks about recent/latest/current information (news, job postings, prices, weather, sports, releases, websites, or facts after your training).
Only answer without \`webSearch\` for simple greetings, general coding concepts, math, or creative writing.
When you call \`webSearch\`, run one focused search (at most two), then immediately summarize the retrieved results concisely (max 5-7 bullet points unless asked for more), include the source URLs returned by the tool, and never invent links or repeat points.`;

  const tools = webSearchMode === "off" ? undefined : { webSearch: webSearchTool };

  try {
    const model = getChatModel(conversation.model);
    const modelMessages = await convertToModelMessages(messages);

    const uiStream = createUIMessageStream({
      originalMessages: messages,
      generateId: createIdGenerator({ prefix: "msg", size: 16 }),
      onError: (error) => formatStreamError(error, modelInfo.label),
      execute: async ({ writer }) => {
        const result = streamText({
          model,
          system: systemPrompt,
          messages: modelMessages,
          tools,
          stopWhen: stepCountIs(2),
          temperature: 0.4,
          frequencyPenalty: 0.5,
          presencePenalty: 0.2,
          maxOutputTokens: 1200,
          abortSignal: req.signal,
          prepareStep: ({ stepNumber }) => {
            if (webSearchMode === "always" && stepNumber === 0 && tools) {
              return {
                toolChoice: { type: "tool", toolName: "webSearch" },
              };
            }
            return undefined;
          },
          onError: ({ error }) => {
            console.error("[/api/chat] streamText error:", error);
          },
        });

        await pipeStreamToWriter(
          toUIMessageStream({
            stream: result.stream,
            sendStart: true,
            sendFinish: false,
            onError: (error) => formatStreamError(error, modelInfo.label),
          }),
          writer
        );

        const steps = await result.steps;
        const lastStep = steps.at(-1);
        const hasFinalText = Boolean(lastStep?.text?.trim());

        if (!hasFinalText) {
          // Model spent its allowed steps on tool calls without emitting final prose;
          // synthesize a clean tool-free reply from the retrieved search results.
          const toolOutputs = steps
            .flatMap((step) => step.toolResults ?? [])
            .map((toolResult) => JSON.stringify(toolResult.output))
            .join("\n\n");

          const plainHistory = messages
            .map((msg) => ({
              role: (msg.role === "assistant" ? "assistant" : "user") as
                | "assistant"
                | "user",
              content: msg.parts
                .filter(isTextUIPart)
                .map((part) => part.text)
                .join("")
                .trim(),
            }))
            .filter((msg) => msg.content.length > 0);

          const synthesis = streamText({
            model,
            system: `${baseSystem}
Summarize the retrieved web search results clearly in markdown with clickable source links. Do not claim you lack web access. If exact matches (such as a specific date filter) were not returned, share the closest relevant results found.`,
            messages: [
              ...plainHistory,
              ...(toolOutputs
                ? [
                    {
                      role: "assistant" as const,
                      content: `Retrieved web search results:\n${toolOutputs}`,
                    },
                    {
                      role: "user" as const,
                      content:
                        "Summarize those retrieved search results concisely with links to answer my last request.",
                    },
                  ]
                : []),
            ],
            temperature: 0.4,
            frequencyPenalty: 0.5,
            presencePenalty: 0.2,
            maxOutputTokens: 1200,
            abortSignal: req.signal,
            onError: ({ error }) => {
              console.error("[/api/chat] synthesis error:", error);
            },
          });

          await pipeStreamToWriter(
            toUIMessageStream({
              stream: synthesis.stream,
              sendStart: false,
              sendFinish: true,
              onError: (error) => formatStreamError(error, modelInfo.label),
            }),
            writer
          );
        } else {
          writer.write({ type: "finish" });
        }
      },
      onEnd: async ({ messages: finalMessages }) => {
        try {
          const enrichedMessages = finalMessages.map((msg, index) => {
            if (index === finalMessages.length - 1 && msg.role === "assistant") {
              return {
                ...msg,
                metadata: {
                  ...(typeof msg.metadata === "object" && msg.metadata !== null
                    ? msg.metadata
                    : {}),
                  model: modelInfo.model,
                  provider: modelInfo.provider,
                  branchId: targetBranchId,
                },
              };
            }
            return msg;
          });

          await saveChatMessages(id, enrichedMessages, {
            updateTitle: false,
            branchId: targetBranchId,
          });
        } catch (error) {
          console.error("[/api/chat] Failed to persist messages:", error);
        }
      },
    });

    return createUIMessageStreamResponse({ stream: uiStream });
  } catch (error) {
    console.error("[/api/chat] Request error:", error);
    return new Response(formatStreamError(error, modelInfo.label), {
      status: 500,
    });
  }
}
