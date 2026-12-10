import { useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

interface MarkdownMessageProps {
  content: string;
}

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  const normalized = href.trim().toLowerCase();
  if (normalized.startsWith('javascript:') || normalized.startsWith('data:') || normalized.startsWith('vbscript:')) {
    return false;
  }
  return true;
}

function CodeBlock({ className, children }: { className?: string; children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const text = String(children).replace(/\n$/, '');
  const langMatch = /language-([\w-]+)/.exec(className || '');

  const handleCopy = () => {
    void navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-[#2C3340] bg-[#111318]">
      <div className="flex items-center justify-between border-b border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#8F9BAD]">
        <span className="font-mono">{langMatch ? langMatch[1] : 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[#42C98A]" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-xs leading-relaxed font-mono text-[#E8F0FF]">
        <code>{text}</code>
      </pre>
    </div>
  );
}

export function MarkdownMessage({ content }: MarkdownMessageProps) {
  return (
    <div className="prose prose-invert max-w-none text-[14.5px] leading-relaxed text-[#E8F0FF]">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="mb-2.5 list-disc pl-5 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="mb-2.5 list-decimal pl-5 space-y-1">{children}</ol>,
          li: ({ children }) => <li className="text-[#E8F0FF]">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold text-[#E8F0FF]">{children}</strong>,
          a: ({ href, children }) =>
            isSafeHref(href) ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#5BA2FF] underline underline-offset-2 hover:text-[#368BFF]"
              >
                {children}
              </a>
            ) : (
              <span className="text-[#8F9BAD]">{children}</span>
            ),
          code: ({ className, children }) => {
            const isBlock = Boolean(className?.includes('language-')) || String(children).includes('\n');
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            return (
              <code className="rounded bg-[#111318] px-1.5 py-0.5 font-mono text-[12.5px] text-[#5BA2FF] border border-[#2C3340]">
                {children}
              </code>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="my-2.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-[#8F9BAD]">
              {children}
            </blockquote>
          ),
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
