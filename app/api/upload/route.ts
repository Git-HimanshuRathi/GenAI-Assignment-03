import { NextRequest, NextResponse } from 'next/server';
import { extractText, getDocumentProxy } from 'unpdf';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { QdrantClient } from '@qdrant/js-client-rest';
import { randomUUID } from 'crypto';
import { embedDocuments, EMBED_DIM } from '@/lib/embed';

export const runtime = 'nodejs';
export const maxDuration = 60;

const QDRANT_URL = process.env.QDRANT_URL ?? 'http://localhost:6333';
const QDRANT_API_KEY = process.env.QDRANT_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

export async function POST(req: NextRequest) {
  try {
    if (!GEMINI_API_KEY) {
      return NextResponse.json({ error: 'GEMINI_API_KEY is not set' }, { status: 500 });
    }

    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'pdf' && ext !== 'txt') {
      return NextResponse.json({ error: 'Only .pdf and .txt are supported' }, { status: 400 });
    }

    const buffer = new Uint8Array(await file.arrayBuffer());

    // 1. Extract text per page (PDFs) or as a single block (.txt)
    let pages: string[];
    if (ext === 'pdf') {
      const pdf = await getDocumentProxy(buffer);
      const result = await extractText(pdf, { mergePages: false });
      pages = Array.isArray(result.text) ? result.text : [String(result.text)];
    } else {
      pages = [new TextDecoder().decode(buffer)];
    }

    // 2. Chunk each page individually so chunks retain their source page number.
    //    Recursive character splitting keeps semantically related text together
    //    by trying paragraph -> sentence -> word boundaries before falling back
    //    to character-level splits.
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 1000,
      chunkOverlap: 200,
      separators: ['\n\n', '\n', '. ', ' ', ''],
    });

    const chunks: { content: string; page: number }[] = [];
    for (let i = 0; i < pages.length; i++) {
      const text = pages[i]?.trim();
      if (!text) continue;
      const split = await splitter.splitText(text);
      for (const c of split) {
        const trimmed = c.trim();
        if (trimmed) chunks.push({ content: trimmed, page: i + 1 });
      }
    }

    if (chunks.length === 0) {
      return NextResponse.json({ error: 'Document has no extractable text' }, { status: 400 });
    }

    // 3. Embed all chunks via Gemini's embedContent endpoint (gemini-embedding-001
    //    does not support batchEmbedContents; we run a small concurrency pool).
    const vectors = await embedDocuments(
      chunks.map((c) => c.content),
      GEMINI_API_KEY,
    );

    // 4. Create a fresh Qdrant collection per upload so different documents
    //    are fully isolated.
    const collectionId = `doc_${randomUUID().replace(/-/g, '')}`;
    const client = new QdrantClient({ url: QDRANT_URL, apiKey: QDRANT_API_KEY });

    await client.createCollection(collectionId, {
      vectors: { size: EMBED_DIM, distance: 'Cosine' },
    });

    await client.upsert(collectionId, {
      wait: true,
      points: chunks.map((c, idx) => ({
        id: idx,
        vector: vectors[idx],
        payload: { content: c.content, page: c.page, source: file.name },
      })),
    });

    return NextResponse.json({
      collectionId,
      fileName: file.name,
      chunks: chunks.length,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Upload failed';
    console.error('Upload error:', err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
