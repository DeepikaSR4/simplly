"use client";

import { useRef, useState } from "react";
import { InputForm, ExplainOutput, RAGOutput } from "@/components/SimpllyUI";
import { AlertCircle, Coffee } from "lucide-react";

export type BlogEntry = {
  id: string;
  title: string;
  description: string;
  category: string;
  readTime: string;
  body: string;
};

type Citation = {
  id: string;
  filename: string;
  pageNumber: number;
  snippet: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  hasSufficientEvidence?: boolean;
};

type UploadedDocument = {
  file: File;
  filename: string;
  documentId: string;
  documentToken: string;
  vectorIds: string[];
  ready: boolean;
};

type HistoryMessage = { role: "user" | "assistant"; content: string };
type RetryRequest = { question: string; history: HistoryMessage[] };

const READINESS_ATTEMPTS = 30;
const READINESS_INTERVAL_MS = 3000;

function messageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(resolve, milliseconds);
    signal.addEventListener('abort', () => {
      window.clearTimeout(timeout);
      reject(new DOMException('Request cancelled', 'AbortError'));
    }, { once: true });
  });
}

export default function ClientApp({ initialBlogs: _initialBlogs }: { initialBlogs: BlogEntry[] }) {
  void _initialBlogs;
  const [topic, setTopic] = useState("");
  const [level, setLevel] = useState<"eli5" | "beginner" | "detailed">("eli5");
  const [data, setData] = useState<{ explanation: string; example: string; analogy: string } | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploadedDocument, setUploadedDocument] = useState<UploadedDocument | null>(null);
  const [loadingMessage, setLoadingMessage] = useState("Simplifying...");
  const [showDocumentUpload, setShowDocumentUpload] = useState(false);
  const [retryRequest, setRetryRequest] = useState<RetryRequest | null>(null);
  const requestController = useRef<AbortController | null>(null);
  const sessionId = useRef(0);

  const cancelActiveRequest = () => {
    sessionId.current += 1;
    requestController.current?.abort();
    requestController.current = null;
    setLoading(false);
  };

  const cleanupDocument = async (document: UploadedDocument) => {
    const response = await fetch('/api/documents', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documentId: document.documentId,
        documentToken: document.documentToken,
        vectorIds: document.vectorIds
      })
    });
    if (!response.ok) throw new Error('Remote document cleanup could not be confirmed');
  };

  const clearChat = () => {
    cancelActiveRequest();
    setMessages([]);
    setRetryRequest(null);
    setTopic("");
    setError(null);
    setData(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const confirmDocumentRemoval = () => window.confirm(
    'Remove this document? The current chat will no longer have access to its content, and the document conversation will be cleared.'
  );

  const removeCurrentDocument = async () => {
    if ((file || uploadedDocument) && !confirmDocumentRemoval()) return;
    const document = uploadedDocument;
    cancelActiveRequest();
    setMessages([]);
    setRetryRequest(null);
    setTopic("");
    setFile(null);
    setUploadedDocument(null);
    setShowDocumentUpload(false);
    setError(null);
    if (document) {
      try {
        await cleanupDocument(document);
      } catch (cleanupError) {
        setError(cleanupError instanceof Error ? cleanupError.message : 'Remote document cleanup failed');
      }
    }
  };

  const handleFileChange = async (nextFile: File | null) => {
    if (!nextFile && (file || uploadedDocument) && !confirmDocumentRemoval()) return;
    const previousDocument = uploadedDocument;
    cancelActiveRequest();
    setFile(nextFile);
    setUploadedDocument(null);
    setMessages([]);
    setRetryRequest(null);
    setData(null);
    setError(null);

    if (previousDocument) {
      try {
        await cleanupDocument(previousDocument);
      } catch (cleanupError) {
        setError(cleanupError instanceof Error ? cleanupError.message : 'Remote document cleanup failed');
      }
    }
  };

  const submitDocumentQuestion = async (
    question: string,
    history: HistoryMessage[],
    appendUserMessage: boolean
  ) => {
    const activeSession = sessionId.current;
    const controller = new AbortController();
    requestController.current?.abort();
    requestController.current = controller;
    setLoading(true);
    setError(null);
    setData(null);
    setRetryRequest(null);

    if (appendUserMessage) {
      setMessages((current) => [...current, { id: messageId(), role: 'user', content: question }]);
      setTopic("");
    }

    try {
      let currentDocument = uploadedDocument?.file === file ? uploadedDocument : null;
      if (!currentDocument) {
        if (!file) throw new Error('Choose a PDF before asking a document question');
        setLoadingMessage('Uploading document...');
        const uploadFormData = new FormData();
        uploadFormData.append('file', file);
        const uploadResponse = await fetch('/api/documents', {
          method: 'POST',
          body: uploadFormData,
          signal: controller.signal
        });
        if (!uploadResponse.ok) {
          const uploadError = await uploadResponse.json();
          throw new Error(uploadError.error?.message || 'Failed to upload document');
        }
        const uploadResult = await uploadResponse.json();
        if (sessionId.current !== activeSession) return;
        currentDocument = {
          file,
          filename: uploadResult.data.filename,
          documentId: uploadResult.data.documentId,
          documentToken: uploadResult.data.documentToken,
          vectorIds: uploadResult.data.vectorIds,
          ready: uploadResult.data.status === 'ready'
        };
        setUploadedDocument(currentDocument);
      }

      if (!currentDocument.ready) {
        setLoadingMessage('Indexing document...');
        for (let attempt = 0; attempt < READINESS_ATTEMPTS; attempt++) {
          if (attempt > 0) await wait(READINESS_INTERVAL_MS, controller.signal);
          const statusResponse = await fetch('/api/documents/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              documentId: currentDocument.documentId,
              documentToken: currentDocument.documentToken,
              vectorIds: currentDocument.vectorIds
            }),
            signal: controller.signal
          });
          if (!statusResponse.ok) {
            if (statusResponse.status >= 500 && attempt < READINESS_ATTEMPTS - 1) continue;
            const statusError = await statusResponse.json();
            throw new Error(statusError.error?.message || 'Failed to check document indexing');
          }
          const statusResult = await statusResponse.json();
          if (statusResult.data.status === 'ready') {
            currentDocument = { ...currentDocument, ready: true };
            if (sessionId.current !== activeSession) return;
            setUploadedDocument(currentDocument);
            break;
          }
        }
        if (!currentDocument.ready) {
          throw new Error('Document indexing is taking longer than expected. Try again to continue checking without re-uploading.');
        }
      }

      setLoadingMessage('Answering from document...');
      const ragResponse = await fetch('/api/rag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          documentId: currentDocument.documentId,
          documentToken: currentDocument.documentToken,
          level,
          conversationHistory: history.slice(-8)
        }),
        signal: controller.signal
      });
      if (!ragResponse.ok) {
        const ragError = await ragResponse.json();
        throw new Error(ragError.error?.message || 'Failed to query document');
      }
      const result = await ragResponse.json();
      if (sessionId.current !== activeSession) return;
      setMessages((current) => [...current, {
        id: messageId(),
        role: 'assistant',
        content: result.data.answer,
        citations: result.data.citations,
        hasSufficientEvidence: result.data.hasSufficientEvidence
      }]);
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') return;
      if (sessionId.current !== activeSession) return;
      setRetryRequest({ question, history });
      setError(requestError instanceof Error ? requestError.message : 'Unexpected error');
    } finally {
      if (sessionId.current === activeSession) {
        setLoading(false);
        requestController.current = null;
      }
    }
  };

  const handleExplain = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const question = topic.trim();
    if (question.length < 3) return;

    if (file || uploadedDocument) {
      const history = messages.map(({ role, content }) => ({ role, content })).slice(-8);
      await submitDocumentQuestion(question, history, true);
      return;
    }

    const activeSession = sessionId.current;
    const controller = new AbortController();
    requestController.current?.abort();
    requestController.current = controller;
    setLoading(true);
    setLoadingMessage('Simplifying...');
    setError(null);
    setData(null);
    try {
      const response = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: question, level }),
        signal: controller.signal
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || 'Failed to fetch');
      if (sessionId.current !== activeSession) return;
      setData(result.data);
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') return;
      if (sessionId.current !== activeSession) return;
      setError(requestError instanceof Error ? requestError.message : 'Unexpected error');
    } finally {
      if (sessionId.current === activeSession) {
        setLoading(false);
        requestController.current = null;
      }
    }
  };

  const retryFailedRequest = async () => {
    if (!retryRequest) return;
    await submitDocumentQuestion(retryRequest.question, retryRequest.history, false);
  };

  const resetExplanation = () => {
    setTopic("");
    setData(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const inputForm = (
    <InputForm
      topic={topic}
      setTopic={setTopic}
      level={level}
      setLevel={setLevel}
      onSubmit={handleExplain}
      loading={loading}
      loadingMessage={loadingMessage}
      file={file}
      onFileChange={handleFileChange}
      showDocumentUpload={showDocumentUpload}
      setShowDocumentUpload={setShowDocumentUpload}
    />
  );

  return (
    <div className="min-h-screen flex flex-col">
      <nav className="relative z-50 px-6 md:px-8 py-5 flex items-center justify-between bg-bg-primary border-b border-border/50">
        <span onClick={clearChat} className="font-crimson text-[1.5rem] font-semibold text-text-primary tracking-tight transition-opacity hover:opacity-80 cursor-pointer">Simplly</span>
        <a
          href="https://buymeacoffee.com/deepikasr"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full border border-border bg-white px-3 py-2 text-xs font-medium text-text-secondary no-underline transition-colors hover:border-accent/30 hover:text-accent"
        >
          <Coffee size={14} />
          <span className="hidden sm:inline">Support Simplly</span>
          <span className="sm:hidden">Support</span>
        </a>
      </nav>

      <main className="w-full max-w-[720px] mx-auto px-6 pt-12 pb-12 flex-1 flex flex-col">
        {messages.length === 0 && !data && (
          <section className="flex flex-col items-center text-center py-8 sm:py-12 flex-1">
            <h1 className="font-crimson text-[clamp(2.25rem,5vw,3.25rem)] font-medium leading-[1.1] mb-4 text-text-primary tracking-[-0.02em]">Understand anything. <em className="italic text-accent not-italic font-normal">Clearly.</em></h1>
            <p className="text-base text-text-secondary max-w-[400px] mx-auto mb-10 font-light leading-[1.6]">Complex ideas, explained simply. Type any topic and choose how deep you want to go.</p>
            <div className="w-full">{inputForm}</div>
          </section>
        )}

        {messages.length > 0 && (
          <div id="chatSection" className="scroll-mt-24">
            <RAGOutput
              messages={messages}
              filename={uploadedDocument?.filename || file?.name || 'Uploaded document'}
              onClearChat={clearChat}
              onRemoveDocument={removeCurrentDocument}
            />
            <div className="sticky bottom-0 bg-gradient-to-t from-bg-primary via-bg-primary to-transparent pt-8 pb-3">{inputForm}</div>
          </div>
        )}

        {error && !loading && (
          <div className="w-full max-w-[600px] mx-auto p-5 mt-6 bg-red-500/5 border border-red-500/20 text-red-600 rounded-2xl flex flex-col items-center text-center gap-3">
            <AlertCircle size={28} />
            <p className="text-sm font-sans">{error}</p>
            {retryRequest && (
              <button onClick={retryFailedRequest} className="px-5 py-2.5 bg-red-500 font-medium text-white rounded-lg hover:bg-red-600 border-none">Try Again</button>
            )}
          </div>
        )}

        {data && !loading && (
          <div className="mt-4 pt-4 scroll-mt-24">
            <ExplainOutput topic={topic} explanation={data.explanation} example={data.example} analogy={data.analogy} onReset={resetExplanation} />
          </div>
        )}
      </main>

      <footer className="w-full py-10 px-6 text-center border-t border-border mt-auto">
        <p className="text-xs text-text-muted">© 2026 Simplly. Created with curiosity by Deepika</p>
      </footer>
    </div>
  );
}
