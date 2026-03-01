import { useTranslation } from 'react-i18next';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Clock, CheckCircle2, Circle } from 'lucide-react';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Task {
  id: string;
  title: string;
  columnId: string;
  priority: number;
  dueAt?: string;
  assignee?: {
    firstName?: string;
    username?: string;
  };
}

const TaskListView = ({ tasks, onSelectTask }: { tasks: Task[], onSelectTask: (task: Task) => void }) => {
  const { t } = useTranslation();

  return (
    <div className="px-4 pt-6 space-y-3">
      <div className="flex items-center justify-between mb-6">
        <h3 className="font-normal text-sm uppercase tracking-widest text-brand-text">{t('all_tasks')}</h3>
        <span className="text-[10px] font-normal bg-surface2 px-2 py-1 rounded-md border border-brand-border text-brand-muted uppercase">
          {tasks.length} {t('items')}
        </span>
      </div>

      <div className="space-y-2">
        {tasks.map(task => (
          <div 
            key={task.id}
            onClick={() => onSelectTask(task)}
            className="bg-surface p-4 rounded-xl border border-brand-border flex items-center gap-4 hover:border-brand-accent/30 transition-all cursor-pointer group"
          >
            <div className={cn(
              "w-10 h-10 rounded-lg flex items-center justify-center shrink-0",
              task.columnId === '3' ? "bg-brand-success/10 text-brand-success" : "bg-brand-muted/10 text-brand-muted"
            )}>
              {task.columnId === '3' ? <CheckCircle2 size={20} /> : <Circle size={20} />}
            </div>
            
            <div className="flex-1 min-w-0">
              <h4 className="text-sm font-normal text-brand-text truncate">{task.title}</h4>
              <div className="flex items-center gap-3 mt-1">
                <span className="text-[9px] font-normal uppercase text-brand-muted tracking-tighter opacity-60">#{task.id.slice(0, 4)}</span>
                {task.dueAt && (
                  <div className="flex items-center gap-1 text-[9px] font-normal text-brand-muted uppercase">
                    <Clock size={10} />
                    <span>{new Date(task.dueAt).toLocaleDateString()}</span>
                  </div>
                )}
              </div>
            </div>

            <div className={cn(
              "px-2 py-1 rounded-md text-[8px] font-normal uppercase tracking-widest",
              task.priority === 1 ? "bg-brand-danger/10 text-brand-danger" : "bg-brand-muted/10 text-brand-muted"
            )}>
              P{task.priority}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default TaskListView;
