# ChaiGPT — Streaming AI Chat with Web Search & Conversation Branching

A ChatGPT-inspired streaming AI chat application built with **Next.js 16**, **React 19**, **Vercel AI SDK v7**, **Prisma + PostgreSQL**, **Clerk Auth**, and **local Ollama (`qwen2.5:3b`)** (with optional OpenAI cloud fallback).

---

## Features Implemented

### Phase 1: AI Tools — Automatic Live Web Search
- **Autonomous Tool Calling**: Uses AI SDK `streamText` with `stopWhen: stepCountIs(5)` and the `webSearch` tool (`features/ai/tools/web-search.ts`). The LLM decides when real-time information is needed, or users can toggle `Web Search: Auto / Always / Off` directly in the composer.
- **Zero-Config Live Search + Tavily Support**: Aggregates live public web results (Bing RSS, Wikipedia Search API, and DuckDuckGo Instant Answer API) with zero API keys required out of the box, and automatically upgrades to **Tavily Search** when `TAVILY_API_KEY` is configured.
- **Streaming Tool Execution UI**: `ToolCallCard` (`features/conversation/components/tool-call-card.tsx`) streams live progress (`Searching the web…`), expandable source cards with external links, instant summaries, and graceful error states.
- **Database Persistence**: Full `UIMessage.parts` (text, tool calls, tool inputs, and tool outputs) are persisted in PostgreSQL (`Message.parts` JSONB) and reloaded cleanly across page refreshes and multi-turn conversations.

### Phase 2: Conversation Branching
- **Branch From Any Message**: Click the branch button (`GitBranchPlus`) on any user or assistant message to create a new independent branch from that exact point.
- **Shared Prefix History**: Branches reference `parentBranchId` and `branchPointMessageId` (`Branch` model in `prisma/schema.prisma`), preserving the original conversation history up to the branch point without duplicating rows (`features/branches/utils/resolve-branch.ts`).
- **Branch Navigation & Fork Pills**:
  - Header `BranchNavigator` (`features/conversation/components/branch-navigator.tsx`) displays the branch tree, message counts, active branch indicator, rename dialog, delete confirmation, and quick branch creation.
  - Inline branch pills appear directly underneath messages where forks exist so you can jump between sibling/child branches in context.
- **Safe Branch Deletion**: Deleting any non-default branch safely reassigns any shared prefix messages needed by nested child branches inside a Prisma transaction.

### Local LLM via Ollama (No OpenAI API Key Needed)
- Configured in `features/ai/utils/model.ts` using `@ai-sdk/openai`'s `createOpenAI({ baseURL }).chat(model)` pointing at local Ollama (`http://localhost:11434/v1`).
- Defaults to **`qwen2.5:3b`** (~1.9 GB Q4_K_M quantization) with native tool calling support, tuned to run smoothly on 16 GB Apple Silicon Macs.

---

## Tech Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **AI & Streaming**: Vercel AI SDK (`ai` v7, `@ai-sdk/react`, `@ai-sdk/openai`), Streamdown
- **Database**: PostgreSQL + Prisma 7 (`@prisma/adapter-pg`)
- **Authentication**: Clerk (`@clerk/nextjs`)
- **UI & State**: Tailwind CSS v4, shadcn/Base UI, TanStack React Query, Lucide Icons, Sonner

---

## Local Setup

### 1. Prerequisites
- Node.js 20+ (or Bun 1.x)
- [Ollama](https://ollama.com/) installed and running
- A PostgreSQL database (local Postgres or free hosted Neon/Supabase)
- A [Clerk](https://clerk.com/) application for auth keys

### 2. Pull the Lightweight Local Model
```bash
ollama pull qwen2.5:3b
```
Verify Ollama is serving on `http://localhost:11434`:
```bash
ollama list
```

### 3. Install Dependencies
```bash
bun install
# or: npm install
```

### 4. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your `DATABASE_URL` and Clerk keys:
```bash
cp .env.example .env
```

### 5. Run Prisma Migrations & Generate Client
```bash
npx prisma generate
npx prisma migrate deploy
```

### 6. Start the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

---

## Deployment Notes (Vercel / Cloud)

Local Ollama runs on your machine (`localhost:11434`). When deploying publicly (e.g. to Vercel):
1. Set `DATABASE_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `CLERK_SECRET_KEY` in your hosting environment.
2. Either point `OLLAMA_BASE_URL` to a publicly reachable Ollama endpoint, **or** set `AI_PROVIDER="openai"` and `OPENAI_API_KEY="..."` to use OpenAI in production.
3. Optionally set `TAVILY_API_KEY` for production-grade web search.

---

## Project Structure (Key Additions)

```text
app/
  api/chat/route.ts                     # Streaming chat API with webSearch tool & branch scoping
  (root)/c/[id]/page.tsx                # Server-loaded conversation + branch state
features/
  ai/
    actions/chat-store.ts               # Branch-aware message & tool-part persistence
    tools/web-search.ts                 # Web search tool (Tavily + Bing RSS / Wiki / DDG IA)
    utils/model.ts                      # Ollama / OpenAI chat completions model factory
  branches/
    actions/branch-actions.ts           # Server actions: create, switch, rename, delete branches
    hooks/use-branches.ts               # TanStack Query branch mutations
    utils/resolve-branch.ts             # Ancestor-chain message resolution
    types.ts                            # BranchSummary & ConversationBranchState types
  conversation/
    components/
      branch-navigator.tsx              # Header branch tree switcher, rename & delete dialogs
      tool-call-card.tsx                # Expandable live tool execution & web sources card
      chat-messages.tsx                 # Part-based rendering, inline fork pills, retry & errors
      chat-composer.tsx                 # Composer with Web Search mode toggle & model indicator
      conversation-view.tsx             # Client chat coordinator
prisma/
  schema.prisma                         # Conversation, Branch, Message models
```
