import { useCallback, useEffect, useState } from 'react';
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, Clock, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from '../shared/config/api';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const PAGE_SIZES = [10, 20, 50, 100, 'all'] as const;
type PageSize = (typeof PAGE_SIZES)[number];

interface ArchiveViewProps {
  token: string;
  boardId: string | null;
  onSelectTask: (task: any) => void;
}

export default function ArchiveView({ token, boardId, onSelectTask }: ArchiveViewProps) {
  const { t } = useTranslation();
  const [tasks, setTasks] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState<PageSize>(20);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const numericSize = pageSize === 'all' ? null : pageSize;
  const totalPages = numericSize ? Math.max(1, Math.ceil(total / numericSize)) : 1;

  const fetchArchive = useCallback(async () => {
    if (!boardId || !token) return;
    setLoading(true);
    try {
      const params = numericSize
        ? `?limit=${numericSize}&offset=${page * numericSize}`
        : '?limit=all';
      const resp = await fetch(`${API_BASE_URL}/boards/${boardId}/archive${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setTasks(data.tasks || []);
        setTotal(data.total ?? (data.tasks?.length || 0));
      }
    } catch (err) {
      console.error('Failed to fetch archive', err);
    } finally {
      setLoading(false);
    }
  }, [boardId, token, numericSize, page]);

  useEffect(() => { fetchArchive(); }, [fetchArchive]);

  const handleUnarchive = async (taskId: string) => {
    setBusyId(taskId);
    try {
      const resp = await fetch(`${API_BASE_URL}/tasks/${taskId}/unarchive`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        setTasks((prev) => prev.filter((task) => task.id !== taskId));
        setTotal((prev) => Math.max(0, prev - 1));
      }
    } catch (err) {
      console.error('Failed to unarchive', err);
    } finally {
      setBusyId(null);
    }
  };

  const changePageSize = (size: PageSize) => {
    setPageSize(size);
    setPage(0);
  };

  return (
    <div className="max-w-3xl mx-auto w-full pb-40 pt-2">
      {/* Header row: count + page size */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 px-1">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent">
            <Archive size={18} />
          </div>
          <div>
            <h2 className="text-sm font-medium uppercase tracking-tight text-brand-text leading-none mb-1">{t('archive')}</h2>
            <p className="text-[10px] font-medium uppercase tracking-widest text-brand-muted/60">{total} {t('items')}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 bg-surface border border-brand-border/60 rounded-2xl p-1 shadow-sm">
          {PAGE_SIZES.map((size) => (
            <button
              key={String(size)}
              onClick={() => changePageSize(size)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-[10px] font-medium uppercase tracking-wider transition-all",
                pageSize === size ? "bg-brand-accent text-white shadow-sm" : "text-brand-muted hover:text-brand-text"
              )}
            >
              {size === 'all' ? t('all') : size}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-24 text-brand-accent">
          <Loader2 size={32} className="animate-spin" />
        </div>
      ) : tasks.length === 0 ? (
        <div className="text-center py-24 px-8">
          <div className="w-16 h-16 rounded-[24px] bg-surface2 border border-brand-border/50 flex items-center justify-center text-brand-muted/40 mx-auto mb-6">
            <Archive size={28} />
          </div>
          <p className="text-sm font-medium text-brand-muted">{t('archive_empty')}</p>
          <p className="text-[11px] text-brand-muted/60 mt-2 leading-relaxed">{t('auto_archive_hint')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => (
            <div
              key={task.id}
              onClick={() => onSelectTask(task)}
              className="bg-surface border border-brand-border/60 rounded-[20px] p-4 flex items-center gap-4 hover:border-brand-accent/40 transition-all cursor-pointer group shadow-brand-sm"
            >
              <div className="flex-1 min-w-0">
                <h4 className="text-[13px] font-medium text-brand-text leading-snug truncate group-hover:text-brand-accent transition-colors">{task.title}</h4>
                <div className="flex items-center gap-3 mt-1.5">
                  {task.column?.name && (
                    <span className="text-[9px] font-medium uppercase tracking-widest text-brand-muted/60 bg-surface2 px-2 py-0.5 rounded-full">{task.column.name}</span>
                  )}
                  <span className="flex items-center gap-1 text-[9px] font-medium uppercase tracking-widest text-brand-muted/50">
                    <Clock size={10} />
                    {new Date(task.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}
                  </span>
                </div>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); handleUnarchive(task.id); }}
                disabled={busyId === task.id}
                title={t('unarchive')}
                className="w-10 h-10 rounded-xl bg-surface2 flex items-center justify-center text-brand-muted hover:text-brand-accent hover:bg-brand-accent/10 transition-all shrink-0 active:scale-90"
              >
                {busyId === task.id ? <Loader2 size={16} className="animate-spin" /> : <ArchiveRestore size={16} />}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {!loading && numericSize !== null && total > numericSize && (
        <div className="flex items-center justify-center gap-4 mt-8">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="w-11 h-11 rounded-2xl bg-surface border border-brand-border/60 flex items-center justify-center text-brand-text disabled:opacity-30 active:scale-90 transition-all shadow-sm"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="text-[11px] font-medium uppercase tracking-widest text-brand-muted">
            {page + 1} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
            className="w-11 h-11 rounded-2xl bg-surface border border-brand-border/60 flex items-center justify-center text-brand-text disabled:opacity-30 active:scale-90 transition-all shadow-sm"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
