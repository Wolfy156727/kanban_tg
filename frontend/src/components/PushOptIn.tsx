import { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { pushSupported, isIOS, isStandalone, permissionState, isSubscribed, enablePush } from '../services/push';

/**
 * Self-contained opt-in banner for web push notifications.
 * - In an installed PWA (or supported browser): offers a button to enable push.
 * - On iOS Safari (not installed): hints to add the app to the home screen first.
 * Renders nothing once enabled, denied, or dismissed.
 */
export function PushOptIn({ token }: { token: string | null }) {
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<'enable' | 'install-hint'>('enable');
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('pushDismissed') === '1');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!token || dismissed) return;
      // iOS requires the PWA to be installed to the home screen for web push.
      if (isIOS() && !isStandalone()) {
        if (!cancelled) { setMode('install-hint'); setVisible(true); }
        return;
      }
      if (!pushSupported()) return;
      const state = permissionState();
      if (state === 'denied') return;
      const already = state === 'granted' && (await isSubscribed());
      if (!cancelled && !already) { setMode('enable'); setVisible(true); }
    })();
    return () => { cancelled = true; };
  }, [token, dismissed]);

  if (!visible || dismissed) return null;

  const close = () => { setDismissed(true); sessionStorage.setItem('pushDismissed', '1'); };

  const onEnable = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const res = await enablePush(token);
      if (res.ok) close();
      else if (res.reason === 'denied') {
        alert('Уведомления заблокированы. Включите их для приложения в настройках телефона.');
        close();
      }
    } catch (e) {
      console.error('enablePush failed', e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed bottom-40 md:bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md rounded-2xl border border-brand-border/60 bg-surface shadow-brand-xl"
    >
      <div className="flex items-start gap-3 p-4">
        <div className="mt-0.5 text-brand-accent"><Bell size={20} /></div>
        <div className="flex-1 text-sm">
          {mode === 'enable' ? (
            <>
              <div className="font-medium text-brand-text">Включить уведомления о задачах</div>
              <div className="mt-0.5 text-xs text-brand-muted">Напоминания будут приходить пушем, даже когда Telegram тормозит.</div>
              <button
                onClick={onEnable}
                disabled={busy}
                className="mt-3 w-full rounded-xl bg-brand-accent px-4 py-2.5 text-sm font-medium text-white active:scale-95 transition disabled:opacity-60"
              >
                {busy ? 'Включаю…' : '🔔 Включить'}
              </button>
            </>
          ) : (
            <>
              <div className="font-medium text-brand-text">Установите приложение для пуш-уведомлений</div>
              <div className="mt-0.5 text-xs text-brand-muted">
                Нажмите «Поделиться» → «На экран «Домой»», затем откройте приложение с домашнего экрана и включите уведомления.
              </div>
            </>
          )}
        </div>
        <button onClick={close} className="text-brand-muted/70 hover:text-brand-text"><X size={18} /></button>
      </div>
    </div>
  );
}
