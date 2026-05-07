# NotebookLM-style RAG

A small web app that lets you upload a PDF or text file and chat with its contents using a Retrieval-Augmented Generation pipeline. Built for GenAI Assignment 03.

## Stack

- **Next.js 16** (App Router) — UI + API routes
- **Google Gemini** (free tier) — `text-embedding-004` for embeddings, `gemini-2.0-flash` (configurable) for generation
- **Qdrant** — vector database (local Docker for dev, Qdrant Cloud for prod)
- **LangChain** — `RecursiveCharacterTextSplitter` for chunking, `@langchain/google-genai` wrappers
- **unpdf** — serverless-friendly PDF text extraction

## RAG pipeline

1. **Ingestion** — user uploads a `.pdf` or `.txt` file from the browser.
2. **Extraction** — `unpdf` returns one text string per PDF page; `.txt` files become a single page.
3. **Chunking** — each page is split independently with `RecursiveCharacterTextSplitter` (`chunkSize: 1000`, `chunkOverlap: 200`). The splitter walks `\n\n` → `\n` → `. ` → ` ` → character, so semantically related text stays together. Page numbers ride along on every chunk for citations.
4. **Embedding** — all chunks are embedded in a single batch using Gemini's `text-embedding-004` (768-d).
5. **Indexing** — every upload gets a fresh Qdrant collection (`doc_<uuid>`) so multiple documents stay isolated. Cosine similarity, payload `{ content, page, source }`.
6. **Retrieval** — the user's question is embedded and the top 5 chunks are pulled from Qdrant.
7. **Generation** — a system prompt instructs Gemini (`gemini-2.0-flash`) to answer **only** from the retrieved context, refuse out-of-scope questions, and cite pages inline. The retrieved chunks are also returned to the UI so the user can audit the grounding.

### Why this chunking strategy

Splitting per-page (rather than concatenating the whole document) gives every chunk an accurate page number for citations. Recursive character splitting prefers paragraph and sentence boundaries before falling back to character-level cuts, which preserves more semantic context inside each chunk than fixed-size splitting. A 200-token overlap keeps ideas that straddle a chunk boundary recoverable on retrieval.

## Running locally

### Prerequisites

- Node 18+
- A free Gemini API key from [aistudio.google.com](https://aistudio.google.com)
- Qdrant — local via Docker, or a free [Qdrant Cloud](https://cloud.qdrant.io) cluster

### Start Qdrant locally

```bash
docker run -p 6333:6333 qdrant/qdrant
```

### Configure env

```bash
cp .env.example .env.local
# Fill in GEMINI_API_KEY (and QDRANT_URL/QDRANT_API_KEY if using cloud)
```

### Install + run

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Deploying to Vercel

1. Push this repo to GitHub.
2. Create a free 1GB cluster at [Qdrant Cloud](https://cloud.qdrant.io) and copy the URL + API key.
3. Import the repo into Vercel.
4. Set environment variables in the Vercel project:
   - `GEMINI_API_KEY`
   - `QDRANT_URL` — e.g. `https://xxxxxxxx.eu-central-1-0.aws.cloud.qdrant.io`
   - `QDRANT_API_KEY`
   - `CHAT_MODEL` (optional, defaults to `gemini-2.0-flash`)
5. Deploy.

### Caveats

- Vercel Hobby tier has a **4.5 MB request body limit** — very large PDFs may need to be split or hosted on Pro.
- Indexing runs synchronously inside the upload route; `maxDuration` is set to 60 s, which comfortably handles documents up to a few hundred pages.
- This app stores no auth/session — every page load starts fresh. Closing the tab loses the reference to the indexed collection (the data stays in Qdrant but the UI no longer knows the collection ID).

## Project layout

```
app/
  api/
    upload/route.ts   ingest → chunk → embed → index
    chat/route.ts     embed query → retrieve → generate
  page.tsx            upload + chat UI
  layout.tsx
  globals.css
next.config.js
package.json
tsconfig.json
```
