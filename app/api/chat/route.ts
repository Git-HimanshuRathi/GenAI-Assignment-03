import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenerativeAI, type Content } from '@google/generative-ai';
import { QdrantClient } from '@qdrant/js-client-rest';
import { embedQuery } from '@/lib/embed';

export const runtime = 'nodejs';
export const maxDuration = 30;

const QDRANT_URL = process.env.QDRANT_URL ?? 'http://localhost:6333';
const QDRANT_API_KEY = process.env.QDRANT_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const CHAT_MODEL = process.env.CHAT_MODEL ?? 'gemini-2.5-flash-lite';
const TOP_K = 5;

type ChatTurn = { role: 'user' | 'assistant'; content: string };
type Payload = { content: string; page: number; source: string };

export async function POST(req: NextRequest) {
  try {
    if (!GEMINI_API_KEY) {
      return NextResponse.json({ error: 'GEMINI_API_KEY is not set' }, { status: 500 });
    }

    const body = (await req.json()) as {
      collectionId?: string;
      question?: string;
      history?: ChatTurn[];
    };
    const { collectionId, question, history = [] } = body;
    if (!collectionId || !question) {
      return NextResponse.json({ error: 'Missing collectionId or question' }, { status: 400 });
    }

    // 1. Embed the question.
    const queryVector = await embedQuery(question, GEMINI_API_KEY);

    // 2. Retrieve top-K most similar chunks from Qdrant.
    const client = new QdrantClient({ url: QDRANT_URL, apiKey: QDRANT_API_KEY });
    const search = await client.search(collectionId, {
      vector: queryVector,
      limit: TOP_K,
      with_payload: true,
    });

    const contextBlocks = search
      .map((hit, i) => {
        const p = hit.payload as Payload;
        return `[Source ${i + 1} | page ${p.page}]\n${p.content}`;
      })
      .join('\n\n');

    const systemInstruction = `You are a helpful assistant that answers questions strictly based on the provided document context.

Rules:
- Use ONLY the context below. Do not draw on outside knowledge.
- If the context does not contain enough information to answer, reply: "The document does not cover this."
- Cite sources inline using [page N] notation when you use information from a passage.
- Be concise and accurate.

CONTEXT:
${contextBlocks}`;

    // 3. Generate the answer with Gemini chat.
    const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
    const chatModel = genAI.getGenerativeModel({
      model: CHAT_MODEL,
      systemInstruction,
      generationConfig: { temperature: 0.1 },
    });

    const historyContents: Content[] = history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const chat = chatModel.startChat({ history: historyContents });
    const result = await chat.sendMessage(question);
    const answer = result.response.text();

    const sources = search.map((hit) => {
      const p = hit.payload as Payload;
      return {
        page: p.page,
        snippet: p.content.length > 240 ? p.content.slice(0, 240) + '…' : p.content,
      };
    });

    return NextResponse.json({ answer, sources });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Chat failed';
    console.error('Chat error:', err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
