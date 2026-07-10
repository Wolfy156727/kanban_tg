import { Loader2, Hash } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export const LoadingScreen = () => {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-bg flex flex-col items-center justify-center p-8">
      <div className="relative w-20 h-20 mb-8">
        <Loader2 className="animate-spin text-brand-accent w-full h-full" strokeWidth={1.5} />
        <div className="absolute inset-0 flex items-center justify-center">
          <Hash size={24} className="text-brand-accent/40" />
        </div>
      </div>
      <p className="font-medium uppercase tracking-[0.3em] text-brand-muted/60 text-[10px] animate-pulse">
        {t('loading')} v1.0.3
      </p>
    </div>
  );
};
