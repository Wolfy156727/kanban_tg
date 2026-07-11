import { memo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface ToastProps {
  toast: { message: string, type: 'success' | 'error' | 'welcome' } | null;
  breakpoint: string;
}

export const Toast = memo(({ toast, breakpoint }: ToastProps) => {
  // Centering uses left/right + mx-auto (not translateX) so framer-motion's
  // transform animation can't shove the toast off screen.
  const isMobile = breakpoint !== 'wide';
  return (
    <AnimatePresence mode="wait">
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: -80 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -80 }}
          transition={{ type: 'spring', damping: 26, stiffness: 320 }}
          style={isMobile ? { top: 'calc(env(safe-area-inset-top, 12px) + 12px)' } : undefined}
          className={cn(
            "fixed z-[200] px-6 sm:px-8 py-4 rounded-[22px] shadow-brand-xl flex items-center gap-4 border backdrop-blur-xl justify-center w-fit max-w-[calc(100vw-2rem)]",
            isMobile ? "left-4 right-4 mx-auto" : "top-10 right-10",
            toast.type === 'welcome'
              ? "bg-brand-success/20 border-brand-success/30 text-brand-success font-medium"
              : toast.type === 'success'
                ? "bg-brand-success/90 border-brand-success/20 text-white font-medium"
                : "bg-brand-danger/90 border-brand-danger/20 text-white font-medium"
          )}
        >
          {toast.type === 'welcome' ? <CheckCircle2 size={20} /> : (toast.type === 'success' ? <CheckCircle2 size={22} /> : <ShieldAlert size={22} />)}
          <span className={cn("text-sm uppercase tracking-widest leading-none", toast.type === 'welcome' ? "font-medium normal-case tracking-tight" : "font-medium")}>
            {toast.message}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

Toast.displayName = 'Toast';
