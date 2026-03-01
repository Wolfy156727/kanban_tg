import type { ActionId, Action } from './types';
import { Plus, Trash2, Pencil, Layout, RefreshCw, UserPlus } from 'lucide-react';

export const actionRegistry: Record<ActionId, Action> = {
  'task.create': {
    id: 'task.create',
    label: 'new_task',
    icon: Plus,
    shortcut: 'Ctrl+N',
    variant: 'primary'
  },
  'task.delete': {
    id: 'task.delete',
    label: 'delete_task',
    icon: Trash2,
    variant: 'danger'
  },
  'task.edit': {
    id: 'task.edit',
    label: 'edit_task',
    icon: Pencil,
    variant: 'secondary'
  },
  'column.add': {
    id: 'column.add',
    label: 'add_column',
    icon: Layout,
    shortcut: 'Alt+C',
    variant: 'primary'
  },
  'board.refresh': {
    id: 'board.refresh',
    label: 'refresh',
    icon: RefreshCw,
    shortcut: 'Ctrl+R'
  },
  'workspace.invite': {
    id: 'workspace.invite',
    label: 'invite_members',
    icon: UserPlus,
    variant: 'secondary'
  }
};
