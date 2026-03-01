import React from 'react';
import type { ActionId } from '../actions/types';
import { useAction } from '../actions/useAction';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Props {
  id: ActionId;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  showIcon?: boolean;
  showLabel?: boolean;
  className?: string;
  onSuccess?: () => void;
  onClick?: () => void;
}

export const ActionControl: React.FC<Props> = ({ 
  id, 
  variant: overrideVariant, 
  size = 'md', 
  showIcon = true, 
  showLabel = true, 
  className,
  onSuccess,
  onClick
}) => {
  const { t } = useTranslation();
  const { 
    label, 
    icon: Icon, 
    variant: configVariant, 
    enabled, 
    visible, 
    loading, 
    run 
  } = useAction(id);

  if (!visible) return null;

  const variant = overrideVariant || configVariant || 'secondary';

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onClick) {
      onClick();
    } else {
      await run();
      if (onSuccess) onSuccess();
    }
  };

  const variantStyles: Record<string, string> = {
    primary: 'bg-brand-accent text-white shadow-brand-md hover:bg-brand-accent/90 active:scale-95 ring-brand-accent/10',
    secondary: 'bg-surface2/50 text-brand-text border border-brand-border/60 hover:bg-surface2 hover:border-brand-accent/30',
    danger: 'bg-brand-danger/10 text-brand-danger border border-brand-danger/20 hover:bg-brand-danger/20',
    ghost: 'bg-transparent text-brand-muted hover:text-brand-accent hover:bg-brand-accent/5',
    outline: 'bg-transparent border-2 border-brand-border/60 text-brand-text hover:border-brand-accent/50 hover:text-brand-accent'
  };

  const styleForVariant = variantStyles[variant as keyof typeof variantStyles] || variantStyles.secondary;

  const sizeStyles: Record<string, string> = {
    sm: 'px-3 py-1.5 text-[10px] gap-2 rounded-xl',
    md: 'px-5 py-2.5 text-xs gap-3 rounded-2xl',
    lg: 'px-8 py-4 text-sm gap-4 rounded-3xl'
  };

  const styleForSize = sizeStyles[size] || sizeStyles.md;

  return (
    <button
      onClick={handleClick}
      disabled={!enabled || loading}
      title={t(label)}
      className={cn(
        'relative flex items-center justify-center font-medium uppercase tracking-widest transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed select-none touch-manipulation',
        styleForVariant,
        styleForSize,
        className
      )}
    >
      {loading ? (
        <Loader2 className="animate-spin" size={size === 'sm' ? 14 : 18} />
      ) : (
        <>
          {showIcon && Icon && <Icon size={size === 'sm' ? 14 : 18} strokeWidth={2.5} />}
          {showLabel && <span className="truncate">{t(label)}</span>}
        </>
      )}
    </button>
  );
};
