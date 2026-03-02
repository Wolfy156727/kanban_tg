import { useState, useEffect } from 'react';
import { 
  LayoutDashboard, ListTodo, Inbox, Settings, Plus, Search, 
  ChevronDown, ShieldAlert, LogIn, Loader2, RefreshCcw, 
  UserPlus, CheckCircle2, BarChart3, Hash, AlertCircle, Clock, User as UserIcon
} from 'lucide-react';
import KanbanBoard from './components/KanbanBoard';
import TaskListView from './components/TaskListView';
import TaskDetails from './components/TaskDetails';
import TeamManagement from './components/TeamManagement';
import InboxView from './components/InboxView';
import AnalyticsView from './components/AnalyticsView';
import { useBreakpoint } from './hooks/useBreakpoint';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import LanguageSwitcher from './components/LanguageSwitcher';
import { DialogContainer, showCustomPrompt } from './components/Dialogs';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

declare global {
  interface Window {
    Telegram: any;
  }
}

import { API_BASE_URL } from './shared/config/api';

function App() {
  const { t } = useTranslation();
  const [user, setUser] = useState<any>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(localStorage.getItem('workspaceId'));
  const [boardId, setBoardId] = useState<string | null>(localStorage.getItem('boardId'));
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('kanban');
  const [isHeaderDropdownOpen, setIsHeaderDropdownOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [columns, setColumns] = useState<any[]>([]);
  const [boardColor, setBoardColor] = useState('#2563EB');
  const [tasks, setTasks] = useState<any[]>([]);
  const [activeFilter, setActiveFilter] = useState<'all' | 'me' | 'urgent' | 'soon'>('all');
  const [members, setMembers] = useState<any[]>([]);
  const [labels, setLabels] = useState<any[]>([]);
  const [toast, setToast] = useState<{message: string, type: 'success' | 'error' | 'welcome'} | null>(null);
  const [inviteToProcess, setInviteCode] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const breakpoint = useBreakpoint();

  const showToast = (message: string, type: 'success' | 'error' | 'welcome' = 'success') => {
    setToast({ message, type });
    if (window.Telegram?.WebApp?.HapticFeedback && type !== 'welcome') {
      window.Telegram.WebApp.HapticFeedback.notificationOccurred(type === 'error' ? 'error' : 'success');
    }
    setTimeout(() => setToast(null), type === 'welcome' ? 3000 : 3000);
  };

  useEffect(() => {
    (window as any)._showToast = showToast;
    return () => { (window as any)._showToast = undefined; };
  }, []);

  const handleJoinByInvite = async (inviteCode: string, currentToken: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces/join`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${currentToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteCode })
      });
      if (response.ok) {
        const data = await response.json();
        showToast(t(data.message === 'Already a member' ? 'already_in_team' : 'joined_team', { name: data.workspaceName }));
        if (data.workspaceId) {
          setWorkspaceId(data.workspaceId);
          localStorage.setItem('workspaceId', data.workspaceId);
          window.location.hash = '';
        }
      }
    } catch (err) { console.error(err); }
  };

  const initApp = async () => {
    const webApp = window.Telegram?.WebApp;
    const urlParams = new URLSearchParams(window.location.search);
    const inviteCode = urlParams.get('invite') || window.location.hash.replace('#invite=', '');

    if (webApp?.initData) {
      webApp.ready();
      webApp.expand();
      
      if (webApp.requestFullscreen) {
        webApp.requestFullscreen();
      }

      if (webApp.colorScheme === 'dark') document.body.classList.add('dark');
      try {
        const response = await fetch(`${API_BASE_URL}/auth/login`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData: webApp.initData })
        });
        if (response.ok) {
          const data = await response.json();
          setToken(data.token); setUser(data.user); setWorkspaceId(data.workspaceId); setBoardId(data.boardId);
          localStorage.setItem('token', data.token); localStorage.setItem('userId', data.user.id);
          if (data.workspaceId) localStorage.setItem('workspaceId', data.workspaceId);
          if (data.boardId) { localStorage.setItem('boardId', data.boardId); fetchBoardData(data.boardId, data.token, data.workspaceId); }
          showToast(t('auth_success_msg', { id: data.user.id }), 'welcome');
          if (inviteCode) await handleJoinByInvite(inviteCode, data.token);
        } else setError(t('auth_failed'));
      } catch (err) { setError(t('network_error')); }
    } else if (inviteCode) setInviteCode(inviteCode);
    setLoading(false);
  };

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (!boardId || !token) return;
    try {
      const response = await fetch(`${API_BASE_URL}/tasks?boardId=${boardId}&q=${encodeURIComponent(query)}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setTasks(await response.json());
    } catch (err) { console.error(err); }
  };

  const fetchBoardData = async (bId: string, tok: string, wsId?: string) => {
    // Load from cache first for instant feel
    const cachedData = localStorage.getItem(`board_cache_${bId}`);
    if (cachedData) {
      try {
        const parsed = JSON.parse(cachedData);
        let cachedCols = parsed.columns || [];
        
        // Restore column order from localStorage for cached data too
        const savedOrder = localStorage.getItem(`column_order_${bId}`);
        if (savedOrder && cachedCols.length > 0) {
          const orderIds = JSON.parse(savedOrder);
          const ordered = orderIds
            .map((id: string) => cachedCols.find((c: any) => c.id === id))
            .filter(Boolean);
          const missing = cachedCols.filter((c: any) => !orderIds.includes(c.id));
          cachedCols = [...ordered, ...missing];
        }
        
        setColumns(cachedCols);
        setTasks(parsed.tasks || []);
        setBoardColor(parsed.color || '#2563EB');
      } catch (e) { console.error('Cache parse error', e); }
    }

    try {
      const [boardResp, tasksResp, wsResp] = await Promise.all([
        fetch(`${API_BASE_URL}/boards/${bId}`, { headers: { 'Authorization': `Bearer ${tok}` } }),
        fetch(`${API_BASE_URL}/tasks?boardId=${bId}`, { headers: { 'Authorization': `Bearer ${tok}` } }),
        fetch(`${API_BASE_URL}/workspaces`, { headers: { 'Authorization': `Bearer ${tok}` } })
      ]);
      
      let newColumns = columns;
      let newTasks = tasks;
      let newColor = boardColor;

      if (boardResp.ok) { 
        const d = await boardResp.json(); 
        let newCols = d.columns;
        
        // Restore column order from localStorage
        const savedOrder = localStorage.getItem(`column_order_${bId}`);
        if (savedOrder) {
          try {
            const orderIds = JSON.parse(savedOrder);
            newCols = orderIds
              .map((id: string) => newCols.find((c: any) => c.id === id))
              .filter(Boolean);
            
            // Add any new columns that weren't in the saved order
            const missingCols = d.columns.filter((c: any) => !orderIds.includes(c.id));
            newCols = [...newCols, ...missingCols];
          } catch (e) { console.error('Failed to restore column order', e); }
        }
        
        newColumns = newCols;
        newColor = d.color || '#2563EB';
        setColumns(newColumns); 
        setBoardColor(newColor); 
      }
      if (tasksResp.ok) {
        newTasks = await tasksResp.json();
        setTasks(newTasks);
      }

      // Update cache
      localStorage.setItem(`board_cache_${bId}`, JSON.stringify({
        columns: newColumns,
        tasks: newTasks,
        color: newColor
      }));

      if (wsResp.ok) {
        const wsData = await wsResp.json();
        const targetWsId = wsId || workspaceId || localStorage.getItem('workspaceId');
        const currentWs = wsData.find((w: any) => w.id === targetWsId) || wsData[0];
        
        if (currentWs) {
          setMembers(currentWs.members.map((m: any) => ({ id: m.userId, firstName: m.user.firstName, username: m.user.username })));
          const lResp = await fetch(`${API_BASE_URL}/workspaces/${currentWs.id}/labels`, { headers: { 'Authorization': `Bearer ${tok}` } });
          if (lResp.ok) setLabels(await lResp.json());
        }
      }
    } catch (err) { console.error(err); }
  };

  useEffect(() => { initApp(); }, []);

  const [contextLoading, setContextLoading] = useState(false);

  const [originalContext, setOriginalContext] = useState<any>(null);

  const fetchTaskContext = async (task: any) => {
    if (!token) return;
    // If task belongs to current board, we already have context
    if (task.boardId === boardId) {
      setSelectedTask(task);
      return;
    }

    try {
      setContextLoading(true);
      // Save current context to restore later
      setOriginalContext({ columns, members, labels, boardId, workspaceId });

      // Fetch board details (including columns)
      const boardResp = await fetch(`${API_BASE_URL}/boards/${task.boardId}`, { 
        headers: { 'Authorization': `Bearer ${token}` } 
      });
      
      if (boardResp.ok) {
        const bData = await boardResp.json();
        setColumns(bData.columns);
        
        const lResp = await fetch(`${API_BASE_URL}/workspaces/${task.workspaceId}/labels`, { 
          headers: { 'Authorization': `Bearer ${token}` } 
        });
        if (lResp.ok) setLabels(await lResp.json());
        
        const wsResp = await fetch(`${API_BASE_URL}/workspaces`, { 
          headers: { 'Authorization': `Bearer ${token}` } 
        });
        if (wsResp.ok) {
          const wsData = await wsResp.json();
          const targetWs = wsData.find((w: any) => w.id === task.workspaceId);
          if (targetWs) {
            setMembers(targetWs.members.map((m: any) => ({ 
              id: m.userId, 
              firstName: m.user.firstName, 
              username: m.user.username 
            })));
          }
        }
        
        setSelectedTask(task);
      }
    } catch (err) {
      console.error('Failed to fetch task context', err);
      showToast(t('error'), 'error');
    } finally {
      setContextLoading(false);
    }
  };

  const handleCloseTaskDetails = () => {
    setSelectedTask(null);
    if (originalContext) {
      setColumns(originalContext.columns);
      setMembers(originalContext.members);
      setLabels(originalContext.labels);
      setOriginalContext(null);
    }
  };

  const handleUpdateTask = async (updates: any) => {
    if (!selectedTask || !token) return;
    const oldTasks = [...tasks];
    const optimisticTask = { ...selectedTask, ...updates };
    setTasks(prev => prev.map(t => t.id === selectedTask.id ? optimisticTask : t));
    setSelectedTask(optimisticTask);
    try {
      const response = await fetch(`${API_BASE_URL}/tasks/${selectedTask.id}`, {
        method: 'PATCH', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      if (response.ok) { const updated = await response.json(); setTasks(p => p.map(t => t.id === updated.id ? updated : t)); setSelectedTask(updated); }
      else { setTasks(oldTasks); setSelectedTask(selectedTask); showToast(t('error'), 'error'); }
    } catch (err) { setTasks(oldTasks); setSelectedTask(selectedTask); }
  };

  const handleDeleteTask = async (id: string) => {
    if (!token) return;
    try {
      const response = await fetch(`${API_BASE_URL}/tasks/${id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) { setSelectedTask(null); setTasks(prev => prev.filter(t => t.id !== id)); }
    } catch (err) { console.error(err); }
  };

  const handleCreateTaskLocally = async (columnId: string) => {
    const title = await showCustomPrompt(t('enter_task_title'));
    if (!title) return;
    if (!workspaceId || !boardId || !token) {
      showToast(t('init_error'), 'error');
      return;
    }
    try {
      const response = await fetch(`${API_BASE_URL}/tasks`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, columnId, workspaceId, boardId, priority: 4 })
      });
      if (response.ok) { const newTask = await response.json(); setTasks(prev => [...prev, newTask]); }
      else { showToast(t('error'), 'error'); }
    } catch (err) { console.error(err); showToast(t('error'), 'error'); }
  };

  useEffect(() => {
    if (activeTab !== 'kanban') {
      (window as any)._triggerCreateTask = () => { if (columns.length > 0) handleCreateTaskLocally(columns[0].id); };
      (window as any)._triggerCreateColumn = undefined;
    }
    return () => {
      if (activeTab !== 'kanban') {
        (window as any)._triggerCreateTask = undefined;
        (window as any)._triggerCreateColumn = undefined;
      }
    };
  }, [columns, boardId, tasks, token, activeTab]);

  const NavItem = ({ id, icon: Icon, label, hasBadge }: any) => {
    const isActive = activeTab === id;
    const isWide = breakpoint === 'wide';
    return (
      <button onClick={() => setActiveTab(id)} className={cn("flex flex-col items-center justify-center transition-all gap-1.5", isWide ? "flex-row w-full justify-start px-5 py-3.5 gap-4 rounded-2xl" : "flex-1", isActive ? "text-brand-accent bg-brand-accent/[0.03]" : "text-brand-muted hover:text-brand-text")}>
        <div className={cn("relative p-2.5 rounded-2xl transition-all", isActive && !isWide ? "bg-brand-accent/10 shadow-sm" : "")}>
          <Icon size={isWide ? 20 : 24} strokeWidth={isActive ? 2.5 : 2} />
          {hasBadge && <div className="absolute top-2 right-2 w-2.5 h-2.5 bg-brand-accent rounded-full border-2 border-surface shadow-sm" />}
        </div>
        <span className={cn("text-[10px] font-medium uppercase tracking-wider", isWide ? "text-sm normal-case tracking-tight font-medium" : "")}>{label}</span>
      </button>
    );
  };

  if (inviteToProcess && !token) {
    return (
      <div className="min-h-screen bg-bg flex flex-col items-center justify-center p-10 text-center">
        <div className="w-28 h-28 bg-brand-accent/10 rounded-[32px] flex items-center justify-center text-brand-accent mb-10 shadow-brand-lg border border-brand-accent/20"><UserPlus size={56} /></div>
        <h2 className="text-3xl font-medium uppercase tracking-tight mb-4 leading-tight">{t('invite_welcome')}</h2>
        <p className="text-brand-muted mb-12 max-w-sm leading-relaxed font-medium">{t('invite_instruction')}</p>
        <button onClick={() => window.location.href = `https://t.me/share/url?url=${encodeURIComponent(window.location.href)}`} className="w-full max-w-xs py-5 bg-brand-accent text-white rounded-[20px] font-medium uppercase tracking-widest shadow-brand-xl active:scale-95 transition-all flex items-center justify-center gap-4"><Plus size={24} />{t('open_in_telegram')}</button>
      </div>
    );
  }

  if (loading) {
  return (
      <div className="min-h-screen bg-bg flex flex-col items-center justify-center p-8">
        <div className="relative w-20 h-20 mb-8">
          <Loader2 className="animate-spin text-brand-accent w-full h-full" strokeWidth={1.5} />
          <div className="absolute inset-0 flex items-center justify-center"><Hash size={24} className="text-brand-accent/40" /></div>
        </div>
        <p className="font-medium uppercase tracking-[0.3em] text-brand-muted/60 text-[10px] animate-pulse">{t('loading')}</p>
      </div>
    );
  }

  const Sidebar = () => (
    <aside className="w-72 border-r border-brand-border/50 h-screen sticky top-0 flex flex-col bg-surface shadow-sm">
      <div className="p-6 pb-8"><h1 className="text-2xl font-medium tracking-tighter uppercase flex items-center gap-3"><div className="w-8 h-8 bg-brand-accent rounded-xl flex items-center justify-center text-white shadow-brand-sm"><Hash size={18} strokeWidth={3} /></div>{t('app_title')}</h1></div>
      <nav className="flex-1 px-4 space-y-1">
        <NavItem id="kanban" icon={LayoutDashboard} label={t('board')} />
        <NavItem id="list" icon={ListTodo} label={t('tasks')} />
        <NavItem id="analytics" icon={BarChart3} label={t('analytics')} />
        <NavItem id="inbox" icon={Inbox} label={t('inbox')} hasBadge />
        <NavItem id="settings" icon={Settings} label={t('settings')} />
      </nav>
      {user && (
        <div className="p-6 border-t border-brand-border/50 flex items-center gap-4 bg-surface2/30">
          <div className="w-12 h-12 rounded-[18px] bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center text-brand-accent font-medium shadow-sm">{(user.firstName || 'U').charAt(0)}</div>
          <div className="overflow-hidden">
            <p className="font-medium text-sm truncate text-brand-text">{user.firstName || user.username}</p>
            <p className="text-[10px] text-brand-muted uppercase tracking-widest font-medium opacity-60">{t('admin')}</p>
          </div>
        </div>
      )}
    </aside>
  );

  const Toast = () => (
    <AnimatePresence>
      {toast && (
        <motion.div 
          initial={toast.type === 'welcome' ? { opacity: 0, y: -100, x: (toast.type === 'welcome' && breakpoint === 'wide') ? '-50%' : '-50%' } : { opacity: 0, y: 50, x: '-50%', scale: 0.9 }} 
          animate={{ opacity: 1, y: 0, x: (toast.type === 'welcome' && breakpoint === 'wide') ? '-50%' : '-50%', scale: 1 }} 
          exit={toast.type === 'welcome' ? { opacity: 0, y: -100, x: (toast.type === 'welcome' && breakpoint === 'wide') ? '-50%' : '-50%' } : { opacity: 0, y: 20, x: '-50%', scale: 0.9 }}
          transition={{ type: 'spring', damping: 25, stiffness: 80, mass: 1.2 }}
          className={cn(
            "fixed z-[200] px-8 py-4 rounded-[22px] shadow-brand-xl flex items-center gap-4 border backdrop-blur-xl min-w-[300px] justify-center transition-all duration-700", 
            toast.type === 'welcome' 
              ? (breakpoint === 'wide' ? "top-10 right-10 left-auto" : "top-6 left-1/2 -translate-x-1/2") + " bg-brand-success/20 border-brand-success/30 text-brand-success font-medium" : 
            toast.type === 'success' ? "bottom-24 left-1/2 -translate-x-1/2 bg-brand-success/90 border-brand-success/20 text-white font-medium" : 
            "bottom-24 left-1/2 -translate-x-1/2 bg-brand-danger/90 border-brand-danger/20 text-white font-medium"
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

  const filteredTasks = tasks.filter(t => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'me') return t.assigneeUserId === user?.id?.toString() || t.assignee?.id === user?.id?.toString();
    if (activeFilter === 'urgent') return t.priority === 1 || t.priority === 2;
    if (activeFilter === 'soon') {
      if (!t.dueAt) return false;
      const due = new Date(t.dueAt);
      const diff = due.getTime() - Date.now();
      return diff > 0 && diff < 3 * 24 * 60 * 60 * 1000; // Next 3 days
    }
    return true;
  });

  const FilterBar = () => (
    <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-2 scrollbar-hide">
      {[
        { id: 'all', label: t('all_tasks'), icon: ListTodo },
        { id: 'me', label: t('my_tasks'), icon: UserIcon },
        { id: 'urgent', label: t('urgent'), icon: AlertCircle },
        { id: 'soon', label: t('due_soon'), icon: Clock }
      ].map(f => (
        <button
          key={f.id}
          onClick={() => {
            setActiveFilter(f.id as any);
            if (window.Telegram?.WebApp?.HapticFeedback) {
              window.Telegram.WebApp.HapticFeedback.selectionChanged();
            }
          }}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-medium uppercase tracking-widest transition-all whitespace-nowrap border shadow-sm",
            activeFilter === f.id 
              ? "bg-brand-accent text-white border-transparent ring-4 ring-brand-accent/10" 
              : "bg-surface text-brand-muted border-brand-border/60 hover:border-brand-accent/30"
          )}
        >
          <f.icon size={14} className={cn(activeFilter === f.id ? "text-white" : "text-brand-accent/60")} />
          {f.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className={cn("min-h-screen bg-bg flex selection:bg-brand-accent/10", breakpoint === 'wide' ? "flex-row" : "flex-col")}>
      {breakpoint === 'wide' && <Sidebar />}
      <div className={cn("flex-1 flex flex-col min-w-0 overflow-hidden relative", breakpoint !== 'wide' && "pt-[10vh]")}>
        <header className={cn("bg-surface/80 backdrop-blur-xl border-b border-brand-border/50 flex items-center justify-between sticky top-0 z-30 transition-all", breakpoint === 'wide' ? "h-20 px-8" : "h-[100px] px-6 pt-[env(safe-area-inset-top,20px)]")}>
          {breakpoint !== 'wide' && (
            <div className="relative">
              <button onClick={() => setIsHeaderDropdownOpen(!isHeaderDropdownOpen)} className="flex items-center gap-3 active:scale-95 transition-all p-2 -ml-2 rounded-2xl hover:bg-surface2/50 group">
                <div className="w-9 h-9 rounded-xl bg-brand-accent/10 flex items-center justify-center text-brand-accent shadow-sm group-hover:shadow-brand-sm transition-all">{activeTab === 'kanban' ? <LayoutDashboard size={20} /> : activeTab === 'list' ? <ListTodo size={20} /> : activeTab === 'analytics' ? <BarChart3 size={20} /> : activeTab === 'inbox' ? <Inbox size={20} /> : <Settings size={20} />}</div>
                <h2 className="text-sm font-medium tracking-widest uppercase text-brand-text">{activeTab === 'kanban' ? t('board') : activeTab === 'list' ? t('tasks') : activeTab === 'analytics' ? t('analytics') : activeTab === 'inbox' ? t('inbox') : t('settings')}</h2>
                <ChevronDown size={14} className={cn("text-brand-muted/60 transition-transform duration-300", isHeaderDropdownOpen ? "rotate-180 text-brand-accent" : "")} />
              </button>
              <AnimatePresence>
                {isHeaderDropdownOpen && (
                  <>
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-10 bg-brand-text/5 backdrop-blur-[2px]" onClick={() => setIsHeaderDropdownOpen(false)} />
                    <motion.div initial={{ opacity: 0, y: 10, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.95 }} className="absolute top-full left-0 mt-4 w-60 bg-surface border border-brand-border/60 rounded-[28px] shadow-brand-2xl z-20 overflow-hidden py-3 p-2">
                      {[
                        { id: 'kanban', icon: LayoutDashboard, label: t('board') },
                        { id: 'list', icon: ListTodo, label: t('tasks') },
                        { id: 'analytics', icon: BarChart3, label: t('analytics') },
                        { id: 'inbox', icon: Inbox, label: t('inbox') },
                        { id: 'settings', icon: Settings, label: t('settings') }
                      ].map(item => (
                        <button key={item.id} onClick={() => { setActiveTab(item.id); setIsHeaderDropdownOpen(false); }} className={cn("w-full px-5 py-4 flex items-center gap-4 text-[11px] font-medium uppercase tracking-[0.15em] transition-all justify-start text-left rounded-2xl group", activeTab === item.id ? "bg-brand-accent text-white shadow-brand-md" : "text-brand-muted hover:bg-brand-accent/5 hover:text-brand-accent")}>
                          <div className={cn("w-7 h-7 flex items-center justify-center shrink-0 rounded-lg transition-colors shadow-sm", activeTab === item.id ? "bg-white/20" : "bg-brand-accent/5 group-hover:bg-brand-accent/10")}><item.icon size={16} /></div>
                          <span className="truncate">{item.label}</span>
                        </button>
                      ))}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          )}
          <div className="flex items-center gap-2">
            <button onClick={() => window.location.reload()} className="w-11 h-11 text-brand-muted/60 hover:text-brand-accent hover:bg-brand-accent/5 rounded-2xl flex items-center justify-center transition-all active:rotate-180 active:scale-90 shadow-sm border border-brand-border/30 bg-surface"><RefreshCcw size={18} /></button>
            <LanguageSwitcher />
            {breakpoint === 'wide' ? (
              <>
                <div className="relative flex-1 max-w-md mx-8">
                  <div className="flex items-center gap-4 bg-surface2/40 border border-brand-border rounded-2xl px-6 py-3 focus-within:border-brand-accent/50 focus-within:bg-surface focus-within:shadow-brand-sm transition-all group shadow-inner">
                    <Search size={18} className="text-brand-muted/60 group-focus-within:text-brand-accent transition-colors" />
                    <input type="text" value={searchQuery} onChange={(e) => handleSearch(e.target.value)} placeholder={t('search_placeholder')} className="bg-transparent border-none outline-none text-sm text-brand-text w-full font-medium placeholder:text-brand-muted/40 placeholder:font-medium" />
                    {searchQuery && <button onClick={() => handleSearch('')} className="text-brand-muted hover:text-brand-danger transition-all"><Plus className="rotate-45" size={20} /></button>}
                  </div>
                </div>
                <button onClick={() => activeTab === 'kanban' ? (window as any)._triggerCreateColumn?.() : (window as any)._triggerCreateTask?.()} className="bg-brand-accent text-brand-accent-text px-8 py-3.5 rounded-[20px] font-medium uppercase tracking-widest text-[11px] shadow-brand active:scale-95 transition-all ml-4 flex items-center gap-3 ring-4 ring-brand-accent/10"><Plus size={20} strokeWidth={3} /><span>{activeTab === 'kanban' ? t('add_column') : t('new_task')}</span></button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                {isSearchOpen ? (
                  <motion.div initial={{ width: 0, opacity: 0 }} animate={{ width: 'auto', opacity: 1 }} className="flex items-center gap-3 bg-surface2/60 backdrop-blur-md border border-brand-border/60 rounded-2xl px-5 py-2.5 focus-within:border-brand-accent shadow-inner transition-all">
                    <input autoFocus type="text" value={searchQuery} onChange={(e) => handleSearch(e.target.value)} placeholder={t('search')} className="bg-transparent border-none outline-none text-sm text-brand-text w-40 font-medium" />
                    <button onClick={() => { setIsSearchOpen(false); handleSearch(''); }} className="text-brand-muted"><Plus className="rotate-45" size={22} /></button>
                  </motion.div>
                ) : <button onClick={() => setIsSearchOpen(true)} className="w-11 h-11 text-brand-muted/60 hover:text-brand-accent hover:bg-brand-accent/5 rounded-2xl flex items-center justify-center transition-all shadow-sm border border-brand-border/30 bg-surface active:scale-90"><Search size={20} /></button>}
              </div>
            )}
          </div>
        </header>
        <main className={cn("flex-1 overflow-auto transition-colors duration-1000 custom-scrollbar", breakpoint !== 'wide' ? (activeTab === 'kanban' ? "safe-p-bottom" : "safe-p-bottom px-4") : "p-6 sm:p-10")} style={activeTab === 'kanban' ? { backgroundColor: `${boardColor}03` } : {}}>
          {error ? (
            <div className="max-w-md mx-auto mt-24 text-center p-10 bg-surface rounded-[32px] border border-brand-danger/20 shadow-brand-xl animate-in zoom-in-95 duration-500">
              <div className="w-20 h-20 bg-brand-danger/10 rounded-[24px] flex items-center justify-center text-brand-danger mx-auto mb-8 shadow-sm"><ShieldAlert size={48} /></div>
              <h3 className="font-medium uppercase tracking-widest text-lg mb-4">{t('error')}</h3>
              <p className="text-brand-muted text-sm font-medium leading-relaxed mb-10">{error}</p>
              <button onClick={() => window.location.reload()} className="w-full py-4.5 bg-brand-accent text-white rounded-2xl font-medium uppercase tracking-[0.2em] shadow-brand hover:scale-[1.02] active:scale-95 transition-all">{t('retry')}</button>
            </div>
          ) : token ? (
            <>
              {(activeTab === 'kanban' || activeTab === 'list') && <FilterBar />}
              {activeTab === 'kanban' && <KanbanBoard token={token} workspaceId={workspaceId} boardId={boardId} columns={columns} tasks={filteredTasks} boardColor={boardColor} onTasksChange={setTasks} onColumnsChange={setColumns} onSelectTask={setSelectedTask} />}
              {activeTab === 'list' && <TaskListView tasks={filteredTasks} onSelectTask={setSelectedTask} />}
              {activeTab === 'settings' && <TeamManagement 
                token={token} 
                user={user} 
                onBoardColorChange={(color, bId) => { if (!boardId || bId === boardId) setBoardColor(color); }} 
                onBoardSwitch={(bId, wsId) => {
                  setBoardId(bId);
                  setWorkspaceId(wsId);
                  localStorage.setItem('boardId', bId);
                  localStorage.setItem('workspaceId', wsId);
                  fetchBoardData(bId, token, wsId);
                  showToast(t('board_switched'), 'success');
                }}
              />}
              {activeTab === 'inbox' && <InboxView token={token} onSelectTask={(id) => { 
                const task = tasks.find(t => t.id === id); 
                if (task) setSelectedTask(task); 
                else fetch(`${API_BASE_URL}/tasks?q=id:${id}`, { headers: { 'Authorization': `Bearer ${token}` } })
                  .then(r => r.json())
                  .then(data => { if (data && data.length > 0) fetchTaskContext(data[0]); }); 
              }} />}
              {activeTab === 'analytics' && <AnalyticsView tasks={tasks} columns={columns} members={members} />}
            </>
          ) : (
            <div className="max-w-md mx-auto mt-24 text-center p-12 bg-surface rounded-[40px] shadow-brand-2xl border border-brand-border/40 animate-in fade-in slide-in-from-bottom-8 duration-700">
              <div className="w-24 h-24 bg-brand-accent/10 rounded-[32px] flex items-center justify-center text-brand-accent mx-auto mb-10 shadow-brand-lg border border-brand-accent/20"><LogIn size={56} /></div>
              <h2 className="text-3xl font-medium uppercase mb-6 tracking-tight">{t('welcome')}</h2>
              <p className="text-brand-muted font-medium mb-12 leading-relaxed px-4">{t('open_via_telegram')}</p>
              <button onClick={initApp} className="w-full py-5 bg-brand-accent text-white rounded-[22px] font-medium uppercase tracking-[0.2em] shadow-brand-xl active:scale-95 transition-all ring-8 ring-brand-accent/5">{t('connect_telegram')}</button>
            </div>
          )}
        </main>
        {breakpoint !== 'wide' && (
          <>
            <button onClick={() => activeTab === 'kanban' ? (window as any)._triggerCreateColumn?.() : (window as any)._triggerCreateTask?.()} className="fixed bottom-32 right-8 w-16 h-16 bg-brand-accent text-white rounded-[22px] shadow-brand-2xl flex items-center justify-center z-40 active:scale-90 transition-all ring-4 ring-white/20"><Plus size={32} strokeWidth={3} /></button>
            <nav className="fixed bottom-0 left-0 right-0 bg-surface/80 backdrop-blur-2xl border-t border-brand-border/40 px-4 flex h-[103px] pt-2 pb-[env(safe-area-inset-bottom,16px)] z-40 shadow-[0_-10px_40px_rgba(0,0,0,0.04)] rounded-t-[32px]">
              <NavItem id="kanban" icon={LayoutDashboard} label={t('board')} />
              <NavItem id="list" icon={ListTodo} label={t('tasks')} />
              <NavItem id="analytics" icon={BarChart3} label={t('analytics')} />
              <NavItem id="inbox" icon={Inbox} label={t('inbox')} hasBadge />
              <NavItem id="settings" icon={Settings} label={t('settings')} />
            </nav>
          </>
        )}
        <AnimatePresence>
          {contextLoading && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[150] flex items-center justify-center bg-brand-text/20 backdrop-blur-sm">
              <Loader2 className="animate-spin text-brand-accent w-12 h-12" />
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>{selectedTask && <TaskDetails task={selectedTask} columns={columns} members={members} labels={labels} breakpoint={breakpoint} onClose={handleCloseTaskDetails} onUpdate={handleUpdateTask} onDelete={handleDeleteTask} />}</AnimatePresence>
        <Toast />
        <DialogContainer />
      </div>
    </div>
  );
}

export default App;
