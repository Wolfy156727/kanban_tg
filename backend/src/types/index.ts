export enum TaskPriority {
  P1 = 1,
  P2 = 2,
  P3 = 3,
  P4 = 4,
}

export enum TaskStatus {
  TODO = 'ToDo',
  IN_PROGRESS = 'In Progress',
  DONE = 'Done',
  ARCHIVED = 'Archived',
}

export enum WorkspaceRole {
  OWNER = 'Owner',
  ADMIN = 'Admin',
  MANAGER = 'Manager',
  MEMBER = 'Member',
  GUEST = 'Guest',
  AUDITOR = 'Auditor',
}

export enum PrivacyMode {
  P0 = 'P0',
  P1 = 'P1',
  P2 = 'P2',
}

export interface TaskCard {
  taskId: string;
  chatId: bigint;
  threadId?: number;
  botMessageId: number;
  state: 'active' | 'broken';
}

export interface WebhookUpdate {
  update_id: number;
  message?: any;
  callback_query?: any;
  inline_query?: any;
  chosen_inline_result?: any;
  my_chat_member?: any;
  chat_member?: any;
  edited_message?: any;
}
