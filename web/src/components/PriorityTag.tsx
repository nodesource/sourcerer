import type { Priority } from '../types';

const LABEL: Record<Priority, string> = {
  critical: 'Critical',
  important: 'Important',
  hardening: 'Hardening',
};

const CLASS: Record<Priority, string> = {
  critical: 'tag tag-priority-critical',
  important: 'tag tag-priority-important',
  hardening: 'tag tag-priority-hardening',
};

export function PriorityTag({ priority }: { priority: Priority }) {
  return <span className={CLASS[priority]}>{LABEL[priority]}</span>;
}

export function PrioritySwatch({ priority }: { priority: Priority }) {
  return <span className={`priority-swatch priority-swatch-${priority}`} aria-hidden="true" />;
}
