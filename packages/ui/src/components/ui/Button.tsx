import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { forwardRef } from 'react';

import { cx } from './cx';

export type ButtonVariant = 'primary' | 'tonal' | 'secondary' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'xs' | 'sm' | 'md';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** An icon before the label (lucide, sized by the button). */
  icon?: ReactNode;
};

/*
 * Minimum heights, not fixed ones, and no `nowrap`: a label wider than the space it has (a
 * narrow sidebar, a large text size) wraps onto a second line instead of running out of the
 * button. In a row the button still keeps its width (`shrink-0`).
 */
const base =
  'inline-flex max-w-full shrink-0 cursor-default select-none items-center justify-center text-center rounded-full font-medium transition-[background-color,color,border-color,box-shadow] duration-150 disabled:pointer-events-none disabled:opacity-50';

const sizes: Record<ButtonSize, string> = {
  xs: 'min-h-6 gap-1 px-2.5 py-0.5 text-xs [&_svg]:size-3 [&_svg]:shrink-0',
  sm: 'min-h-7 gap-1.5 px-3 py-1 text-sm [&_svg]:size-3.5 [&_svg]:shrink-0',
  md: 'min-h-8 gap-2 px-4 py-1 text-base [&_svg]:size-4 [&_svg]:shrink-0',
};

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg shadow-sm hover:bg-accent-hover hover:shadow-md',
  /** A softer filled button in the selected colour (Material "filled tonal"). */
  tonal: 'bg-selected text-accent-text hover:bg-selected/70',
  secondary: 'border border-border-strong bg-surface-raised text-fg hover:bg-hover',
  ghost: 'text-fg-muted hover:bg-hover hover:text-fg',
  danger:
    'border border-border-strong bg-surface-raised text-fail hover:border-fail/40 hover:bg-fail/10',
  link: 'min-h-0 px-0 py-0 text-accent-text underline-offset-2 hover:underline',
};

/** Classes for something that looks like a button but isn't one (a label, an anchor). */
export function buttonClass({
  variant = 'secondary',
  size = 'md',
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string | undefined } = {}): string {
  return cx(base, sizes[size], variants[variant], variant === 'link' && 'px-0', className);
}

/** The app's button. `className` is for layout (margins, flex, width), not looks. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, className, children, type = 'button', ...props },
  ref,
) {
  return (
    <button ref={ref} type={type} className={buttonClass({ variant, size, className })} {...props}>
      {icon}
      {children}
    </button>
  );
});
