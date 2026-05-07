const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const MODEL = 'gemini-embedding-001';
const OUTPUT_DIM = 768;

async function embedOne(text: string, apiKey: string): Promise<number[]> {
  const url = `${ENDPOINT}/${MODEL}:embedContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${MODEL}`,
      content: { parts: [{ text }] },
      outputDimensionality: OUTPUT_DIM,
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini embed failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as { embedding: { values: number[] } };
  return data.embedding.values;
}

export async function embedQuery(text: string, apiKey: string): Promise<number[]> {
  return embedOne(text, apiKey);
}

export async function embedDocuments(
  texts: string[],
  apiKey: string,
  concurrency = 5,
): Promise<number[][]> {
  const out = new Array<number[]>(texts.length);
  for (let i = 0; i < texts.length; i += concurrency) {
    const slice = texts.slice(i, i + concurrency);
    const results = await Promise.all(slice.map((t) => embedOne(t, apiKey)));
    for (let j = 0; j < results.length; j++) out[i + j] = results[j];
  }
  return out;
}

export const EMBED_DIM = OUTPUT_DIM;
