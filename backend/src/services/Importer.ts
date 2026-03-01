import prisma from '../utils/prisma';

export interface ImportConfig {
  workspaceId: string;
  boardColor?: string;
  ownerUserId: bigint;
  uidRelation: Record<string, string>; // trello_username -> telegram_user_id
  importArchived: boolean;
  importComments: boolean;
}

export class TrelloImporter {
  private columnMap: Record<string, string> = {}; // trello list_id -> column.id
  private labelMap: Record<string, string> = {};  // trello label_id -> label.id

  constructor(private config: ImportConfig) {}

  async importFromJson(data: any) {
    const board = await this.createBoard(data);
    
    // 1. Create Labels
    if (data.labels) {
      await this.createLabels(data.labels, board.id);
    }

    // 2. Create Columns (Lists)
    if (data.lists) {
      await this.createColumns(data.lists, board.id);
    }

    // 3. Create Tasks (Cards)
    if (data.cards) {
      await this.createTasks(data.cards, board.id);
    }

    return board;
  }

  private async createBoard(data: any) {
    return await (prisma.board as any).create({
      data: {
        workspaceId: this.config.workspaceId,
        name: data.name,
        color: this.config.boardColor || '#2563EB',
        scope: 'workspace-scoped',
      }
    });
  }

  private async createLabels(labels: any[], boardId: string) {
    // Trello labels are workspace-scoped in our app but we can map them
    // Actually our labels are workspace-scoped. Trello labels are board-scoped.
    // For now we just create them if they don't exist or skip.
  }

  private async createColumns(lists: any[], boardId: string) {
    for (const list of lists) {
      if (!this.config.importArchived && list.closed) continue;
      
      const column = await (prisma.column as any).create({
        data: {
          boardId,
          name: list.name,
          position: Math.round(list.pos),
          isDone: list.name.toLowerCase().includes('done') || list.name.toLowerCase().includes('завершено')
        }
      });
      this.columnMap[list.id] = column.id;
    }
  }

  private async createTasks(cards: any[], boardId: string) {
    for (const card of cards) {
      if (!this.config.importArchived && card.closed) continue;
      
      const columnId = this.columnMap[card.idList];
      if (!columnId) continue;

      let assigneeUserId: bigint | null = null;
      if (card.idMembers && card.idMembers.length > 0) {
        // Simple mapping: first member
        const trelloMemberId = card.idMembers[0];
        const tgUserId = this.config.uidRelation[trelloMemberId];
        if (tgUserId) {
          assigneeUserId = BigInt(tgUserId);
        }
      }

      const task = await (prisma.task as any).create({
        data: {
          workspaceId: this.config.workspaceId,
          boardId,
          columnId,
          title: card.name,
          description: this.formatDescription(card),
          dueAt: card.due ? new Date(card.due) : null,
          assigneeUserId,
          priority: 4, // Default
          isArchived: card.closed || false
        }
      });

      // Handle Checklists as real subtasks
      if (card.checklists && card.checklists.length > 0) {
        for (const cl of card.checklists) {
          for (let i = 0; i < cl.checkItems.length; i++) {
            const item = cl.checkItems[i];
            await (prisma as any).subtask.create({
              data: {
                taskId: task.id,
                title: cl.checkItems.length > 1 ? `${cl.name}: ${item.name}` : item.name,
                isDone: item.state === 'complete',
                position: i
              }
            });
          }
        }
      }

      // Import comments if requested
      if (this.config.importComments && card.badges?.comments > 0) {
        // Trello JSON export usually has actions for comments
        // This requires parsing data.actions
      }
    }
  }

  private formatDescription(card: any): string {
    let desc = card.desc || '';
    
    // Handle Checklists (convert to markdown)
    if (card.checklists && card.checklists.length > 0) {
      desc += '\n\n### Checklists\n';
      for (const cl of card.checklists) {
        desc += `\n**${cl.name}**\n`;
        for (const item of cl.checkItems) {
          desc += `- [${item.state === 'complete' ? 'x' : ' '}] ${item.name}\n`;
        }
      }
    }

    // Handle Attachments
    if (card.attachments && card.attachments.length > 0) {
      desc += '\n\n### Attachments\n';
      desc += '| Name | URL |\n| --- | --- |\n';
      for (const att of card.attachments) {
        desc += `| ${att.name} | [Link](${att.url}) |\n`;
      }
    }

    return desc;
  }
}
