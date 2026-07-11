import { motion, AnimatePresence } from 'framer-motion';
import { useState, useEffect } from 'react';
import { AlertCircle, HelpCircle, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type DialogType = 'alert' | 'confirm' | 'prompt';

interface DialogConfig {
  type: DialogType;
  title?: string;
  message: string;
  defaultValue?: string;
  onConfirm: (value?: string) => void;
  onCancel: () => void;
}

let dialogTrigger: (config: DialogConfig) => void = () => {};

export const showCustomAlert = (message: string, title?: string) => {
  return new Promise<void>((resolve) => {
    dialogTrigger({
      type: 'alert',
      title,
      message,
      onConfirm: () => resolve(),
      onCancel: () => resolve(),
    });
  });
};

export const showCustomConfirm = (message: string, title?: string) => {
  return new Promise<boolean>((resolve) => {
    dialogTrigger({
      type: 'confirm',
      title,
      message,
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
};

export const showCustomPrompt = (message: string, defaultValue = '', title?: string) => {
  return new Promise<string | null>((resolve) => {
    dialogTrigger({
      type: 'prompt',
      title,
      message,
      defaultValue,
      onConfirm: (value) => resolve(value || ''),
      onCancel: () => resolve(null),
    });
  });
};

export const DialogContainer = () => {
  const { t } = useTranslation();
  const [config, setConfig] = useState<DialogConfig | null>(null);
  const [inputValue, setInputValue] = useState('');

  useEffect(() => {
    dialogTrigger = (newConfig) => {
      setConfig(newConfig);
      setInputValue(newConfig.defaultValue || '');
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCancel();
    };

    if (config) {
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [config]);

  const handleConfirm = () => {
    if (config) {
      config.onConfirm(inputValue);
      setConfig(null);
    }
  };

  const handleCancel = () => {
    if (config) {
      config.onCancel();
      setConfig(null);
    }
  };

  if (!config) return null;

  const Icon = config.type === 'alert' ? AlertCircle : (config.type === 'confirm' ? HelpCircle : Info);
  const colorClass = config.type === 'alert' ? 'text-brand-danger bg-brand-danger/10' : 'text-brand-accent bg-brand-accent/10';

  return (
    <AnimatePresence>
      <div className={cn(
        "fixed inset-0 z-[1000] flex justify-center p-6 overflow-hidden",
        // Prompts sit near the top so the mobile keyboard never covers the input.
        config.type === 'prompt' ? "items-start pt-[8vh]" : "items-center"
      )}>
        <motion.div 
          initial={{ opacity: 0 }} 
          animate={{ opacity: 1 }} 
          exit={{ opacity: 0 }} 
          className="absolute inset-0 bg-brand-text/60 backdrop-blur-md" 
          onClick={config.type !== 'prompt' ? handleCancel : undefined} 
        />
        <motion.div 
          initial={{ opacity: 0, scale: 0.9, y: 20 }} 
          animate={{ opacity: 1, scale: 1, y: 0 }} 
          exit={{ opacity: 0, scale: 0.9, y: 20 }} 
          className="relative w-full max-w-sm bg-surface rounded-[32px] shadow-brand-2xl flex flex-col overflow-hidden border border-brand-border/30"
        >
          <div className="p-8 text-center space-y-6">
            <div className={cn("w-16 h-16 rounded-3xl flex items-center justify-center mx-auto shadow-sm", colorClass)}>
              <Icon size={32} />
            </div>
            
            <div className="space-y-2">
              {config.title && (
                <h3 className="text-sm font-medium uppercase tracking-[0.2em] text-brand-muted/60">
                  {config.title}
                </h3>
              )}
              <p className="text-lg font-medium text-brand-text leading-tight">
                {config.message}
              </p>
            </div>

            {config.type === 'prompt' && (
              <textarea
                autoFocus
                rows={3}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.shiftKey || e.ctrlKey) {
                      // Allow newline
                    } else {
                      e.preventDefault();
                      handleConfirm();
                    }
                  }
                }}
                className="w-full bg-surface2 border-2 border-brand-border/50 rounded-2xl px-6 py-4 text-brand-text font-normal outline-none focus:border-brand-accent/40 shadow-inner transition-all resize-none"
              />
            )}

            <div className="flex gap-3 pt-2">
              {config.type !== 'alert' && (
                <button 
                  onClick={handleCancel}
                  className="flex-1 py-4 border-2 border-brand-border/50 rounded-2xl font-medium uppercase text-[10px] tracking-[0.2em] text-brand-muted hover:bg-surface2 transition-all active:scale-95"
                >
                  {t('cancel')}
                </button>
              )}
              <button 
                onClick={handleConfirm}
                className={cn(
                  "flex-1 py-4 text-white rounded-2xl font-medium uppercase text-[10px] tracking-[0.2em] shadow-brand active:scale-95 transition-all ring-4 ring-offset-0",
                  config.type === 'alert' || config.message.toLowerCase().includes('delete') || config.message.toLowerCase().includes('удалить')
                    ? "bg-brand-danger ring-brand-danger/10" 
                    : "bg-brand-accent ring-brand-accent/10"
                )}
              >
                {config.type === 'alert' ? t('close') : t('confirm')}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
