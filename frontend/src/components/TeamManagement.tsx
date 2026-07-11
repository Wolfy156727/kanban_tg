import { motion, AnimatePresence } from 'framer-motion';
import { useState, useEffect, useRef } from 'react';
import { 
  Users, UserPlus, Trash2, Shield, Plus, X, User as UserIcon, 
  MessageSquare, Link, Tag, ChevronDown, Layout,
  Info, Briefcase, Archive, Trash, Loader2, RefreshCw, Send
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { showCustomConfirm, showCustomAlert } from './Dialogs';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Message {
  id: string;
  content: string;
  senderId: string;
  receiverId?: string;
  workspaceId?: string;
  createdAt: string;
  sender: { firstName?: string; username?: string; };
}

interface Member {
  userId: string;
  role: string;
  user: { username?: string; firstName?: string; bio?: string; };
}

interface Workspace {
  id: string;
  name: string;
  inviteCode?: string;
  members: Member[];
  boards: { id: string, name: string, color: string }[];
  labels?: { id: string; name: string; color: string }[];
}

import { API_BASE_URL } from '../shared/config/api';

const Modal = ({ isOpen, onClose, title, children, icon: Icon, footer }: any) => (
  <AnimatePresence>
    {isOpen && (
      <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 sm:p-6 overflow-hidden">
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-brand-text/60 backdrop-blur-md" onClick={onClose} />
        <motion.div initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 20 }} className="relative w-full max-w-sm bg-surface rounded-[32px] shadow-brand-2xl flex flex-col max-h-[90vh] overflow-hidden border border-brand-border/30">
          <div className="px-8 py-6 border-b border-brand-border/50 flex items-center justify-between bg-surface2/30">
            <div className="flex items-center gap-3">
              {Icon && <div className="p-2.5 bg-brand-accent/10 rounded-xl text-brand-accent shadow-sm"><Icon size={18} /></div>}
              <h3 className="font-medium text-sm uppercase tracking-[0.15em] text-brand-text">{title}</h3>
            </div>
            <button onClick={onClose} className="w-10 h-10 rounded-xl hover:bg-surface2 flex items-center justify-center text-brand-muted transition-all"><X size={20} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-8 custom-scrollbar">{children}</div>
          {footer && <div className="px-8 py-6 border-t border-brand-border/50 bg-surface2/20">{footer}</div>}
        </motion.div>
      </div>
    )}
  </AnimatePresence>
);

const TeamManagement = ({ token, user, onBoardColorChange, onBoardSwitch }: { token: string, user: any, onBoardColorChange?: (color: string, boardId: string) => void, onBoardSwitch?: (boardId: string, workspaceId: string) => void }) => {
  const { t } = useTranslation();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [showAddMemberModal, setShowAddMemberModal] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [myBio, setMyBio] = useState('');
  const [isEditingBio, setIsEditingBio] = useState(false);
  const [newMemberId, setNewMemberId] = useState('');
  const [workspaceLabels, setWorkspaceLabels] = useState<Record<string, any[]>>({});
  const [showLabelModal, setShowLabelModal] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState({ name: '', color: '#3B82F6' });
  const [showChatModal, setShowChatModal] = useState<{targetUserId?: string, workspaceId?: string} | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [showTrashModal, setShowTrashModal] = useState<string | null>(null);
  const [showArchiveModal, setShowArchiveModal] = useState<string | null>(null);
  const [showColorPicker, setShowColorPicker] = useState<string | null>(null);
  const [trashData, setTrashData] = useState<{tasks: any[], columns: any[]}>({tasks: [], columns: []});
  const [archiveData, setArchiveData] = useState<any[]>([]);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [showImportModal, setShowImportModal] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [trelloFile, setTrelloFile] = useState<any>(null);
  const [importConfig, setImportConfig] = useState<any>({ importArchived: false, importComments: true, uidRelation: {} });
  const chatEndRef = useRef<HTMLDivElement>(null);

  const fetchLabels = async (workspaceId: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces/${workspaceId}/labels`, { headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) {
        const labelsData = await response.json();
        setWorkspaceLabels(prev => ({ ...prev, [workspaceId]: labelsData }));
      }
    } catch (err) { console.error(err); }
  };

  const handleCreateLabel = async (workspaceId: string) => {
    if (!newLabel.name.trim()) return;
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces/${workspaceId}/labels`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(newLabel)
      });
      if (response.ok) { setNewLabel({ name: '', color: '#3B82F6' }); fetchLabels(workspaceId); }
    } catch (err) { console.error(err); }
  };

  const handleDeleteLabel = async (labelId: string, workspaceId: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/labels/${labelId}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) fetchLabels(workspaceId);
    } catch (err) { console.error(err); }
  };

  const fetchWorkspaces = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces`, { headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) {
        const data = await response.json();
        setWorkspaces(data);
        setWorkspaceLabels(
          data.reduce((acc: Record<string, any[]>, ws: any) => {
            acc[ws.id] = ws.labels || [];
            return acc;
          }, {})
        );
        const currentUser = (window as any).Telegram?.WebApp?.initDataUnsafe?.user;
        const myData = data.flatMap((ws: any) => ws.members).find((m: any) => m.userId === currentUser?.id?.toString())?.user;
        if (myData?.bio) setMyBio(myData.bio);
      }
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const handleUpdateBio = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/users/me`, {
        method: 'PATCH', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bio: myBio })
      });
      if (response.ok) { setIsEditingBio(false); fetchWorkspaces(); }
    } catch (err) { console.error(err); }
  };

  const fetchUserInfo = async (userId: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/users/${userId}`, { headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) { setSelectedUser(await response.json()); setShowProfileModal(true); }
    } catch (err) { console.error(err); }
  };

  const fetchMessages = async () => {
    if (!showChatModal) return;
    try {
      let url = `${API_BASE_URL}/messages`;
      const params = new URLSearchParams();
      if (showChatModal.targetUserId) params.append('targetUserId', showChatModal.targetUserId);
      if (showChatModal.workspaceId) params.append('workspaceId', showChatModal.workspaceId);
      url += `?${params.toString()}`;
      
      const response = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) setMessages(await response.json());
    } catch (err) { console.error(err); }
  };

  const handleSendMessage = async () => {
    if (!newMessage.trim() || !showChatModal) return;
    try {
      const payload: any = { content: newMessage };
      if (showChatModal.targetUserId) payload.targetUserId = showChatModal.targetUserId;
      if (showChatModal.workspaceId) payload.workspaceId = showChatModal.workspaceId;

      const response = await fetch(`${API_BASE_URL}/messages`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (response.ok) { setNewMessage(''); fetchMessages(); }
    } catch (err) { console.error(err); }
  };

  useEffect(() => {
    if (showChatModal) {
      fetchMessages();
      const interval = setInterval(fetchMessages, 3000);
      return () => clearInterval(interval);
    }
  }, [showChatModal]);

  useEffect(() => {
    if (chatEndRef.current) chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => { fetchWorkspaces(); }, [token]);

  const handleCreateTeam = async () => {
    if (!newTeamName.trim()) return;
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newTeamName })
      });
      if (response.ok) { 
        setShowCreateModal(false); 
        setNewTeamName(''); 
        fetchWorkspaces(); 
        // @ts-ignore
        if (window._showToast) window._showToast(t('board_switched'), 'success');
      } else {
        // @ts-ignore
        if (window._showToast) window._showToast(t('error'), 'error');
      }
    } catch (err) { 
      console.error(err); 
      // @ts-ignore
      if (window._showToast) window._showToast(t('error'), 'error');
    }
  };

  const handleDeleteTeam = async (workspaceId: string, force: boolean = false) => {
    if (!force && !await showCustomConfirm(t('confirm_delete_team'))) return;
    try {
      const url = `${API_BASE_URL}/workspaces/${workspaceId}${force ? '?force=true' : ''}`;
      const response = await fetch(url, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) fetchWorkspaces();
      else if (response.status === 409) {
        await response.json();
        if (await showCustomConfirm(t('workspace_has_tasks_warning'))) handleDeleteTeam(workspaceId, true);
      }
    } catch (err) { console.error(err); }
  };

  const handleAddMember = async (workspaceId: string) => {
    if (!newMemberId.trim()) return;
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces/${workspaceId}/members`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: newMemberId, role: 'Member' })
      });
      if (response.ok) { fetchWorkspaces(); setShowAddMemberModal(null); setNewMemberId(''); }
    } catch (err) { console.error(err); }
  };

  const handleRemoveMember = async (workspaceId: string, userId: string) => {
    if (!await showCustomConfirm(t('confirm_remove_member'))) return;
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces/${workspaceId}/members/${userId}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) fetchWorkspaces();
    } catch (err) { console.error(err); }
  };

  const handleCopyInvite = async (inviteCode: string) => {
    const inviteUrl = `${window.location.origin}${window.location.pathname}?invite=${inviteCode}`;
    navigator.clipboard.writeText(inviteUrl);
    await showCustomAlert(t('invite_copied'));
  };

  const handleUpdateBoardColor = async (boardId: string, color: string) => {
    setWorkspaces(prev => prev.map(ws => ({ ...ws, boards: ws.boards?.map(b => b.id === boardId ? { ...b, color } : b) })));
    try {
      const response = await fetch(`${API_BASE_URL}/boards/${boardId}`, {
        method: 'PATCH', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ color })
      });
      if (response.ok && onBoardColorChange) onBoardColorChange(color, boardId);
    } catch (err) { console.error(err); fetchWorkspaces(); }
  };

  const fetchTrash = async (boardId: string) => {
    setLoadingTrash(true);
    try {
      const response = await fetch(`${API_BASE_URL}/boards/${boardId}/trash`, { headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) setTrashData(await response.json());
    } catch (err) { console.error(err); }
    finally { setLoadingTrash(false); }
  };

  const fetchArchive = async (boardId: string) => {
    setLoadingArchive(true);
    try {
      const response = await fetch(`${API_BASE_URL}/boards/${boardId}/archive`, { headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) {
        const data = await response.json();
        setArchiveData(Array.isArray(data) ? data : data.tasks);
      }
    } catch (err) { console.error(err); }
    finally { setLoadingArchive(false); }
  };

  const handleRestoreTask = async (taskId: string, boardId: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/tasks/${taskId}/restore`, { method: 'POST', headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) { fetchTrash(boardId); if (window.location.reload) window.location.reload(); }
    } catch (err) { console.error(err); }
  };

  const handlePermanentDeleteTask = async (taskId: string, boardId: string) => {
    if (!await showCustomConfirm(t('confirm_permanent_delete'))) return;
    try {
      const response = await fetch(`${API_BASE_URL}/tasks/${taskId}/permanent`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) fetchTrash(boardId);
    } catch (err) { console.error(err); }
  };

  const handleUnarchiveTask = async (taskId: string, boardId: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/tasks/${taskId}/unarchive`, { method: 'POST', headers: { 'Authorization': `Bearer ${token}` } });
      if (response.ok) { fetchArchive(boardId); if (window.location.reload) window.location.reload(); }
    } catch (err) { console.error(err); }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (ev) => { try { setTrelloFile(JSON.parse(ev.target?.result as string)); } catch (err) { await showCustomAlert(t('invalid_json')); } };
      reader.readAsText(file);
    }
  };

  const handleStartImport = async (workspaceId: string) => {
    if (!trelloFile) return;
    setImporting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/workspaces/${workspaceId}/import/trello`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ trelloData: trelloFile, config: importConfig })
      });
      if (response.ok) { setShowImportModal(null); setTrelloFile(null); fetchWorkspaces(); if (window.location.reload) window.location.reload(); }
    } catch (err) { console.error(err); }
    finally { setImporting(false); }
  };

  if (loading) return <div className="p-8 space-y-6">{[1, 2, 3].map(i => <div key={i} className="h-48 skeleton rounded-[28px] shadow-sm" />)}</div>;

  return (
    <div className="p-6 sm:p-10 space-y-10 pb-40 animate-in fade-in duration-700">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="p-4 bg-brand-accent/10 rounded-[22px] text-brand-accent shadow-brand-sm border border-brand-accent/10">
            <Users size={28} />
          </div>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-brand-text uppercase">{t('team_management')}</h2>
            <p className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-[0.2em] mt-1">{workspaces.length} {t('workspaces')}</p>
          </div>
        </div>
        <div className="flex gap-3">
          <button 
            onClick={() => setIsEditingBio(!isEditingBio)} 
            className={cn(
              "flex-1 sm:flex-none px-6 h-14 rounded-[20px] flex items-center justify-center gap-3 transition-all active:scale-95 shadow-brand-sm border font-medium uppercase text-[10px] tracking-widest", 
              isEditingBio ? "bg-brand-accent text-white border-transparent shadow-brand" : "bg-surface text-brand-muted border-brand-border/50 hover:border-brand-accent/30"
            )}
          >
            <UserIcon size={18} />
            <span>{t('my_profile')}</span>
          </button>
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="px-6 h-14 bg-brand-accent text-white rounded-[20px] shadow-brand flex items-center justify-center gap-3 active:scale-95 transition-all ring-4 ring-brand-accent/10 font-medium uppercase text-[10px] tracking-widest"
          >
            <Plus size={20} strokeWidth={3} />
            <span>{t('create')}</span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {isEditingBio && (
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="overflow-hidden">
            <div className="p-8 bg-surface2/30 rounded-[32px] border-2 border-dashed border-brand-border/60 shadow-inner space-y-6">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-brand-accent/10 flex items-center justify-center text-brand-accent">
                  <Info size={14} />
                </div>
                <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand-text">{t('about_me')}</h3>
              </div>
              <textarea 
                value={myBio} 
                onChange={(e) => setMyBio(e.target.value)} 
                className="w-full h-32 bg-surface rounded-2xl p-6 text-brand-text text-[15px] focus:ring-2 focus:ring-brand-accent/20 outline-none transition-all resize-none shadow-sm border border-brand-border/40 font-medium" 
                placeholder={t('bio_placeholder')} 
              />
              <div className="flex justify-end">
                <button onClick={handleUpdateBio} className="px-10 py-4 bg-brand-accent text-white rounded-xl font-bold uppercase tracking-widest text-[10px] shadow-brand active:scale-95 transition-all">{t('save_profile')}</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
        {workspaces.map(ws => (
          <motion.div layout key={ws.id} className="bg-surface rounded-[40px] border border-brand-border shadow-brand-md overflow-hidden hover:shadow-brand-lg transition-all border-brand-border/60 flex flex-col group relative">
            <div className="p-8 border-b border-brand-border/50 bg-gradient-to-br from-brand-accent/[0.03] to-transparent">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center gap-3">
                    <div className="w-2.5 h-2.5 rounded-full bg-brand-accent animate-pulse" />
                    <h3 className="font-semibold text-2xl text-brand-text tracking-tight truncate uppercase">{ws.name}</h3>
                  </div>
                  <div className="flex items-center gap-4 ml-5">
                    <span className="text-[10px] text-brand-muted/60 uppercase tracking-[0.2em] font-bold flex items-center gap-1.5">
                      <Users size={12} /> {ws.members.length} {t('members')}
                    </span>
                    <span className="text-[10px] text-brand-muted/60 uppercase tracking-[0.2em] font-bold flex items-center gap-1.5">
                      <Layout size={12} /> {ws.boards?.length || 0} {t('boards')}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => setShowChatModal({ workspaceId: ws.id })} className="w-11 h-11 rounded-[14px] bg-surface border border-brand-border/60 text-brand-muted hover:text-brand-accent hover:border-brand-accent/40 flex items-center justify-center transition-all shadow-sm active:scale-90" title={t('team_chat')}><MessageSquare size={18} /></button>
                  <button onClick={() => setShowLabelModal(ws.id)} className="w-11 h-11 rounded-[14px] bg-surface border border-brand-border/60 text-brand-muted hover:text-brand-accent hover:border-brand-accent/40 flex items-center justify-center transition-all shadow-sm active:scale-90" title={t('labels')}><Tag size={18} /></button>
                  <button onClick={() => handleCopyInvite(ws.inviteCode!)} className="w-11 h-11 rounded-[14px] bg-surface border border-brand-border/60 text-brand-muted hover:text-brand-accent hover:border-brand-accent/40 flex items-center justify-center transition-all shadow-sm active:scale-90" title={t('copy_invite')}><Link size={18} /></button>
                  {ws.members.length === 1 && <button onClick={() => handleDeleteTeam(ws.id)} className="w-11 h-11 rounded-[14px] bg-brand-danger/5 text-brand-danger border border-brand-danger/10 flex items-center justify-center hover:bg-brand-danger/10 transition-all shadow-sm active:scale-90" title={t('delete')}><Trash2 size={18} /></button>}
                </div>
              </div>
            </div>

            <div className="px-8 py-8 bg-surface2/10 border-b border-brand-border/40">
              <div className="flex items-center gap-2 mb-6">
                <Layout size={14} className="text-brand-accent" />
                <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] text-brand-muted/80">{t('active_boards')}</h4>
              </div>
              <div className="space-y-4">
                {ws.boards?.map(board => (
                  <div key={board.id} className="p-5 bg-surface rounded-[24px] border border-brand-border/60 shadow-sm space-y-5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-full shadow-brand-sm" style={{ backgroundColor: board.color }} />
                        <span className="text-sm font-semibold text-brand-text uppercase tracking-tight">{board.name}</span>
                      </div>
                      <div className="relative">
                        <button onClick={() => setShowColorPicker(showColorPicker === board.id ? null : board.id)} className="flex items-center gap-2.5 px-3.5 py-2 bg-surface2/40 border border-brand-border/60 rounded-xl hover:border-brand-accent/40 transition-all active:scale-95">
                          <div className="w-3.5 h-3.5 rounded-full shadow-inner ring-2 ring-white/10" style={{ backgroundColor: board.color || '#2563EB' }} />
                          <ChevronDown size={12} className={cn("text-brand-muted/60 transition-transform", showColorPicker === board.id && "rotate-180 text-brand-accent")} />
                        </button>
                        <AnimatePresence>{showColorPicker === board.id && (<><div className="fixed inset-0 z-[150]" onClick={() => setShowColorPicker(null)} /><motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="absolute right-0 top-full mt-3 p-4 bg-surface border border-brand-border/60 rounded-[24px] shadow-brand-2xl z-[160] w-[240px] backdrop-blur-xl border border-brand-border/30"><div className="grid grid-cols-4 gap-2.5">{['#2563EB', '#16A34A', '#DC2626', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#65A30D', '#EA580C', '#9333EA', '#0D9488', '#475569'].map(c => (<button key={c} onClick={() => { handleUpdateBoardColor(board.id, c); setShowColorPicker(null); }} className={cn("w-10 h-10 rounded-[12px] border-2 transition-all hover:scale-110 shadow-sm", (board.color || '').toLowerCase() === c.toLowerCase() ? "border-brand-text ring-4 ring-brand-text/10" : "border-transparent")} style={{ backgroundColor: c }} />))}</div></motion.div></>)}</AnimatePresence>
                      </div>
                    </div>
                    <div className="flex gap-2.5">
                      <button 
                        onClick={() => onBoardSwitch?.(board.id, ws.id)}
                        className={cn(
                          "flex-[2.5] h-11 rounded-xl text-[9px] font-bold uppercase tracking-widest flex items-center justify-center gap-2 transition-all shadow-sm active:scale-95 border",
                          board.id === localStorage.getItem('boardId')
                            ? "bg-brand-accent text-white border-transparent shadow-brand"
                            : "bg-surface border-brand-border/60 text-brand-muted hover:border-brand-accent/30"
                        )}
                      >
                        <Layout size={14} /> {board.id === localStorage.getItem('boardId') ? t('active') : t('switch')}
                      </button>
                      <button onClick={() => { setShowTrashModal(board.id); fetchTrash(board.id); }} className="flex-1 h-11 bg-surface border border-brand-border/60 rounded-xl text-[9px] font-bold uppercase tracking-widest text-brand-muted/80 flex items-center justify-center transition-all hover:bg-brand-danger/5 hover:text-brand-danger hover:border-brand-danger/30 shadow-sm active:scale-95" title={t('trash')}><Trash size={14} /></button>
                      <button onClick={() => { setShowArchiveModal(board.id); fetchArchive(board.id); }} className="flex-1 h-11 bg-surface border border-brand-border/60 rounded-xl text-[9px] font-bold uppercase tracking-widest text-brand-muted/80 flex items-center justify-center transition-all hover:bg-brand-accent/5 hover:text-brand-accent hover:border-brand-accent/30 shadow-sm active:scale-95" title={t('archive')}><Archive size={14} /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex-1">
              <div className="px-8 py-6 border-b border-brand-border/30 bg-surface2/5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users size={14} className="text-brand-accent" />
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] text-brand-muted/80">{t('team_members')}</h4>
                </div>
                <button onClick={() => setShowAddMemberModal(ws.id)} className="h-9 px-4 bg-brand-accent text-white rounded-xl font-bold text-[9px] uppercase tracking-widest shadow-brand active:scale-95 transition-all flex items-center gap-2"><Plus size={14} strokeWidth={3} /> {t('add')}</button>
              </div>
              <div className="divide-y divide-brand-border/20 max-h-[320px] overflow-y-auto custom-scrollbar">
                {ws.members.map(m => (
                  <div key={m.userId} className="px-8 py-5 flex items-center justify-between group/member hover:bg-brand-accent/[0.02] transition-colors">
                    <div onClick={() => fetchUserInfo(m.userId)} className="flex items-center gap-4 cursor-pointer flex-1 min-w-0">
                      <div className="w-11 h-11 rounded-[16px] bg-brand-accent/5 border border-brand-accent/10 flex items-center justify-center text-brand-accent font-bold text-xs shadow-sm group-hover/member:scale-105 transition-transform shrink-0">{(m.user.firstName || m.user.username || '?').charAt(0).toUpperCase()}</div>
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-semibold text-sm text-brand-text tracking-tight truncate">{m.user.firstName || m.user.username || m.userId}</p>
                        <div className="flex items-center gap-2">
                          <Shield size={10} className={cn(m.role === 'Owner' ? "text-brand-warning" : "text-brand-muted/40")} />
                          <span className="text-[9px] text-brand-muted/60 uppercase tracking-widest font-bold">{t(`role_${m.role.toLowerCase()}`)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 opacity-100 sm:opacity-0 sm:group-hover/member:opacity-100 transition-all sm:translate-x-2 sm:group-hover:translate-x-0 shrink-0 ml-2 sm:ml-4">
                      <button onClick={() => setShowChatModal({ targetUserId: m.userId })} className="w-9 h-9 rounded-xl bg-surface border border-brand-border/60 text-brand-muted/60 hover:text-brand-accent hover:border-brand-accent/40 transition-all flex items-center justify-center shadow-sm active:scale-90"><MessageSquare size={16} /></button>
                      {m.role !== 'Owner' && <button onClick={() => handleRemoveMember(ws.id, m.userId)} className="w-9 h-9 rounded-xl bg-surface border border-brand-border/60 text-brand-muted/60 hover:text-brand-danger hover:border-brand-danger/40 transition-all flex items-center justify-center shadow-sm active:scale-90"><Trash2 size={16} /></button>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        ))}
      </div>

      <Modal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} title={t('create_team')} icon={Briefcase} footer={<div className="flex gap-4"><button onClick={() => setShowCreateModal(false)} className="flex-1 py-4 border-2 border-brand-border/50 rounded-2xl font-medium uppercase text-[10px] tracking-[0.2em] text-brand-muted hover:bg-surface2 transition-all active:scale-95">{t('cancel')}</button><button onClick={handleCreateTeam} className="flex-1 py-4 bg-brand-accent text-white rounded-2xl font-medium uppercase text-[10px] tracking-[0.2em] shadow-brand active:scale-95 transition-all ring-4 ring-brand-accent/10">{t('create')}</button></div>}>
        <div className="space-y-3">
          <label className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-widest ml-1">{t('team_name')}</label>
          <input autoFocus value={newTeamName} onChange={(e) => setNewTeamName(e.target.value)} className="w-full bg-surface2 border-2 border-brand-border/50 rounded-2xl px-6 py-4 text-brand-text font-normal outline-none focus:border-brand-accent/40 shadow-inner transition-all" placeholder={t('team_name_placeholder')} />
        </div>
      </Modal>

      <Modal isOpen={!!showAddMemberModal} onClose={() => setShowAddMemberModal(null)} title={t('add_member')} icon={UserPlus} footer={<div className="flex gap-4"><button onClick={() => setShowAddMemberModal(null)} className="flex-1 py-4 border-2 border-brand-border/50 rounded-2xl font-medium uppercase text-[10px] tracking-[0.2em] text-brand-muted hover:bg-surface2 transition-all active:scale-95">{t('cancel')}</button><button onClick={() => handleAddMember(showAddMemberModal!)} className="flex-1 py-4 bg-brand-accent text-white rounded-2xl font-medium uppercase text-[10px] tracking-[0.2em] shadow-brand active:scale-95 transition-all ring-4 ring-brand-accent/10">{t('add')}</button></div>}>
        <div className="space-y-4">
          <div className="space-y-2.5">
            <label className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-widest ml-1">{t('user_id')}</label>
            <input autoFocus type="number" value={newMemberId} onChange={(e) => setNewMemberId(e.target.value)} className="w-full bg-surface2 border-2 border-brand-border/50 rounded-2xl px-6 py-4 text-brand-text font-normal outline-none focus:border-brand-accent/40 shadow-inner transition-all" placeholder={t('user_id_placeholder')} />
          </div>
          <div className="bg-brand-accent/5 border border-brand-accent/10 rounded-2xl p-4 flex gap-3"><Info size={16} className="text-brand-accent shrink-0 mt-0.5" /><p className="text-[10px] text-brand-accent font-normal leading-relaxed">{t('user_id_hint')}</p></div>
        </div>
      </Modal>

      <Modal isOpen={showProfileModal} onClose={() => setShowProfileModal(false)} title={t('user_profile')} icon={UserIcon}>
        <div className="flex flex-col items-center gap-6 py-6 animate-in zoom-in-95 duration-500">
          <div className="w-24 h-24 rounded-[32px] bg-brand-accent/5 border-2 border-brand-accent/20 flex items-center justify-center text-brand-accent text-3xl font-medium uppercase shadow-brand-sm">{(selectedUser?.firstName || selectedUser?.username || '?').charAt(0)}</div>
          <div className="text-center space-y-1">
            <h3 className="text-xl font-medium text-brand-text uppercase tracking-tight">{selectedUser?.firstName || selectedUser?.username || 'User'}</h3>
            {selectedUser?.username && <p className="text-xs text-brand-accent font-normal tracking-widest">@{selectedUser.username}</p>}
          </div>
          <div className="w-full space-y-4 pt-4 border-t border-brand-border/40">
            <div className="flex items-center gap-2"><Info size={12} className="text-brand-muted" /><h4 className="text-[9px] font-medium uppercase tracking-widest text-brand-muted">{t('about_user')}</h4></div>
            <div className="bg-surface2/40 p-6 rounded-[24px] border border-brand-border/50 shadow-inner min-h-[120px]"><p className="text-[14px] text-brand-text leading-relaxed font-medium whitespace-pre-wrap">{selectedUser?.bio || t('no_bio_provided')}</p></div>
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!showLabelModal} onClose={() => setShowLabelModal(null)} title={t('labels_management')} icon={Tag}>
        <div className="space-y-6">
          <div className="space-y-3 p-4 bg-surface2/30 rounded-2xl border border-brand-border/50">
            <input value={newLabel.name} onChange={e => setNewLabel(prev => ({ ...prev, name: e.target.value }))} className="w-full bg-surface border border-brand-border/50 rounded-xl px-4 py-2.5 text-sm font-normal outline-none" placeholder={t('label_name_placeholder')} />
            <div className="flex gap-2">
              {['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4', '#6366F1'].map(c => (
                <button key={c} onClick={() => setNewLabel(prev => ({ ...prev, color: c }))} className={cn("w-8 h-8 rounded-lg border-2 transition-all", newLabel.color === c ? "border-brand-text scale-110" : "border-transparent")} style={{ backgroundColor: c }} />
              ))}
            </div>
            <button onClick={() => handleCreateLabel(showLabelModal!)} className="w-full py-2.5 bg-brand-accent text-white rounded-xl font-medium uppercase text-[10px] tracking-widest shadow-sm">{t('add_label')}</button>
          </div>
          <div className="space-y-2">
            {(workspaceLabels[showLabelModal!] || []).map(l => (
              <div key={l.id} className="flex items-center justify-between p-3 bg-surface border border-brand-border/40 rounded-xl">
                <div className="flex items-center gap-3">
                  <div className="w-4 h-4 rounded-full" style={{ backgroundColor: l.color }} />
                  <span className="text-xs font-normal">{l.name}</span>
                </div>
                <button onClick={() => handleDeleteLabel(l.id, showLabelModal!)} className="text-brand-danger/60 hover:text-brand-danger transition-colors"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!showTrashModal} onClose={() => setShowTrashModal(null)} title={t('trash')} icon={Trash}>
        <div className="space-y-6">
          {loadingTrash ? <div className="py-12 flex justify-center"><Loader2 className="animate-spin text-brand-accent" /></div> : (
            <>
              {trashData.tasks.length === 0 && trashData.columns.length === 0 && <p className="text-center text-xs text-brand-muted py-8">{t('trash_empty')}</p>}
              {trashData.tasks.map(task => (
                <div key={task.id} className="p-4 bg-surface2/30 rounded-2xl flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1"><p className="text-xs font-normal truncate">{task.title}</p></div>
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => handleRestoreTask(task.id, showTrashModal!)} className="w-8 h-8 rounded-lg bg-brand-accent/10 text-brand-accent flex items-center justify-center hover:bg-brand-accent hover:text-white transition-all"><RefreshCw size={14} /></button>
                    <button onClick={() => handlePermanentDeleteTask(task.id, showTrashModal!)} className="w-8 h-8 rounded-lg bg-brand-danger/10 text-brand-danger flex items-center justify-center hover:bg-brand-danger hover:text-white transition-all"><Trash2 size={14} /></button>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </Modal>

      <Modal isOpen={!!showArchiveModal} onClose={() => setShowArchiveModal(null)} title={t('archive')} icon={Archive}>
        <div className="space-y-6">
          {loadingArchive ? <div className="py-12 flex justify-center"><Loader2 className="animate-spin text-brand-accent" /></div> : (
            <>
              {archiveData.length === 0 && <p className="text-center text-xs text-brand-muted py-8">{t('archive_empty')}</p>}
              {archiveData.map(task => (
                <div key={task.id} className="p-4 bg-surface2/30 rounded-2xl flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1"><p className="text-xs font-normal truncate">{task.title}</p></div>
                  <button onClick={() => handleUnarchiveTask(task.id, showArchiveModal!)} className="w-8 h-8 rounded-lg bg-brand-accent/10 text-brand-accent flex items-center justify-center hover:bg-brand-accent hover:text-white transition-all"><RefreshCw size={14} /></button>
                </div>
              ))}
            </>
          )}
        </div>
      </Modal>

      <Modal isOpen={!!showImportModal} onClose={() => setShowImportModal(null)} title={t('trello_import')} icon={Link} footer={<button onClick={() => handleStartImport(showImportModal!)} disabled={!trelloFile || importing} className="w-full py-4 bg-brand-accent text-white rounded-2xl font-medium uppercase text-[10px] tracking-widest shadow-brand disabled:opacity-50">{importing ? t('importing') : t('start_import')}</button>}>
        <div className="space-y-4">
          <input type="file" accept=".json" onChange={handleFileChange} className="w-full text-xs" />
          {trelloFile && <p className="text-[10px] text-brand-success font-normal">✓ {trelloFile.name || t('file_loaded')}</p>}
          <div className="space-y-2">
             <label className="flex items-center gap-3 cursor-pointer"><input type="checkbox" checked={importConfig.importComments} onChange={e => setImportConfig((prev:any) => ({...prev, importComments: e.target.checked}))} /> <span className="text-xs font-normal">{t('import_comments')}</span></label>
             <label className="flex items-center gap-3 cursor-pointer"><input type="checkbox" checked={importConfig.importArchived} onChange={e => setImportConfig((prev:any) => ({...prev, importArchived: e.target.checked}))} /> <span className="text-xs font-normal">{t('import_archived')}</span></label>
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!showChatModal} onClose={() => setShowChatModal(null)} title={showChatModal?.workspaceId ? t('team_chat') : t('direct_chat')} icon={MessageSquare} footer={<div className="relative"><textarea value={newMessage} onChange={e => setNewMessage(e.target.value)} onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSendMessage())} placeholder={t('type_message_placeholder')} className="w-full bg-surface border border-brand-border/50 rounded-2xl p-4 pr-14 text-sm resize-none h-20 outline-none focus:border-brand-accent" /><button onClick={handleSendMessage} className="absolute right-3 bottom-3 w-10 h-10 bg-brand-accent text-white rounded-xl flex items-center justify-center shadow-brand active:scale-90 transition-all"><Send size={18} /></button></div>}>
        <div className="flex flex-col gap-4 min-h-[300px]">
          {messages.length === 0 ? <div className="flex-1 flex flex-col items-center justify-center opacity-30 py-12"><MessageSquare size={48} /><p className="text-[10px] font-medium uppercase tracking-widest mt-4">{t('no_messages_yet')}</p></div> : (
            <div className="space-y-4">
              {messages.map(m => (
                <div key={m.id} className={cn("flex flex-col gap-1", m.senderId === user?.id?.toString() ? "items-end" : "items-start")}>
                  <div className="flex items-center gap-2 px-1">
                    <span className="text-[9px] font-medium uppercase tracking-widest opacity-40">{m.sender?.firstName || m.sender?.username}</span>
                  </div>
                  <div className={cn("max-w-[80%] p-3 rounded-2xl text-sm", m.senderId === user?.id?.toString() ? "bg-brand-accent text-white rounded-tr-none" : "bg-surface2/50 text-brand-text rounded-tl-none border border-brand-border/40")}>
                    {m.content}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default TeamManagement;
