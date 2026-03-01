import type { LucideIcon } from 'lucide-react';

export type ActionId = 
  | 'task.create' 
  | 'task.delete' 
  | 'task.edit' 
  | 'column.add' 
  | 'board.refresh'
  | 'workspace.invite';

export interface Action {
  id: ActionId;
  label: string; // Translation key
  icon?: LucideIcon;
  shortcut?: string; // e.g., 'Ctrl+N'
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  analyticsTag?: string;
}

export interface ActionState {
  enabled: boolean;
  visible: boolean;
  loading: boolean;
}

export interface ActionContextType {
  registerHandler: (id: ActionId, handler: () => Promise<void> | void) => void;
  unregisterHandler: (id: ActionId) => void;
  executeAction: (id: ActionId) => Promise<void>;
  getActionState: (id: ActionId) => ActionState;
  updateActionState: (id: ActionId, newState: Partial<ActionState>) => void;
}
