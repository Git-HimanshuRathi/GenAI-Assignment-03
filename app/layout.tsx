import './globals.css';

export const metadata = {
  title: 'NotebookLM-style RAG',
  description: 'Upload a document and chat with its contents.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
