'use client';

import { useState, useRef, useEffect } from 'react';

type Source = { page: number; snippet: string };
type Message = { role: 'user' | 'assistant'; content: string; sources?: Source[] };

export default function Home() {
  const [doc, setDoc] = useState<{ collectionId: string; fileName: string; chunks: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, thinking]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    const file = fileInputRef.current?.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    setMessages([]);
    setDoc(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Upload failed');
      setDoc(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      setUploadError(msg);
    } finally {
      setUploading(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || !doc || thinking) return;
    const question = input.trim();
    setInput('');
    const next = [...messages, { role: 'user' as const, content: question }];
    setMessages(next);
    setThinking(true);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionId: doc.collectionId,
          question,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Chat failed');
      setMessages([...next, { role: 'assistant', content: data.answer, sources: data.sources }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chat failed';
      setMessages([...next, { role: 'assistant', content: `Error: ${msg}` }]);
    } finally {
      setThinking(false);
    }
  }

  return (
    <main>
      <header>
        <h1>NotebookLM-style RAG</h1>
        <p>Upload a PDF or .txt file, then ask questions grounded in its content.</p>
      </header>

      <section className="upload-section">
        <form onSubmit={handleUpload}>
          <input ref={fileInputRef} type="file" accept=".pdf,.txt" disabled={uploading} />
          <button type="submit" disabled={uploading}>
            {uploading ? 'Indexing…' : 'Upload & Index'}
          </button>
        </form>
        {doc && (
          <div className="doc-info">
            Indexed <strong>{doc.fileName}</strong> into {doc.chunks} chunks. Ask away.
          </div>
        )}
        {uploadError && <div className="error">{uploadError}</div>}
      </section>

      {doc && (
        <section className="chat-section">
          <div className="messages">
            {messages.length === 0 && (
              <div className="empty-hint">Ask anything about {doc.fileName}.</div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`msg msg-${m.role}`}>
                <div className="msg-content">{m.content}</div>
                {m.sources && m.sources.length > 0 && (
                  <div className="sources">
                    <div className="sources-title">Sources</div>
                    {m.sources.map((s, j) => (
                      <div key={j} className="source">
                        <span className="page">Page {s.page}</span>
                        <span className="snippet">{s.snippet}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {thinking && <div className="msg msg-assistant thinking">Thinking…</div>}
            <div ref={messagesEndRef} />
          </div>
          <form className="composer" onSubmit={handleSend}>
            <input
              type="text"
              placeholder="Ask a question about the document…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={thinking}
            />
            <button type="submit" disabled={thinking || !input.trim()}>
              Send
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
