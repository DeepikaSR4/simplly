import React, { useState } from 'react';
import { Check, Copy, FileText, Paperclip, RefreshCw, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';

// RAGOutput defined first for proper TypeScript compilation
type RAGMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Array<{ id: string; filename: string; pageNumber: number; snippet: string }>;
  hasSufficientEvidence?: boolean;
};

function renderInlineFormatting(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>
      : part
  );
}

function FormattedAnswer({ content }: { content: string }) {
  const lines = content
    .replace(/\\\n/g, '\n')
    .replace(/\s+(?=\d+\.\s+)/g, '\n')
    .replace(/\s+(?=[-*]\s+)/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim().replace(/\\$/, ''))
    .filter(Boolean);
  const blocks: React.ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    if (/^\d+\.\s+/.test(lines[index])) {
      const items: string[] = [];
      while (index < lines.length && /^\d+\.\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\d+\.\s+/, ''));
        index += 1;
      }
      blocks.push(<ol key={`ol-${index}`} className="my-3 list-decimal space-y-2 pl-6">
        {items.map((item, itemIndex) => <li key={itemIndex}>{renderInlineFormatting(item)}</li>)}
      </ol>);
      continue;
    }

    if (/^[-*]\s+/.test(lines[index])) {
      const items: string[] = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^[-*]\s+/, ''));
        index += 1;
      }
      blocks.push(<ul key={`ul-${index}`} className="my-3 list-disc space-y-2 pl-6">
        {items.map((item, itemIndex) => <li key={itemIndex}>{renderInlineFormatting(item)}</li>)}
      </ul>);
      continue;
    }

    blocks.push(<p key={`p-${index}`} className="my-2 first:mt-0 last:mb-0">{renderInlineFormatting(lines[index])}</p>);
    index += 1;
  }

  return <>{blocks}</>;
}

export function RAGOutput({
  messages,
  filename,
  onClearChat,
  onRemoveDocument
}: {
  messages: RAGMessage[];
  filename: string;
  onClearChat: () => void;
  onRemoveDocument: () => void | Promise<void>;
}) {
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, 'like' | 'dislike'>>({});

  async function copyResponse(message: RAGMessage) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMessageId(message.id);
      window.setTimeout(() => setCopiedMessageId((current) => current === message.id ? null : current), 1800);
    } catch {
      setCopiedMessageId(null);
    }
  }

  function toggleFeedback(messageId: string, value: 'like' | 'dislike') {
    setFeedback((current) => {
      const next = { ...current };
      if (next[messageId] === value) delete next[messageId];
      else next[messageId] = value;
      return next;
    });
  }

  return (
    <section className="w-full max-w-[680px] mx-auto pb-6 animate-fadeIn">
      <header className="mb-8 flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-accent">Document conversation</div>
          <div className="mt-1 flex items-center gap-2 text-sm text-text-secondary">
            <FileText size={14} />
            <span className="truncate">{filename}</span>
          </div>
        </div>
        <div className="flex gap-4 text-xs">
          <button onClick={onClearChat} className="text-text-secondary hover:text-accent">Clear chat</button>
          <button onClick={() => void onRemoveDocument()} className="flex items-center gap-1 text-text-secondary hover:text-red-600">
            <Trash2 size={13} /> Remove document
          </button>
        </div>
      </header>

      <div className="space-y-6">
        {messages.map((message) => (
          <article key={message.id} className={message.role === 'user' ? 'ml-auto max-w-[85%]' : 'mr-auto max-w-[95%]'}>
            <div className={message.role === 'user'
              ? 'rounded-2xl rounded-br-md bg-text-primary px-4 py-3 text-sm text-white'
              : 'font-crimson text-lg leading-[1.8] text-text-primary'}>
              {message.role === 'assistant' ? <FormattedAnswer content={message.content} /> : message.content}
            </div>
            {message.role === 'assistant' && message.citations && message.citations.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {message.citations.map((citation) => (
                  <span key={citation.id} title={citation.snippet} className="rounded-full border border-border bg-bg-secondary px-3 py-1 text-xs text-accent">
                    {citation.filename} · Page {citation.pageNumber}
                  </span>
                ))}
              </div>
            )}
            {message.role === 'assistant' && (
              <div className="mt-3 flex items-center gap-1 text-text-muted">
                <button type="button" onClick={() => void copyResponse(message)} aria-label="Copy response" title="Copy response" className="rounded-md p-2 transition-colors hover:bg-bg-secondary hover:text-text-primary">
                  {copiedMessageId === message.id ? <Check size={15} /> : <Copy size={15} />}
                </button>
                <button type="button" onClick={() => toggleFeedback(message.id, 'like')} aria-label="Like response" title="Like response" className={`rounded-md p-2 transition-colors hover:bg-bg-secondary hover:text-text-primary ${feedback[message.id] === 'like' ? 'text-accent' : ''}`}>
                  <ThumbsUp size={15} fill={feedback[message.id] === 'like' ? 'currentColor' : 'none'} />
                </button>
                <button type="button" onClick={() => toggleFeedback(message.id, 'dislike')} aria-label="Dislike response" title="Dislike response" className={`rounded-md p-2 transition-colors hover:bg-bg-secondary hover:text-text-primary ${feedback[message.id] === 'dislike' ? 'text-red-500' : ''}`}>
                  <ThumbsDown size={15} fill={feedback[message.id] === 'dislike' ? 'currentColor' : 'none'} />
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
export function InputForm({
  topic,
  setTopic,
  level,
  setLevel,
  onSubmit,
  loading,
  loadingMessage,
  file,
  onFileChange,
  showDocumentUpload,
  setShowDocumentUpload
}: {
  topic: string;
  setTopic: (s: string) => void;
  level: "eli5" | "beginner" | "detailed";
  setLevel: (l: "eli5" | "beginner" | "detailed") => void;
  onSubmit: (e: React.FormEvent) => void;
  loading?: boolean;
  loadingMessage?: string;
  file?: File | null;
  onFileChange?: (f: File | null) => void;
  showDocumentUpload?: boolean;
  setShowDocumentUpload?: (show: boolean) => void;
}) {
  const [showHint, setShowHint] = useState(false);

  return (
    <div className="w-full max-w-[680px] mx-auto relative">
      <form onSubmit={onSubmit} className="w-full relative">
        <div className="relative bg-white rounded-xl border border-border pt-4 sm:pt-5 pb-[0.625rem] sm:pb-3 px-4 sm:px-5 transition-all duration-200 focus-within:border-accent focus-within:shadow-[0_0_0_3px_#e0f2fe,0_10px_15px_-3px_rgba(0,0,0,0.05)]">
          <div className="relative h-14 flex items-center mt-1 text-center justify-center">
            <input
              type="text"
              autoComplete="off"
              className="w-full h-full absolute inset-0 border-none outline-none font-sans text-[1.0625rem] text-text-primary bg-transparent leading-relaxed peer pt-4 text-center"
              placeholder=" "
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              onFocus={() => setShowHint(true)}
              onBlur={() => setShowHint(false)}
              disabled={loading}
              id="topicInput"
            />
            <label 
              htmlFor="topicInput" 
              className={`absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 whitespace-nowrap text-base pointer-events-none transition-all duration-300 origin-top ${loading ? 'text-accent' : 'text-text-muted peer-focus:top-0 peer-focus:-translate-y-1 peer-focus:scale-[0.85] peer-focus:text-accent peer-not-placeholder-shown:top-0 peer-not-placeholder-shown:-translate-y-1 peer-not-placeholder-shown:scale-[0.85] peer-not-placeholder-shown:text-accent'}`}
            >
              {loading && <span className="h-3.5 w-3.5 rounded-full border-2 border-accent/30 border-t-accent animate-spin" />}
              {loading ? loadingMessage || 'Simplifying...' : 'What do you want to understand?'}
            </label>
            {setShowDocumentUpload && (
              <button
                type="button"
                onClick={() => setShowDocumentUpload(!showDocumentUpload)}
                disabled={loading}
                aria-label={showDocumentUpload ? "Hide document upload" : "Upload a document"}
                title={showDocumentUpload ? "Hide document upload" : "Upload a document"}
                className={`absolute right-0 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  showDocumentUpload || file
                    ? 'bg-accent-soft text-accent'
                    : 'bg-transparent text-text-muted hover:bg-bg-secondary hover:text-text-primary'
                }`}
              >
                <Paperclip size={17} />
              </button>
            )}
          </div>

          <div className="flex flex-col mt-3 pt-3 border-t border-border gap-3">
            {/* File upload for RAG */}
            {showDocumentUpload && onFileChange && (
              <div className="flex min-w-0 items-center gap-3 rounded-lg bg-bg-secondary px-3 py-2">
                <label htmlFor="pdfUpload" className="shrink-0 cursor-pointer rounded-md bg-white px-3 py-2 text-xs font-medium text-text-primary shadow-sm hover:text-accent">
                  Choose PDF
                </label>
                <input
                  id="pdfUpload"
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => onFileChange(e.target.files?.[0] || null)}
                  className="sr-only"
                />
                {file && (
                  <span className="flex min-w-0 flex-1 items-center gap-2 text-xs text-accent">
                    <span className="truncate">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => onFileChange(null)}
                      aria-label="Remove PDF"
                      className="shrink-0 rounded-full p-1 text-text-muted hover:bg-white hover:text-text-primary"
                    >
                      �
                    </button>
                  </span>
                )}
                {!file && <span className="truncate text-xs text-text-muted">No PDF selected</span>}
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap justify-center gap-1 sm:justify-start sm:gap-2">
              {(["eli5", "beginner", "detailed"] as const).map((l) => {
                const active = level === l;
                return (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLevel(l)}
                    disabled={loading}
                    className={`px-2.5 sm:px-[0.875rem] py-1 sm:py-[0.375rem] rounded-full text-[11px] sm:text-xs font-medium border transition-all duration-200 font-sans cursor-pointer whitespace-nowrap ${
                      active 
                        ? 'text-accent bg-accent-soft border-accent/20' 
                        : 'bg-transparent border-transparent text-text-muted hover:bg-bg-secondary hover:text-text-secondary'
                    }`}
                  >
                    {l === 'eli5' ? 'ELI5' : l.charAt(0).toUpperCase() + l.slice(1)}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-center gap-3 sm:justify-end">
              <button
                type="button"
                onClick={() => { setTopic(''); document.getElementById('topicInput')?.focus(); }}
                className={`w-7 h-7 rounded-full border-none bg-transparent text-text-muted flex items-center justify-center transition-all duration-200 cursor-pointer hover:bg-bg-secondary hover:text-text-secondary ${topic.length > 0 ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.8] pointer-events-none'}`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-[14px] h-[14px]">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
              <button
                type="submit"
                disabled={loading || topic.trim().length < 3}
                className="px-4 sm:px-5 py-[0.4375rem] sm:py-2 rounded-lg border-none bg-text-primary text-white font-sans text-[13px] font-medium cursor-pointer flex items-center gap-1.5 sm:gap-2 transition-all duration-200 hover:bg-accent hover:-translate-y-[1px] disabled:opacity-50 disabled:hover:bg-text-primary disabled:hover:translate-y-0"
              >
                <span>Simplify</span>
                {loading ? (
                   <div className="w-[14px] h-[14px] border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                ) : (
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-[14px] h-[14px]">
                      <path d="M5 12h14M12 5l7 7-7 7" />
                   </svg>
                )}
              </button>
            </div>
            </div>
          </div>
        </div>
      </form>
      <p className={`mt-3 text-[0.75rem] text-text-muted transition-all duration-200 ${showHint || topic ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'}`}>
        Press <kbd className="bg-bg-secondary px-[0.375rem] py-[0.125rem] rounded border border-border font-sans text-[0.6875rem]">Enter</kbd> to simplify
      </p>
    </div>
  );
}

export function LoadingState({ message = "Simplifying..." }: { message?: string }) {
  return (
    <div className="text-center py-12 animate-fadeIn">
      <p className="font-crimson text-xl italic text-text-secondary mb-4">{message}</p>
      <div className="inline-flex gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-[bounce_1.4s_ease-in-out_infinite] [animation-delay:-0.32s]"></span>
        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-[bounce_1.4s_ease-in-out_infinite] [animation-delay:-0.16s]"></span>
        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-[bounce_1.4s_ease-in-out_infinite]"></span>
      </div>
    </div>
  );
}

export function ExplainOutput({
  topic,
  explanation,
  example,
  analogy,
  onReset
}: {
  topic: string;
  explanation: string;
  example: string;
  analogy: string;
  onReset: () => void;
}) {
  return (
    <section className="w-full max-w-[680px] mx-auto pb-12 animate-fadeIn">
      <header className="text-center mb-12 pb-6 border-b border-border animate-fadeInUp" style={{ animationDelay: '0.1s' }}>
        <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-accent mb-2">Understanding</div>
        <h2 className="font-crimson text-3xl md:text-4xl font-medium text-text-primary tracking-tight capitalize">{topic}</h2>
      </header>

      <div className="mb-10 opacity-0 translate-y-3 animate-fadeInUp" style={{ animationDelay: '0.15s', animationFillMode: 'forwards' }}>
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted mb-3.5">Explanation</div>
        <div className="font-crimson text-lg leading-[1.8] text-text-primary">
          <p>{explanation}</p>
        </div>
      </div>

      <div className="mb-10 opacity-0 translate-y-3 animate-fadeInUp" style={{ animationDelay: '0.3s', animationFillMode: 'forwards' }}>
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted mb-3.5">Example</div>
        <div className="font-crimson text-lg leading-[1.8] text-text-primary">
          <p>{example}</p>
        </div>
      </div>

      <div className="mb-10 opacity-0 translate-y-3 animate-fadeInUp" style={{ animationDelay: '0.45s', animationFillMode: 'forwards' }}>
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted mb-3.5">Analogy</div>
        <div className="font-crimson text-lg leading-[1.8] text-text-primary">
          <p>{analogy}</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row justify-center items-center gap-6 mt-12 pt-6 border-t border-border opacity-0 animate-fadeInUp" style={{ animationDelay: '0.6s', animationFillMode: 'forwards' }}>
        <button
          onClick={onReset}
          className="text-sm text-text-primary font-medium flex items-center gap-2 hover:text-accent transition-colors outline-none cursor-pointer bg-transparent border-none"
        >
          <RefreshCw size={14} className="hover:rotate-180 transition-transform duration-500" />
          Try another topic
        </button>
      </div>
    </section>
  );
}
