import { LayoutDashboard, ListTodo, BarChart3, Settings, Hash, Archive } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavItem } from './NavItem';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  breakpoint: string;
  user: any;
}

export const Sidebar = ({ activeTab, setActiveTab, breakpoint, user }: SidebarProps) => {
  const { t } = useTranslation();

  return (
    <aside className="w-72 border-r border-brand-border/50 h-screen sticky top-0 flex flex-col bg-surface shadow-sm">
      <div className="p-6 pb-8">
        <h1 className="flex items-center gap-3">
          <div className="w-8 h-8 bg-brand-accent rounded-xl flex items-center justify-center text-white shadow-brand-sm shrink-0">
            <Hash size={18} strokeWidth={3} />
          </div>
          <div className="flex flex-col leading-none">
            <span className="text-2xl font-serif italic tracking-tight text-brand-text">{t('app_title')}</span>
            <span className="text-[10px] font-medium uppercase tracking-[0.35em] text-brand-accent mt-1">ИМПУЛЬС-К</span>
          </div>
        </h1>
      </div>
      <nav className="flex-1 px-4 space-y-1">
        <NavItem id="kanban" icon={LayoutDashboard} label={t('board')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
        <NavItem id="list" icon={ListTodo} label={t('tasks')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
        <NavItem id="analytics" icon={BarChart3} label={t('analytics')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
        <NavItem id="archive" icon={Archive} label={t('archive')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
        <NavItem id="settings" icon={Settings} label={t('settings')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
      </nav>
      {user && (
        <div className="p-6 border-t border-brand-border/50 flex items-center gap-4 bg-surface2/30">
          <div className="w-12 h-12 rounded-[18px] bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent font-medium shadow-sm">
            {(user.firstName || 'U').charAt(0)}
          </div>
          <div className="overflow-hidden">
            <p className="font-medium text-sm truncate text-brand-text">{user.firstName || user.username}</p>
            <p className="text-[10px] text-brand-muted uppercase tracking-widest font-medium opacity-60">{t('admin')}</p>
          </div>
        </div>
      )}
    </aside>
  );
};
