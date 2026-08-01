import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../services/api';
import { API_BASE_URL } from '../shared/config/api';

export type ToastType = 'success' | 'error' | 'welcome';

export function useAppLogic() {
  const { t } = useTranslation();
  const [user, setUser] = useState<any>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(localStorage.getItem('workspaceId'));
  const [boardId, setBoardId] = useState<string | null>(localStorage.getItem('boardId'));
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('kanban');
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [columns, setColumns] = useState<any[]>([]);
  const [boardColor, setBoardColor] = useState('#16A34A');
  const [boardName, setBoardName] = useState('');
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [activeFilter, setActiveFilter] = useState<'all' | 'me' | 'urgent' | 'soon'>('all');
  const [members, setMembers] = useState<any[]>([]);
  const [labels, setLabels] = useState<any[]>([]);
  const [toast, setToast] = useState<{message: string, type: ToastType} | null>(null);
  const [inviteToProcess, setInviteCode] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [contextLoading, setContextLoading] = useState(false);
  const [originalContext, setOriginalContext] = useState<any>(null);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    setToast({ message, type });
    if (window.Telegram?.WebApp?.HapticFeedback && type !== 'welcome') {
      window.Telegram.WebApp.HapticFeedback.notificationOccurred(type === 'error' ? 'error' : 'success');
    }
    // Reset the timer so a second toast doesn't inherit the first one's
    // countdown (which used to clear it early).
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  const handleJoinByInvite = useCallback(async (inviteCode: string, currentToken: string) => {
    try {
      const data: any = await apiFetch('/workspaces/join', {
        method: 'POST',
        token: currentToken,
        body: JSON.stringify({ inviteCode })
      });
      showToast(t(data.message === 'Already a member' ? 'already_in_team' : 'joined_team', { name: data.workspaceName }));
      if (data.workspaceId) {
        setWorkspaceId(data.workspaceId);
        localStorage.setItem('workspaceId', data.workspaceId);
        window.location.hash = '';
      }
    } catch (err) {
      console.error(err);
    }
  }, [t, showToast]);

  // Guards against a slow response for board A overwriting board B after a
  // quick switch: only the latest requested board is allowed to set state.
  const activeBoardReq = useRef<string | null>(null);

  const fetchBoardData = useCallback(async (bId: string, tok: string, wsId?: string) => {
    activeBoardReq.current = bId;
    const isStale = () => activeBoardReq.current !== bId;
    // Cache loading
    const cachedData = localStorage.getItem(`board_cache_${bId}`);
    if (cachedData) {
      try {
        const parsed = JSON.parse(cachedData);
        let cachedCols = parsed.columns || [];
        const savedOrder = localStorage.getItem(`column_order_${bId}`);
        if (savedOrder && cachedCols.length > 0) {
          const orderIds = JSON.parse(savedOrder);
          cachedCols = orderIds.map((id: string) => cachedCols.find((c: any) => c.id === id)).filter(Boolean);
          const missing = cachedCols.filter((c: any) => !orderIds.includes(c.id));
          cachedCols = [...cachedCols, ...missing];
        }
        setColumns(cachedCols);
        setTasks(parsed.tasks || []);
        setBoardColor(parsed.color || '#16A34A');
      } catch (e) { console.error('Cache parse error', e); }
    }

    try {
      const [boardData, tasksData, wsData]: any[] = await Promise.all([
        apiFetch(`/boards/${bId}`, { token: tok }),
        apiFetch(`/tasks?boardId=${bId}`, { token: tok }),
        apiFetch('/workspaces', { token: tok })
      ]);
      if (isStale()) return; // a newer board was requested meanwhile

      let newCols = boardData.columns;
      const savedOrder = localStorage.getItem(`column_order_${bId}`);
      if (savedOrder) {
        try {
          const orderIds = JSON.parse(savedOrder);
          newCols = orderIds.map((id: string) => newCols.find((c: any) => c.id === id)).filter(Boolean);
          const missingCols = boardData.columns.filter((c: any) => !orderIds.includes(c.id));
          newCols = [...newCols, ...missingCols];
        } catch (e) { console.error('Failed to restore column order', e); }
      }
      
      setColumns(newCols);
      setBoardColor(boardData.color || '#16A34A');
      setBoardName(boardData.name || '');
      setWorkspaces(wsData);
      setTasks(tasksData);

      localStorage.setItem(`board_cache_${bId}`, JSON.stringify({
        columns: newCols,
        tasks: tasksData,
        color: boardData.color || '#16A34A'
      }));

      const targetWsId = wsId || workspaceId || localStorage.getItem('workspaceId');
      const currentWs = wsData.find((w: any) => w.id === targetWsId) || wsData[0];

      if (currentWs) {
        setMembers(currentWs.members.map((m: any) => ({ id: m.userId, firstName: m.user.firstName, username: m.user.username })));
        const labelsData: any = await apiFetch(`/workspaces/${currentWs.id}/labels`, { token: tok });
        if (isStale()) return;
        setLabels(labelsData);
      }
    } catch (err) { console.error(err); }
  }, [workspaceId]);

  const initApp = useCallback(async () => {
    const webApp = window.Telegram?.WebApp;
    const urlParams = new URLSearchParams(window.location.search);
    const inviteCode = urlParams.get('invite') || window.location.hash.replace('#invite=', '');

    if (webApp?.initData) {
      webApp.ready();
      webApp.expand();
      if (webApp.requestFullscreen) webApp.requestFullscreen();
      if (webApp.colorScheme === 'dark') document.body.classList.add('dark');

      try {
        const data: any = await apiFetch('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ initData: webApp.initData })
        });
        setToken(data.token);
        setUser(data.user);
        setWorkspaceId(data.workspaceId);
        setBoardId(data.boardId);
        localStorage.setItem('token', data.token);
        localStorage.setItem('userId', data.user.id);
        if (data.workspaceId) localStorage.setItem('workspaceId', data.workspaceId);
        if (data.boardId) {
          localStorage.setItem('boardId', data.boardId);
          fetchBoardData(data.boardId, data.token, data.workspaceId);
        }
        if (inviteCode) await handleJoinByInvite(inviteCode, data.token);
      } catch (err: any) {
        setError(err?.code === 'access_not_granted' ? t('access_not_granted') : t('auth_failed'));
      }
    } else if (urlParams.get('token') || localStorage.getItem('token')) {
      // Standalone session (installed PWA / browser) authenticated via a magic-link token.
      const tokenFromUrl = urlParams.get('token');
      const tok = tokenFromUrl || localStorage.getItem('token')!;
      try {
        if (tokenFromUrl) {
          localStorage.setItem('token', tokenFromUrl);
          // NOTE: deliberately keep the token in the URL. On iOS the installed PWA
          // launches the captured URL (no start_url in the manifest), so the token
          // must remain in the address for the home-screen shortcut to stay authed.
        }
        if (webApp?.colorScheme === 'dark') document.body.classList.add('dark');
        setToken(tok);
        const me: any = await apiFetch('/auth/me', { token: tok });
        setUser(me.user);
        if (me.user?.id) localStorage.setItem('userId', me.user.id);
        if (me.workspaceId) {
          setWorkspaceId(me.workspaceId);
          localStorage.setItem('workspaceId', me.workspaceId);
        }
        if (me.boardId) {
          setBoardId(me.boardId);
          localStorage.setItem('boardId', me.boardId);
          fetchBoardData(me.boardId, tok, me.workspaceId);
        }
        if (inviteCode) await handleJoinByInvite(inviteCode, tok);
      } catch (err) {
        localStorage.removeItem('token');
        setToken(null);
        setError(t('auth_failed'));
      }
    } else if (inviteCode) {
      setInviteCode(inviteCode);
    }
    setLoading(false);
  }, [t, fetchBoardData, handleJoinByInvite]);

  // Optimistic PATCH for any task (quick actions, drag-and-drop): the board
  // updates instantly and rolls back if the server rejects the change.
  const patchTask = useCallback(async (taskId: string, updates: any) => {
    const oldTasks = tasks;
    setTasks(prev => prev.map(task => task.id === taskId ? { ...task, ...updates } : task));
    setSelectedTask((prev: any) => (prev?.id === taskId ? { ...prev, ...updates } : prev));
    try {
      const updated: any = await apiFetch(`/tasks/${taskId}`, {
        method: 'PATCH', token: token || localStorage.getItem('token') || undefined,
        body: JSON.stringify(updates)
      });
      setTasks(prev => prev.map(task => task.id === updated.id ? updated : task));
    } catch (err) {
      console.error(err);
      setTasks(oldTasks);
      showToast(t('error'), 'error');
    }
  }, [tasks, token, t, showToast]);

  const switchBoard = useCallback((bId: string, wsId: string) => {
    setBoardId(bId);
    setWorkspaceId(wsId);
    // Clear the old board's tasks/columns immediately so they don't linger on
    // the new board while it loads (cache load inside fetchBoardData refills).
    setTasks([]);
    setColumns([]);
    localStorage.setItem('boardId', bId);
    localStorage.setItem('workspaceId', wsId);
    const tok = token || localStorage.getItem('token');
    if (tok) fetchBoardData(bId, tok, wsId);
  }, [token, fetchBoardData]);

  const handleSearch = useCallback(async (query: string) => {
    setSearchQuery(query);
    if (!boardId || !token) return;
    try {
      const tasksData: any = await apiFetch(`/tasks?boardId=${boardId}&q=${encodeURIComponent(query)}`, { token });
      setTasks(tasksData);
    } catch (err) { console.error(err); }
  }, [boardId, token]);

  const handleUpdateTask = useCallback(async (updates: any) => {
    if (!selectedTask || !token) return;
    const oldTasks = [...tasks];
    const optimisticTask = { ...selectedTask, ...updates };
    setTasks(prev => prev.map(t => t.id === selectedTask.id ? optimisticTask : t));
    setSelectedTask(optimisticTask);
    try {
      const updated: any = await apiFetch(`/tasks/${selectedTask.id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify(updates)
      });
      setTasks(p => p.map(t => t.id === updated.id ? updated : t));
      setSelectedTask(updated);
    } catch (err) {
      setTasks(oldTasks);
      setSelectedTask(selectedTask);
      showToast(t('error'), 'error');
    }
  }, [selectedTask, token, tasks, t, showToast]);

  const handleDeleteTask = useCallback(async (id: string) => {
    if (!token) return;
    try {
      await apiFetch(`/tasks/${id}`, { method: 'DELETE', token });
      setSelectedTask(null);
      setTasks(prev => prev.filter(t => t.id !== id));
    } catch (err) { console.error(err); }
  }, [token]);

  const handleCreateTaskLocally = useCallback(async (columnId: string, title: string) => {
    if (!workspaceId || !boardId || !token) {
      showToast(t('init_error'), 'error');
      return;
    }
    try {
      const newTask: any = await apiFetch('/tasks', {
        method: 'POST',
        token,
        body: JSON.stringify({ title, columnId, workspaceId, boardId, priority: 4 })
      });
      setTasks(prev => [...prev, newTask]);
    } catch (err) {
      console.error(err);
      showToast(t('error'), 'error');
    }
  }, [workspaceId, boardId, token, t, showToast]);

  const fetchTaskContext = useCallback(async (task: any) => {
    if (!token) return;
    if (task.boardId === boardId) {
      setSelectedTask(task);
      return;
    }

    try {
      setContextLoading(true);
      setOriginalContext({ columns, members, labels, boardId, workspaceId });
      
      const bData: any = await apiFetch(`/boards/${task.boardId}`, { token });
      setColumns(bData.columns);
      
      const labelsData: any = await apiFetch(`/workspaces/${task.workspaceId}/labels`, { token });
      setLabels(labelsData);
      
      const wsData: any = await apiFetch('/workspaces', { token });
      const targetWs = wsData.find((w: any) => w.id === task.workspaceId);
      if (targetWs) {
        setMembers(targetWs.members.map((m: any) => ({ 
          id: m.userId, 
          firstName: m.user.firstName, 
          username: m.user.username 
        })));
      }
      setSelectedTask(task);
    } catch (err) {
      console.error('Failed to fetch task context', err);
      showToast(t('error'), 'error');
    } finally {
      setContextLoading(false);
    }
  }, [token, boardId, columns, members, labels, workspaceId, t, showToast]);

  const handleCloseTaskDetails = useCallback(() => {
    setSelectedTask(null);
    if (originalContext) {
      setColumns(originalContext.columns);
      setMembers(originalContext.members);
      setLabels(originalContext.labels);
      setOriginalContext(null);
    }
  }, [originalContext]);

  const filteredTasks = useMemo(() => tasks.filter(t => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'me') return t.assigneeUserId === user?.id?.toString() || t.assignee?.id === user?.id?.toString();
    if (activeFilter === 'urgent') return t.priority === 1 || t.priority === 2;
    if (activeFilter === 'soon') {
      if (!t.dueAt) return false;
      const due = new Date(t.dueAt);
      const diff = due.getTime() - Date.now();
      return diff > 0 && diff < 3 * 24 * 60 * 60 * 1000;
    }
    return true;
  }), [tasks, activeFilter, user]);

  useEffect(() => { initApp(); }, []);

  // Latest searchQuery/fetchBoardData without re-subscribing the SSE stream on
  // every keystroke or workspace change.
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;
  const fetchBoardRef = useRef(fetchBoardData);
  fetchBoardRef.current = fetchBoardData;

  // Keep the board in sync with changes made outside the app (voice tasks,
  // bot actions, teammates). Primary channel: SSE stream of board events;
  // focus/visibility refetch + a slow poll remain as the safety net.
  useEffect(() => {
    if (!boardId || !token) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (searchQueryRef.current) return; // don't clobber active search results
      fetchBoardRef.current(boardId, token);
    };
    const refreshSoon = () => {
      // Collapse bursts of events (bulk actions) into one refetch.
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(refresh, 400);
    };

    const base = API_BASE_URL.replace(/\/$/, '');
    const es = new EventSource(`${base}/events?boardId=${encodeURIComponent(boardId)}&token=${encodeURIComponent(token)}`);
    es.onmessage = refreshSoon;

    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    const interval = setInterval(refresh, 90_000); // fallback if SSE silently dies
    return () => {
      es.close();
      if (debounce) clearTimeout(debounce);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      clearInterval(interval);
    };
  }, [boardId, token]);

  return {
    user, workspaceId, boardId, token, loading, error, activeTab, setActiveTab,
    selectedTask, setSelectedTask, columns, setColumns, boardColor, setBoardColor,
    boardName, workspaces, switchBoard, patchTask,
    tasks, setTasks, activeFilter, setActiveFilter, members, labels, toast,
    inviteToProcess, isSearchOpen, setIsSearchOpen, searchQuery, setSearchQuery,
    contextLoading, filteredTasks, showToast, handleSearch, handleUpdateTask,
    handleDeleteTask, handleCreateTaskLocally, fetchTaskContext, handleCloseTaskDetails,
    fetchBoardData, setWorkspaceId, setBoardId, initApp
  };
}
