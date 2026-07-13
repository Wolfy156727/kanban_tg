import { EventEmitter } from 'events';

/**
 * In-process pub/sub for live board updates delivered over SSE.
 * Single-instance deployment, so no Redis needed: TaskService (and friends)
 * publish, /api/v1/events subscribers receive.
 */
const bus = new EventEmitter();
bus.setMaxListeners(500); // one listener per open board tab

export interface BoardEvent {
  type: string; // task.created / task.updated / task.deleted / column.changed …
  taskId?: string;
}

export const BoardEvents = {
  publish(boardId: string, event: BoardEvent) {
    bus.emit(`board:${boardId}`, event);
  },
  subscribe(boardId: string, handler: (e: BoardEvent) => void): () => void {
    const channel = `board:${boardId}`;
    bus.on(channel, handler);
    return () => bus.off(channel, handler);
  },
};
