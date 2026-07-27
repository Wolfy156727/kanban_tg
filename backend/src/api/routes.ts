import { Router } from 'express';
import { TaskController } from './TaskController';
import { AuthController } from './AuthController';
import { WorkspaceController } from './WorkspaceController';
import { BoardController } from './BoardController';
import { PushController } from './PushController';
import { EventsController } from './EventsController';
import { VoiceController } from './VoiceController';
import { authMiddleware } from './middleware';
import { upload, voiceUpload } from './multer';
import { botWebhook } from '../botWebhook';

const router = Router();

// Public routes
router.post('/auth/login', AuthController.login);
router.get('/health', (req, res) => res.json({ status: 'ok', version: '1.0.2' }));
// SSE live board updates (auth via ?token= — EventSource can't set headers)
router.get('/events', EventsController.stream);
// Telegram webhook — PUBLIC (must be before authMiddleware); the handler is
// wired from index.ts and verifies the secret itself.
router.post('/bot/:secret', (req, res) => {
  if (botWebhook.handler) botWebhook.handler(req, res);
  else res.sendStatus(503);
});

// Protected routes
router.use(authMiddleware);

// Standalone (PWA) session bootstrap
router.get('/auth/me', AuthController.me);

// Web push notifications
router.get('/push/vapid-public-key', PushController.getVapidKey);
router.post('/push/subscribe', PushController.subscribe);
router.post('/push/unsubscribe', PushController.unsubscribe);

// Voice dictation from the mini app
router.post('/voice/tasks', voiceUpload.single('file'), VoiceController.createTaskFromVoice);

router.get('/tasks', TaskController.getTasks);
router.post('/tasks', TaskController.createTask);
router.patch('/tasks/:id', TaskController.updateTask);
router.delete('/tasks/:id', TaskController.deleteTask);
router.post('/tasks/:id/restore', TaskController.restoreTask);
router.delete('/tasks/:id/permanent', TaskController.permanentDeleteTask);
router.post('/tasks/:id/unarchive', TaskController.unarchiveTask);
router.get('/tasks/:id/timeline', TaskController.getTimeline);
router.get('/tasks/:id/comments', TaskController.getComments);
    router.post('/tasks/:id/comments', TaskController.addComment);
    
    // Label routes
    router.get('/workspaces/:workspaceId/labels', WorkspaceController.getLabels);
    router.post('/workspaces/:workspaceId/labels', WorkspaceController.createLabel);
    router.patch('/labels/:id', WorkspaceController.updateLabel);
    router.delete('/labels/:id', WorkspaceController.deleteLabel);
    router.post('/tasks/:id/labels', TaskController.assignLabel);
    router.delete('/tasks/:id/labels/:labelId', TaskController.unassignLabel);
    
    // Subtask routes
router.get('/tasks/:id/subtasks', TaskController.getSubtasks);
router.post('/tasks/:id/subtasks', TaskController.createSubtask);
router.patch('/subtasks/:id', TaskController.updateSubtask);
router.delete('/subtasks/:id', TaskController.deleteSubtask);

// Attachment routes
router.get('/tasks/:id/attachments', TaskController.getAttachments);
router.post('/tasks/:id/attachments', upload.single('file'), TaskController.addAttachment);
router.delete('/attachments/:id', TaskController.deleteAttachment);

// Board routes
router.get('/boards/:id', BoardController.getBoard);
router.patch('/boards/:id', BoardController.updateBoard);
router.get('/boards/:id/trash', BoardController.getTrash);
router.get('/boards/:id/archive', BoardController.getArchive);
router.post('/boards/:boardId/columns', BoardController.createColumn);
router.delete('/columns/:id', BoardController.deleteColumn);
router.post('/columns/:id/restore', BoardController.restoreColumn);
router.post('/workspaces/:workspaceId/import/trello', BoardController.importTrello);

// Workspace & Team routes
router.get('/workspaces', WorkspaceController.getMyWorkspaces);
router.post('/workspaces', WorkspaceController.createWorkspace);
    router.delete('/workspaces/:id', WorkspaceController.deleteWorkspace);
    router.get('/notifications', WorkspaceController.getMyNotifications);
    router.get('/users/:id', WorkspaceController.getUserInfo);
router.patch('/users/me', WorkspaceController.updateMyProfile);
router.get('/messages', WorkspaceController.getMessages);
router.post('/messages', WorkspaceController.sendMessage);
router.post('/workspaces/:id/invite', WorkspaceController.createInviteCode);
router.post('/workspaces/join', WorkspaceController.joinWorkspaceByInvite);
router.post('/workspaces/:workspaceId/members', WorkspaceController.addMember);
router.delete('/workspaces/:workspaceId/members/:userId', WorkspaceController.removeMember);

export default router;
