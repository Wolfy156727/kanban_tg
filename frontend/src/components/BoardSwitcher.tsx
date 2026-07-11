import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Layout } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface BoardSwitcherProps {
  workspaces: any[];
  currentBoardId: string | null;
  boardName: string;
  onSwitch: (boardId: string, workspaceId: string) => void;
}

const PANEL_WIDTH = 288; // w-72

/**
 * Always-visible board selector: shows which board you're looking at and
 * jumps between boards of every workspace you're a member of.
 * The dropdown renders through a portal with fixed positioning — the trigger
 * lives inside a horizontally scrollable filter bar whose overflow would
 * otherwise clip an absolutely-positioned panel.
 */
export default function BoardSwitcher({ workspaces, currentBoardId, boardName, onSwitch }: BoardSwitcherProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);

  const withBoards = workspaces.filter((ws) => (ws.boards?.length ?? 0) > 0);
  if (withBoards.length === 0) return null;

  const toggle = () => {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - PANEL_WIDTH - 8);
      setPos({ top: rect.bottom + 10, left });
    }
    setOpen(!open);
  };

  const pick = (boardId: string, workspaceId: string) => {
    setOpen(false);
    if (boardId !== currentBoardId) onSwitch(boardId, workspaceId);
  };

  return (
    <>
      <button
        ref={triggerRef}
        onClick={toggle}
        className={cn(
          "flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-medium uppercase tracking-widest transition-all whitespace-nowrap border shadow-sm max-w-[45vw] shrink-0",
          open
            ? "bg-brand-accent text-white border-transparent ring-4 ring-brand-accent/10"
            : "bg-brand-accent/10 text-brand-accent border-brand-accent/30"
        )}
      >
        <Layout size={14} className="shrink-0" />
        <span className="truncate">{boardName || t('board')}</span>
        <ChevronDown size={13} className={cn("shrink-0 transition-transform", open && "rotate-180")} />
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="fixed inset-0 z-[90] bg-brand-text/5 backdrop-blur-[2px]"
                onClick={() => setOpen(false)}
              />
              <motion.div
                initial={{ opacity: 0, y: 5, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 5, scale: 0.98 }}
                transition={{ duration: 0.12 }}
                style={{ top: pos.top, left: pos.left, width: PANEL_WIDTH }}
                className="fixed max-h-[60vh] overflow-y-auto bg-surface border border-brand-border/60 rounded-[24px] shadow-brand-2xl z-[95] p-2 scrollbar-hide"
              >
                <p className="px-4 pt-3 pb-2 text-[9px] font-medium uppercase tracking-[0.2em] text-brand-muted/60">{t('boards')}</p>
                {withBoards.map((ws) => (
                  <div key={ws.id} className="mb-1">
                    {withBoards.length > 1 && (
                      <p className="px-4 py-1.5 text-[10px] font-medium text-brand-muted/80 truncate">{ws.name}</p>
                    )}
                    {ws.boards.map((board: any) => {
                      const active = board.id === currentBoardId;
                      return (
                        <button
                          key={board.id}
                          onClick={() => pick(board.id, ws.id)}
                          className={cn(
                            "w-full px-4 py-3 flex items-center gap-3 rounded-2xl text-left transition-all",
                            active ? "bg-brand-accent text-white shadow-brand-md" : "text-brand-text hover:bg-brand-accent/5"
                          )}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/20"
                            style={{ backgroundColor: board.color || '#2563EB' }}
                          />
                          <span className="text-[12px] font-medium truncate flex-1">{board.name}</span>
                          {active && <Check size={15} className="shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
