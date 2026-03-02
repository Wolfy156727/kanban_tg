import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useMemo } from 'react';
import { 
  BarChart, CheckCircle2, Clock, 
  Activity, Target, AlertTriangle, Users
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Task {
  id: string;
  columnId: string;
  priority: number;
  assigneeUserId?: string;
  assignee?: { firstName?: string; username?: string };
}

interface Column {
  id: string;
  name: string;
  isDone: boolean;
}

interface Props {
  tasks: Task[];
  columns: Column[];
  members: { id: string; firstName?: string; username?: string }[];
}

const AnalyticsView = ({ tasks, columns, members }: Props) => {
  const { t } = useTranslation();

  const translateColumnName = (name: string) => {
    const defaults: Record<string, string> = {
      'Запланировано': 'todo', 'ToDo': 'todo', 'Todo': 'todo',
      'В работе': 'in_progress', 'In Progress': 'in_progress',
      'Завершено': 'done', 'Done': 'done'
    };
    return defaults[name] ? t(defaults[name]) : name;
  };

  const stats = useMemo(() => {
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter(t => columns.find(c => c.id === t.columnId)?.isDone).length;
    const inProgressTasks = totalTasks - completedTasks;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      totalTasks,
      completedTasks,
      inProgressTasks,
      completionRate
    };
  }, [tasks, columns]);

  const priorityCounts = useMemo(() => [1, 2, 3, 4].map(p => ({
    priority: p,
    count: tasks.filter(t => t.priority === p).length
  })), [tasks]);

  const statusCounts = useMemo(() => columns.map(c => ({
    id: c.id,
    name: c.name,
    count: tasks.filter(t => t.columnId === c.id).length,
    color: c.isDone ? 'bg-brand-success' : 'bg-brand-accent'
  })), [tasks, columns]);

  const workload = useMemo(() => members.map(m => ({
    id: m.id,
    name: m.firstName || m.username || '?',
    count: tasks.filter(t => t.assigneeUserId === m.id).length
  })).sort((a, b) => b.count - a.count), [tasks, members]);

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.05
      }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: { opacity: 1, y: 0 }
  };

  return (
    <motion.div 
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-12 pb-32"
    >
      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
        {[
          { label: t('total_tasks'), value: stats.totalTasks, icon: Activity, color: 'text-brand-accent', bg: 'bg-brand-accent/5' },
          { label: t('completed'), value: stats.completedTasks, icon: CheckCircle2, color: 'text-brand-success', bg: 'bg-brand-success/5' },
          { label: t('in_progress'), value: stats.inProgressTasks, icon: Clock, color: 'text-brand-warning', bg: 'bg-brand-warning/5' },
          { label: t('completion_rate'), value: `${stats.completionRate}%`, icon: Target, color: 'text-brand-accent', bg: 'bg-brand-accent/5' }
        ].map((stat) => (
          <motion.div 
            key={stat.label}
            variants={itemVariants}
            className="bg-surface border border-brand-border/60 rounded-[28px] p-6 shadow-brand-md hover:shadow-brand-lg transition-all group"
          >
            <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center mb-5 shadow-sm border border-current/10 transition-transform group-hover:scale-110", stat.bg, stat.color)}>
              <stat.icon size={22} />
            </div>
            <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-brand-muted/60 mb-1.5">{stat.label}</p>
            <h3 className="text-3xl font-medium text-brand-text tracking-tight">{stat.value}</h3>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
        {/* Status Distribution */}
        <motion.section variants={itemVariants} className="bg-surface border border-brand-border/60 rounded-[32px] p-8 shadow-brand-md">
          <div className="flex items-center justify-between mb-10">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-brand-accent/5 rounded-xl text-brand-accent shadow-inner"><BarChart size={18} /></div>
              <h4 className="text-[11px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('status_distribution')}</h4>
            </div>
            <div className="px-3 py-1 bg-surface2/50 rounded-lg border border-brand-border/50"><span className="text-[10px] font-medium text-brand-muted uppercase tracking-widest">{columns.length} {t('columns')}</span></div>
          </div>
          <div className="space-y-8">
            {statusCounts.map((s) => (
              <div key={s.id} className="space-y-3">
                <div className="flex justify-between items-end px-1">
                  <span className="text-xs font-medium uppercase tracking-widest text-brand-text">{translateColumnName(s.name)}</span>
                  <span className="text-sm font-medium text-brand-muted/60">{s.count}</span>
                </div>
                <div className="w-full h-3 bg-surface2 rounded-full overflow-hidden shadow-inner border border-brand-border/30 p-0.5">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: stats.totalTasks > 0 ? `${(s.count / stats.totalTasks) * 100}%` : 0 }}
                    transition={{ duration: 1, ease: "easeOut" }}
                    className={cn("h-full rounded-full shadow-sm", s.color)}
                  />
                </div>
              </div>
            ))}
          </div>
        </motion.section>

        {/* Priority Distribution */}
        <motion.section variants={itemVariants} className="bg-surface border border-brand-border/60 rounded-[32px] p-8 shadow-brand-md">
          <div className="flex items-center justify-between mb-10">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-brand-accent/5 rounded-xl text-brand-accent shadow-inner"><AlertTriangle size={18} /></div>
              <h4 className="text-[11px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('priority_distribution')}</h4>
            </div>
            <div className="px-3 py-1 bg-surface2/50 rounded-lg border border-brand-border/50"><span className="text-[10px] font-medium text-brand-muted uppercase tracking-widest">4 {t('levels')}</span></div>
          </div>
          <div className="space-y-8">
            {priorityCounts.map((p) => (
              <div key={p.priority} className="space-y-3">
                <div className="flex justify-between items-end px-1">
                  <span className="text-xs font-medium uppercase tracking-widest text-brand-text">{p.priority === 1 ? t('critical') : p.priority === 2 ? t('high') : p.priority === 3 ? t('medium') : t('low')}</span>
                  <span className="text-sm font-medium text-brand-muted/60">{p.count}</span>
                </div>
                <div className="w-full h-3 bg-surface2 rounded-full overflow-hidden shadow-inner border border-brand-border/30 p-0.5">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: stats.totalTasks > 0 ? `${(p.count / stats.totalTasks) * 100}%` : 0 }}
                    transition={{ duration: 1, ease: "easeOut" }}
                    className={cn(
                      "h-full rounded-full shadow-sm",
                      p.priority === 1 ? 'bg-red-500' : 
                      p.priority === 2 ? 'bg-orange-500' : 
                      p.priority === 3 ? 'bg-amber-500' : 'bg-emerald-500'
                    )}
                  />
                </div>
              </div>
            ))}
          </div>
        </motion.section>

        {/* Member Workload */}
        <motion.section variants={itemVariants} className="bg-surface border border-brand-border/60 rounded-[32px] p-8 shadow-brand-md xl:col-span-2">
          <div className="flex items-center justify-between mb-10">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-brand-accent/5 rounded-xl text-brand-accent shadow-inner"><Users size={18} /></div>
              <h4 className="text-[11px] font-medium uppercase tracking-[0.2em] text-brand-muted/80">{t('member_workload')}</h4>
            </div>
            <div className="px-3 py-1 bg-surface2/50 rounded-lg border border-brand-border/50"><span className="text-[10px] font-medium text-brand-muted uppercase tracking-widest">{members.length} {t('members')}</span></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {workload.map((w) => (
              <motion.div 
                key={w.id}
                layout
                className="p-4 bg-surface2/30 border border-brand-border/50 rounded-[22px] flex items-center gap-4 hover:border-brand-accent/30 transition-all group shadow-sm"
              >
                <div className="w-11 h-11 rounded-[16px] bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent font-semibold text-xs shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                  {w.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-brand-text truncate leading-tight mb-1">{w.name}</p>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1.5 bg-surface rounded-full overflow-hidden border border-brand-border/30">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: stats.totalTasks > 0 ? `${(w.count / stats.totalTasks) * 100}%` : 0 }}
                        className="h-full bg-brand-accent rounded-full"
                      />
                    </div>
                    <span className="text-[10px] font-bold text-brand-accent whitespace-nowrap min-w-[20px] text-right">
                      {w.count}
                    </span>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.section>
      </div>
    </motion.div>
  );
};

export default AnalyticsView;
