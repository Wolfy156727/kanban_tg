import { useState, useEffect } from 'react';

export const useBreakpoint = () => {
  const [breakpoint, setBreakpoint] = useState<'compact' | 'medium' | 'wide'>('compact');

  useEffect(() => {
    const handleResize = () => {
      const width = window.innerWidth;
      const isTelegramDesktop = (window as any).Telegram?.WebApp?.platform === 'desktop' || (window as any).Telegram?.WebApp?.platform === 'web';
      
      if (width <= 480) setBreakpoint('compact');
      else if (width <= (isTelegramDesktop ? 700 : 900)) setBreakpoint('medium');
      else setBreakpoint('wide');
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isDesktop = (window as any).Telegram?.WebApp?.platform === 'desktop' || (window as any).Telegram?.WebApp?.platform === 'web';
  return isDesktop ? 'wide' : breakpoint;
};
