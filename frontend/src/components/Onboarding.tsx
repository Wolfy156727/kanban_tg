import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mic, MessageSquareReply, CalendarCheck2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const FLAG = 'onboarded_v1';

export function shouldShowOnboarding(): boolean {
  try { return !localStorage.getItem(FLAG); } catch { return false; }
}

/** First-launch walkthrough: three things that make the product make sense. */
export default function Onboarding({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);

  const steps = [
    {
      icon: Mic,
      title: t('ob1_title'),
      text: t('ob1_text'),
    },
    {
      icon: MessageSquareReply,
      title: t('ob2_title'),
      text: t('ob2_text'),
    },
    {
      icon: CalendarCheck2,
      title: t('ob3_title'),
      text: t('ob3_text'),
    },
  ];

  const finish = () => {
    try { localStorage.setItem(FLAG, '1'); } catch { /* private mode */ }
    onDone();
  };

  const isLast = step === steps.length - 1;
  const Icon = steps[step].icon;

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-brand-text/60 backdrop-blur-md p-4 pb-8"
    >
      <motion.div
        initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', damping: 28, stiffness: 300 }}
        className="w-full max-w-md bg-surface rounded-[32px] border border-brand-border/60 shadow-brand-2xl p-8 text-center"
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.18 }}
          >
            <div className="w-20 h-20 rounded-[26px] bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent mx-auto mb-6 shadow-brand-sm">
              <Icon size={36} />
            </div>
            <h2 className="text-xl font-medium tracking-tight text-brand-text mb-3">{steps[step].title}</h2>
            <p className="text-sm text-brand-muted leading-relaxed mb-8 px-2">{steps[step].text}</p>
          </motion.div>
        </AnimatePresence>

        <div className="flex items-center justify-center gap-2 mb-8">
          {steps.map((_, i) => (
            <div key={i} className={i === step ? "w-6 h-2 rounded-full bg-brand-accent transition-all" : "w-2 h-2 rounded-full bg-brand-muted/30 transition-all"} />
          ))}
        </div>

        <div className="flex gap-3">
          {!isLast && (
            <button onClick={finish} className="flex-1 py-4 rounded-[18px] text-[11px] font-medium uppercase tracking-widest text-brand-muted hover:text-brand-text transition-all">
              {t('ob_skip')}
            </button>
          )}
          <button
            onClick={() => (isLast ? finish() : setStep(step + 1))}
            className="flex-[2] py-4 bg-brand-accent text-white rounded-[18px] text-[11px] font-medium uppercase tracking-widest shadow-brand-xl active:scale-[0.98] transition-all"
          >
            {isLast ? t('ob_done') : t('ob_next')}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
