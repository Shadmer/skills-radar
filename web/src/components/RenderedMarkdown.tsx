import type { ComponentPropsWithoutRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { isChildMarkdown } from '../../../shared/markdown.js';
import type { MarkdownProps } from './MarkdownView.js';

function alignClass(style?: React.CSSProperties): string | undefined {
  const align = style?.textAlign;
  if (align === 'center') return 'md-align-center';
  if (align === 'right') return 'md-align-right';
  return undefined;
}

function TableHeaderCell({ node: _node, style, className, ...rest }: ComponentPropsWithoutRef<'th'> & { node?: unknown }) {
  const merged = [className, alignClass(style)].filter(Boolean).join(' ') || undefined;
  return <th className={merged} {...rest} />;
}

function TableDataCell({ node: _node, style, className, ...rest }: ComponentPropsWithoutRef<'td'> & { node?: unknown }) {
  const merged = [className, alignClass(style)].filter(Boolean).join(' ') || undefined;
  return <td className={merged} {...rest} />;
}

function ExternalLink({ href, children, ...rest }: ComponentPropsWithoutRef<'a'>) {
  return (
    <a {...rest} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export default function RenderedMarkdown({ content, onReference }: MarkdownProps) {
  return (
    <div className="md-view">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          th: TableHeaderCell,
          td: TableDataCell,
          a: ({ node: _node, href, children, ...rest }) => {
            if (!href || href.startsWith('#')) return <span>{children}</span>;
            if (onReference && !/^https?:\/\//i.test(href)) {
              if (!isChildMarkdown(href)) return <span>{children}</span>;
              return <button type="button" className="md-reference" onClick={() => onReference(href)}>{children}</button>;
            }
            if (/^https?:\/\//i.test(href)) {
              return <ExternalLink href={href} {...rest}>{children}</ExternalLink>;
            }
            return <span>{children}</span>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
