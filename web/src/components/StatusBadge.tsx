import type { ReactNode } from 'react';
import type { HarnessStatus } from '../../../shared/contracts/index.js';
import { harnessStatusLabel } from '../utils/format.js';

export type BadgeTone = 'neutral' | 'ok' | 'accent' | 'info' | 'warn' | 'danger';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  title?: string;
}

export function Badge({ tone = 'neutral', children, title }: BadgeProps) {
  const className = tone === 'neutral' ? 'badge' : `badge badge-${tone}`;
  return (
    <span className={className} title={title}>
      {children}
    </span>
  );
}

export function HarnessStatusBadge({ status }: { status: HarnessStatus }) {
  const tone: BadgeTone = status === 'installed' ? 'ok' : status === 'partial' ? 'warn' : 'neutral';
  return <Badge tone={tone}>{harnessStatusLabel(status)}</Badge>;
}
