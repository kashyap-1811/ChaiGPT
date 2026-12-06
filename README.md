# ChaiGPT — Streaming AI Chat with Web Search & Conversation Branching

ChaiGPT is a full-stack, ChatGPT-style streaming AI chat application built with **Next.js 16 (App Router)**, **React 19**, **Vercel AI SDK v7**, **Prisma + PostgreSQL (NeonDB)**, **Clerk Authentication**, and **local LLM inference via Ollama (`qwen2.5:3b`)** (with zero-code-change support for OpenAI-compatible cloud providers on deployment).

It extends the base ChaiGPT Build starter with two production-grade capabilities:
1. **Phase 1 — Autonomous AI Tool Calling (Live Web Search)**
2. **Phase 2 — Multi-Branch Conversation Tree (Chat Branching)**

---

## Key Capabilities

### 1. Autonomous Web Search Tool Calling
- **LLM-Driven Decisions & Two-Phase Synthesis**: Uses `createUIMessageStream` + `streamText` with `tools: { webSearch }` and `stopWhen: stepCountIs(2)` ([app/api/chat/route.ts](app/api/chat/route.ts)). The model automatically invokes `webSearch` for real-time topics (news, job listings, prices, weather, software releases, links) and answers directly for math, general coding, or greetings. If a model spends all tool steps searching without emitting final prose, a clean tool-free synthesis step automatically streams the final answer from the retrieved results.
- **Interactive Search Modes**: Switch between **`Web Search: Auto`** (model decides), **`Web Search: Always`** (forces search on step 1 via `prepareStep`), and **`Web Search: Off`** directly from the composer ([features/conversation/components/chat-composer.tsx](features/conversation/components/chat-composer.tsx)).
- **Resilient Dual-Layer Search Engine** ([features/ai/tools/web-search.ts](features/ai/tools/web-search.ts)):
  - **Primary (Optional Free Key)**: Uses **Tavily Search API** (`https://api.tavily.com/search`) when `TAVILY_API_KEY` is set, returning instant summaries and rich snippets.
  - **Automatic Zero-Key Fallback**: Aggregates **Google News RSS**, **Bing News RSS** (unwrapping direct publisher URLs), **Wikipedia Search & Intro Extracts**, and **DuckDuckGo Instant Answers** with stop-word stripping, keyword-relevance filtering, and date-aware ranking.
- **Streaming Tool UI & Error Handling** ([features/conversation/components/tool-call-card.tsx](features/conversation/components/tool-call-card.tsx)):
  - Displays live execution progress (`Searching the web "…"`, `Live` badge) while the tool runs.
  - Renders expandable `<details>/<summary>` source cards with clickable external links, publisher domains, dates, and snippets once complete.
  - Surfaces tool errors, unreachable Ollama errors, and stream failures gracefully with a one-click **Retry** button.
- **Full Database Persistence** ([features/ai/actions/chat-store.ts](features/ai/actions/chat-store.ts)): Persists the complete `UIMessage.parts` array (text parts, tool call inputs, and tool outputs) in PostgreSQL `Message.parts` (`JSONB`) so tool cards and conversation context survive page reloads and multi-turn follow-ups.

### 2. Conversation Branching
- **Branch From Any Message**: Click the branch action (`GitBranchPlus`) on **any** user or assistant message to fork a new independent conversation branch from that exact point ([features/conversation/components/chat-messages.tsx](features/conversation/components/chat-messages.tsx)).
- **Shared History Without Duplication** ([features/branches/utils/resolve-branch.ts](features/branches/utils/resolve-branch.ts)):
  - Each `Branch` stores `parentBranchId` and `branchPointMessageId` in PostgreSQL ([prisma/schema.prisma](prisma/schema.prisma)).
  - `resolveBranchChainMessages` walks the ancestor chain (`Main -> Branch 1 -> Branch 2`) and slices each ancestor up to its fork message, sharing prior history by reference while keeping each branch's subsequent messages isolated.
  - Ancestor messages are protected from modification when child branches save new replies.
- **Branch Navigation & Management** ([features/conversation/components/branch-navigator.tsx](features/conversation/components/branch-navigator.tsx), [features/branches/actions/branch-actions.ts](features/branches/actions/branch-actions.ts)):
  - **Header Branch Switcher**: Indented branch tree showing active branch, total branch count, parent lineage, and per-branch message counts.
  - **Inline Fork Pills**: Messages with forked child branches display interactive branch pills right beneath the message so you can jump between parallel threads in context.
  - **Rename & Safe Delete**: Accessible rename dialog and delete confirmation (`AlertDialog`). The default `Main` branch is protected from deletion, and deleting an intermediate branch safely reassigns required shared prefix messages to child branches inside a `prisma.$transaction`.
  - **Branch From User Prompt**: If a branch ends on a user message, a **Generate assistant reply from this branch point** action lets you generate an alternative answer immediately.

### 3. Streaming Chat Experience & Local / Cloud LLM Support
- **Local Model via Ollama + Cloud Groq Support**: Configured in [features/ai/utils/model.ts](features/ai/utils/model.ts) using `@ai-sdk/openai`'s `createOpenAI({ baseURL }).chat(model)` against `/v1/chat/completions`. Defaults locally to **`qwen2.5:3b`** (~1.9 GB `Q4_K_M`, native tool calling, tuned with repetition penalties and `maxOutputTokens: 1200` for 16 GB Apple Silicon Macs) and supports **Groq Cloud** (`openai/gpt-oss-20b` default) for zero-cost cloud/Vercel deployments.
- **Abort / Stop Streaming**: Click the **Stop** button in the composer during generation to abort both the UI stream and local Ollama inference via `req.signal`.
- **Chat Management & Auth**: Clerk authentication with automatic race-safe user onboarding ([features/auth/action/onboard.ts](features/auth/action/onboard.ts), [features/auth/action/require-user.ts](features/auth/action/require-user.ts)), sidebar conversation list with pin/rename/delete, dark/light theme toggle, and Streamdown markdown rendering (code blocks, math, Mermaid, CJK).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16.2 (App Router, Turbopack), React 19, TypeScript |
| AI & Streaming | Vercel AI SDK (`ai` v7), `@ai-sdk/react`, `@ai-sdk/openai`, `zod`, `streamdown` |
| Local / Cloud LLM | Ollama (`qwen2.5:3b` default), Groq Cloud (`openai/gpt-oss-20b` default), or OpenAI |
| Web Search | Tavily Search API + Google News RSS / Bing News RSS / Wikipedia / DuckDuckGo IA fallback |
| Database & ORM | PostgreSQL (NeonDB) + Prisma 7 (`@prisma/adapter-pg`) |
| Authentication | Clerk (`@clerk/nextjs`) |
| UI & Client State | Tailwind CSS v4, shadcn / Base UI, TanStack React Query v5, Lucide Icons, Sonner |

---

## Architecture Overview

```text
Browser (ConversationView + useChat)
  │
  ├── Branch Operations (Server Actions: createBranchFromMessage, switchBranch, renameBranch, deleteBranch)
  │     └── PostgreSQL (Branch tree + Message.branchId)
  │
  └── POST /api/chat (id, message, branchId, webSearchMode)
        ├── Verify Clerk auth + conversation & branch ownership
        ├── Load ancestor-resolved branch history (loadChatMessages)
        ├── Persist user message to active branch
        ├── Phase 1: streamText({ model, tools: { webSearch }, stopWhen: stepCountIs(2), abortSignal })
        │     ├── Step 1: Model invokes webSearch (Tavily or public fallback, compact snippets)
        │     └── Step 2: Model streams final synthesized answer
        ├── Phase 2 (Fallback): If Phase 1 ended without final text, stream a tool-free synthesis pass from retrieved results
        └── onEnd: Persist assistant UIMessage.parts (text + tool calls + tool results)
```

---

## Project Structure

```text
app/
  (auth)/sign-in/[[...sign-in]]/page.tsx   # Clerk sign-in page
  (root)/layout.tsx                        # Protected app shell + user sync
  (root)/page.tsx                          # Creates/redirects to new chat
  (root)/c/[id]/page.tsx                   # Server-loaded conversation & branch state
  api/chat/route.ts                        # Streaming chat + tool loop + branch persistence
  layout.tsx                               # Root providers (Clerk, Query, Theme, Toaster)
components/
  ai-elements/                             # Conversation container, loader, markdown message parts
  providers/                               # QueryProvider & ThemeProvider
  ui/                                      # shadcn / Base UI primitives
features/
  ai/
    actions/chat-store.ts                  # Branch-scoped UIMessage loading & upserts
    tools/web-search.ts                    # webSearch tool (Tavily + public web fallback)
    utils/message-parts.ts                 # UIMessage parts normalizer
    utils/model.ts                         # Ollama / OpenAI-compatible model factory
  auth/action/                             # Race-safe Clerk -> Prisma onboarding & requireUser
  branches/
    actions/branch-actions.ts              # Create, switch, rename, delete branch actions
    hooks/use-branches.ts                  # TanStack Query branch mutation hooks
    utils/resolve-branch.ts                # Ancestor-chain resolution & branch naming
    types.ts                               # BranchSummary & ConversationBranchState types
  conversation/
    actions/conversation-actions.ts        # Conversation CRUD
    components/                            # BranchNavigator, ToolCallCard, ChatMessages, ChatComposer, AppSidebar
    hooks/use-conversation.ts              # Conversation query & mutation hooks
prisma/
  schema.prisma                            # User, Conversation, Branch, Message models
  migrations/                              # PostgreSQL migrations (including chat branching)
```

---

## Environment Variables

Copy [.env.example](.env.example) to `.env` and configure the values:

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`sslmode=verify-full` recommended for Neon/pg) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Clerk publishable key (`pk_test_...` / `pk_live_...`) |
| `CLERK_SECRET_KEY` | Yes | Clerk secret key (`sk_test_...` / `sk_live_...`) |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Yes | Set to `"/sign-in"` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | Yes | Set to `"/"` |
| `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | Yes | Set to `"/"` |
| `AI_PROVIDER` | No | `"ollama"` (default locally), `"groq"` (free cloud for Vercel), or `"openai"` |
| `OLLAMA_BASE_URL` | No | Defaults to `"http://localhost:11434/v1"` |
| `OLLAMA_MODEL` | No | Defaults to `"qwen2.5:3b"` |
| `OLLAMA_API_KEY` | No | Defaults to `"ollama"` |
| `GROQ_API_KEY` | No | Used when `AI_PROVIDER="groq"` (or auto-selected in production if `OLLAMA_BASE_URL` is unset) |
| `GROQ_MODEL` | No | Defaults to `"openai/gpt-oss-20b"` |
| `OPENAI_API_KEY` | No | Used when `AI_PROVIDER="openai"` |
| `OPENAI_MODEL` | No | Defaults to `"gpt-4o-mini"` |
| `TAVILY_API_KEY` | No | Optional Tavily API key (1,000 free searches/month); falls back to built-in public search if omitted |

---

## Local Development Setup

### 1. Prerequisites
- **Node.js 20+** (or Bun 1.x)
- **[Ollama](https://ollama.com/)** installed and running
- A **PostgreSQL** database (e.g. [NeonDB](https://console.neon.tech))
- A **[Clerk](https://dashboard.clerk.com)** application

### 2. Pull the Local Ollama Model
```bash
ollama pull qwen2.5:3b
```
Confirm the model is available (`ollama list`) and note that Ollama loads it on demand when you chat (`ollama ps`) and unloads it after idle timeout (you can also run `ollama stop qwen2.5:3b` to free RAM immediately).

### 3. Install Dependencies
```bash
bun install
# or: npm install
```

### 4. Configure `.env` & Run Migrations
```bash
cp .env.example .env
# Fill in DATABASE_URL, Clerk keys, and optionally TAVILY_API_KEY

npx prisma generate
npx prisma migrate deploy
```

### 5. Start the App
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000), sign in via Clerk, and start chatting.

---

## Deploying to Vercel (Important Note on Local Ollama)

> **Can Vercel pull and run Ollama directly?**
> **No.** Vercel runs Next.js routes inside stateless, ephemeral Serverless Functions with no GPU, no persistent background daemon, and filesystem limits—so you cannot run `ollama pull` or `ollama serve` on Vercel itself.

### How to Deploy Live on Vercel
1. Push your repository to GitHub (`.env` is gitignored; `postinstall` automatically runs `prisma generate` during Vercel builds).
2. Create a free [Groq](https://console.groq.com) API key (no credit card required).
3. Import the repository in **Vercel** and add your Environment Variables in **Project Settings → Environment Variables**:
   - `DATABASE_URL` (your NeonDB URL with `sslmode=verify-full`)
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and Clerk redirect URLs
   - `AI_PROVIDER="groq"`, `GROQ_API_KEY="gsk_..."`, `GROQ_MODEL="openai/gpt-oss-20b"`
   - `TAVILY_API_KEY="tvly-..."` (optional, for enhanced web search)
4. Deploy—Vercel will build and serve the live app cleanly while your local `.env` continues using Ollama (`qwen2.5:3b`).
