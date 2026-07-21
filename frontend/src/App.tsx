import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard, ListTodo, Settings, Plus, Search,
  ChevronDown, ShieldAlert, LogIn, RefreshCcw, UserPlus,
  BarChart3, AlertCircle, Clock, User as UserIcon, Archive
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';

import KanbanBoard from './components/KanbanBoard';
import TaskListView from './components/TaskListView';
import TaskDetails from './components/TaskDetails';
import TeamManagement from './components/TeamManagement';
import AnalyticsView from './components/AnalyticsView';
import ArchiveView from './components/ArchiveView';
import BoardSwitcher from './components/BoardSwitcher';
import Onboarding, { shouldShowOnboarding } from './components/Onboarding';
import VoiceTaskButton from './components/VoiceTaskButton';
import LanguageSwitcher from './components/LanguageSwitcher';
import { DialogContainer, showCustomPrompt } from './components/Dialogs';
import { LoadingScreen } from './components/LoadingScreen';
import { Toast } from './components/Toast';
import { Sidebar } from './components/layout/Sidebar';
import { NavItem } from './components/layout/NavItem';
import { PushOptIn } from './components/PushOptIn';
import { useAppLogic } from './hooks/useAppLogic';
import { useBreakpoint } from './hooks/useBreakpoint';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function App() {
  const { t } = useTranslation();
  const breakpoint = useBreakpoint();
  // Inside Telegram the top area is reserved for Telegram's floating controls;
  // in a standalone PWA / browser there are none, so don't reserve that space.
  const isTelegram = !!(window as any).Telegram?.WebApp?.initData;
  const [isHeaderDropdownOpen, setIsHeaderDropdownOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(shouldShowOnboarding);

  const {
    user, workspaceId, boardId, token, loading, error, activeTab, setActiveTab,
    selectedTask, columns, setColumns, boardColor, setBoardColor,
    boardName, workspaces, switchBoard, patchTask, setTasks,
    activeFilter, setActiveFilter, members, labels, toast,
    inviteToProcess, isSearchOpen, setIsSearchOpen, searchQuery,
    contextLoading, filteredTasks, showToast, handleSearch, handleUpdateTask,
    handleDeleteTask, handleCreateTaskLocally, fetchTaskContext, handleCloseTaskDetails,
    fetchBoardData, initApp
  } = useAppLogic();

  useEffect(() => {
    (window as any)._showToast = showToast;
    return () => { (window as any)._showToast = undefined; };
  }, [showToast]);

  const handleCreateBtnClick = useCallback(async () => {
    if (activeTab === 'kanban') {
      // Create a task in the column currently on screen (column creation
      // lives in the column tab strip).
      (window as any)._triggerCreateTask?.();
    } else {
      const title = await showCustomPrompt(t('enter_task_title'));
      if (title && columns.length > 0) {
        handleCreateTaskLocally(columns[0].id, title);
      }
    }
  }, [activeTab, columns, handleCreateTaskLocally, t]);

  if (inviteToProcess && !token) {
    return (
      <div className="min-h-screen bg-bg flex flex-col items-center justify-center p-10 text-center">
        <div className="w-28 h-28 bg-brand-accent/10 rounded-[32px] flex items-center justify-center text-brand-accent mb-10 shadow-brand-lg border border-brand-accent/20">
          <UserPlus size={56} />
        </div>
        <h2 className="text-3xl font-medium uppercase tracking-tight mb-4 leading-tight">{t('invite_welcome')}</h2>
        <p className="text-brand-muted mb-12 max-w-sm leading-relaxed font-medium">{t('invite_instruction')}</p>
        <button 
          onClick={() => window.location.href = `https://t.me/share/url?url=${encodeURIComponent(window.location.href)}`} 
          className="w-full max-w-xs py-5 bg-brand-accent text-white rounded-[20px] font-medium uppercase tracking-widest shadow-brand-xl active:scale-95 transition-all flex items-center justify-center gap-4"
        >
          <Plus size={24} />{t('open_in_telegram')}
        </button>
      </div>
    );
  }

  if (loading) return <LoadingScreen />;

  const FilterBar = () => (
    <div className={cn("flex items-center gap-2 mb-6 overflow-x-auto pb-2 scrollbar-hide", breakpoint !== 'wide' && "px-6 mt-4")}>
      <BoardSwitcher
        workspaces={workspaces}
        currentBoardId={boardId}
        boardName={boardName}
        onSwitch={(bId, wsId) => { switchBoard(bId, wsId); showToast(t('board_switched'), 'success'); }}
      />
      <div className="w-px h-6 bg-brand-border/60 shrink-0" />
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
    <div className={cn("min-h-[100dvh] bg-bg flex selection:bg-brand-accent/10", breakpoint === 'wide' ? "flex-row" : "flex-col")}>
      {breakpoint === 'wide' && <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} user={user} />}
      <div className={cn("flex-1 flex flex-col min-w-0 overflow-hidden relative", breakpoint !== 'wide' && isTelegram && "pt-[10vh]")}>
        <header className={cn("bg-surface/80 backdrop-blur-xl border-b border-brand-border/50 flex items-center justify-between sticky top-0 z-30", breakpoint === 'wide' ? "h-20 px-8" : "min-h-[100px] px-6 pt-[env(safe-area-inset-top,20px)]")}>
          {breakpoint !== 'wide' && (
            <div className="relative">
              <button onClick={() => setIsHeaderDropdownOpen(!isHeaderDropdownOpen)} className="flex items-center gap-3 active:scale-95 transition-all p-2 -ml-2 rounded-2xl hover:bg-surface2/50 group">
                <div className="w-9 h-9 rounded-xl bg-brand-accent/10 flex items-center justify-center text-brand-accent shadow-sm group-hover:shadow-brand-sm transition-all">
                  {activeTab === 'kanban' ? <LayoutDashboard size={20} /> : activeTab === 'list' ? <ListTodo size={20} /> : activeTab === 'analytics' ? <BarChart3 size={20} /> : activeTab === 'archive' ? <Archive size={20} /> : <Settings size={20} />}
                </div>
                <h2 className="text-sm font-medium tracking-widest uppercase text-brand-text">
                  {activeTab === 'kanban' ? t('board') : activeTab === 'list' ? t('tasks') : activeTab === 'analytics' ? t('analytics') : activeTab === 'archive' ? t('archive') : t('settings')}
                </h2>
                <ChevronDown size={14} className={cn("text-brand-muted/60 transition-transform duration-300", isHeaderDropdownOpen ? "rotate-180 text-brand-accent" : "")} />
              </button>
              <AnimatePresence>
                {isHeaderDropdownOpen && (
                  <>
                    {/* z above the header (z-30) and bottom nav (z-40) so a tap anywhere outside the menu closes it */}
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[90] bg-brand-text/5 backdrop-blur-[2px]" onClick={() => setIsHeaderDropdownOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 5, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 5, scale: 0.98 }}
                      transition={{ duration: 0.1 }}
                      className="absolute top-full left-0 mt-4 w-60 bg-surface border border-brand-border/60 rounded-[28px] shadow-brand-2xl z-[95] overflow-hidden py-3 p-2"
                    >
                      {[
                        { id: 'kanban', icon: LayoutDashboard, label: t('board') },
                        { id: 'list', icon: ListTodo, label: t('tasks') },
                        { id: 'analytics', icon: BarChart3, label: t('analytics') },
                        { id: 'archive', icon: Archive, label: t('archive') },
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
                <button onClick={handleCreateBtnClick} className="bg-brand-accent text-brand-accent-text px-8 py-3.5 rounded-[20px] font-medium uppercase tracking-widest text-[11px] shadow-brand active:scale-95 transition-all ml-4 flex items-center gap-3 ring-4 ring-brand-accent/10"><Plus size={20} strokeWidth={3} /><span>{activeTab === 'kanban' ? t('add_column') : t('new_task')}</span></button>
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
        <main className={cn("flex-1 overflow-auto custom-scrollbar", breakpoint !== 'wide' ? (activeTab === 'kanban' ? "safe-p-bottom" : "safe-p-bottom px-4") : "p-6 sm:p-10")} style={activeTab === 'kanban' ? { backgroundColor: `${boardColor}03` } : {}}>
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
              {activeTab === 'kanban' && <KanbanBoard token={token} workspaceId={workspaceId} boardId={boardId} columns={columns} tasks={filteredTasks} boardColor={boardColor} onTasksChange={setTasks} onColumnsChange={setColumns} onSelectTask={fetchTaskContext} onTaskPatch={patchTask} onTaskDelete={handleDeleteTask} />}
              {activeTab === 'list' && <TaskListView tasks={filteredTasks} onSelectTask={fetchTaskContext} />}
              {activeTab === 'settings' && <TeamManagement 
                token={token} 
                user={user} 
                onBoardColorChange={(color, bId) => { if (!boardId || bId === boardId) setBoardColor(color); }} 
                onBoardSwitch={(bId, wsId) => {
                  switchBoard(bId, wsId);
                  showToast(t('board_switched'), 'success');
                }}
              />}
              {activeTab === 'analytics' && <AnalyticsView tasks={filteredTasks} columns={columns} members={members} />}
              {activeTab === 'archive' && <ArchiveView token={token!} boardId={boardId} onSelectTask={fetchTaskContext} />}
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
            {token && boardId && (
              <VoiceTaskButton
                token={token}
                boardId={boardId}
                showToast={showToast}
                onCreated={() => fetchBoardData(boardId, token)}
              />
            )}
            <button onClick={handleCreateBtnClick} style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 9rem)' }} className="fixed right-8 w-16 h-16 bg-brand-accent text-white rounded-[22px] shadow-brand-2xl flex items-center justify-center z-40 active:scale-90 transition-all ring-4 ring-white/20"><Plus size={32} strokeWidth={3} /></button>
            <nav style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1.5rem)' }} className="fixed left-4 right-4 bg-surface/90 backdrop-blur-2xl border border-brand-border/40 px-4 flex h-[88px] pt-2 pb-2 z-40 shadow-brand-2xl rounded-[32px]">
              <NavItem id="kanban" icon={LayoutDashboard} label={t('board')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
              <NavItem id="list" icon={ListTodo} label={t('tasks')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
              <NavItem id="analytics" icon={BarChart3} label={t('analytics')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
              <NavItem id="archive" icon={Archive} label={t('archive')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
              <NavItem id="settings" icon={Settings} label={t('settings')} activeTab={activeTab} setActiveTab={setActiveTab} breakpoint={breakpoint} />
            </nav>
          </>
        )}
        <AnimatePresence>
          {showOnboarding && token && !loading && (
            <Onboarding onDone={() => setShowOnboarding(false)} />
          )}
        </AnimatePresence>
        <AnimatePresence>
          {contextLoading && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[150] flex items-center justify-center bg-brand-text/20 backdrop-blur-sm">
              <RefreshCcw className="animate-spin text-brand-accent w-12 h-12" />
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>{selectedTask && <TaskDetails task={selectedTask} columns={columns} members={members} labels={labels} breakpoint={breakpoint} onClose={handleCloseTaskDetails} onUpdate={handleUpdateTask} onDelete={handleDeleteTask} />}</AnimatePresence>
        <Toast toast={toast} breakpoint={breakpoint} />
        <DialogContainer />
        <PushOptIn token={token} />
      </div>
    </div>
  );
}

export default App;
