import type { ReactNode } from 'react';

type Variant = 'accent' | 'neutral' | 'outline';

const CLASS: Record<Variant, string> = {
  accent: 'tag tag-accent',
  neutral: 'tag tag-neutral',
  outline: 'tag tag-outline',
};

export function Tag({
  variant,
  children,
  onClick,
  title,
  active,
}: {
  variant: Variant;
  children: ReactNode;
  onClick?: () => void;
  title?: string;
  active?: boolean;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        className={`${CLASS[variant]} tag-clickable${active ? ' tag-active' : ''}`}
        onClick={onClick}
        title={title}
      >
        {children}
      </button>
    );
  }
  return (
    <span className={CLASS[variant]} title={title}>
      {children}
    </span>
  );
}
