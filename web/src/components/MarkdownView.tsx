import { lazy, memo, Suspense } from 'react';

export type MarkdownProps = { content: string; onReference?: (href: string) => void };

// Keep the Markdown parser out of the initial library view.
const Renderer = lazy(() => import('./RenderedMarkdown.js').catch(() => ({
  default: ({ content }: MarkdownProps) => <pre className="code-block">{content}</pre>,
})));

export const MarkdownView = memo(function MarkdownView(props: MarkdownProps) {
  return (
    <Suspense fallback={<p role="status">Открываем документ…</p>}>
      <Renderer {...props} />
    </Suspense>
  );
});
