import prisma from '../utils/prisma';

export class WorkspaceService {
  static async getOrCreateWorkspaceForChat(chatId: bigint, ownerUserId: bigint, chatTitle?: string) {
    // 1. Check if chat is already bound to a workspace
    const chatBinding = await prisma.workspaceChat.findFirst({
      where: { chatId },
      include: { workspace: true }
    });

    if (chatBinding) {
      return chatBinding.workspace;
    }

    // 2. Ensure Chat entity exists
    await prisma.chat.upsert({
      where: { id: chatId },
      create: { id: chatId, title: chatTitle, type: 'group' },
      update: { title: chatTitle }
    });

    // 3. Ensure User entity exists for the owner
    await prisma.user.upsert({
      where: { id: ownerUserId },
      create: { id: ownerUserId, firstName: 'User' },
      update: {}
    });

    // 4. Create workspace (owner is always a member — guards rely on it)
    const workspace = await prisma.workspace.create({
      data: {
        name: chatTitle || `Workspace ${chatId}`,
        ownerUserId: ownerUserId,
        members: { create: { userId: ownerUserId, role: 'Owner' } },
      }
    });

    // 5. Create default board for this workspace
    const board = await prisma.board.create({
      data: {
        workspaceId: workspace.id,
        name: 'Главная доска',
        scope: 'chat',
        scopeChatId: chatId
      }
    });

    // 6. Create default columns
    await prisma.column.createMany({
      data: [
        // «Сегодня» и «Просрочено» — виртуальные колонки, доска строит их из
        // дат сама; физически задачи живут в «Запланировано» до завершения.
        { boardId: board.id, name: 'Запланировано', position: 1, isDone: false },
        { boardId: board.id, name: 'Завершено', position: 2, isDone: true },
      ]
    });

    // 7. Bind chat to workspace
    await prisma.workspaceChat.create({
      data: {
        workspaceId: workspace.id,
        chatId,
        primaryBoardId: board.id
      }
    });

    return workspace;
  }

  static async getOrCreatePersonalWorkspace(userId: bigint, firstName?: string) {
    // 1. Check if user already has a personal workspace
    const workspace = await prisma.workspace.findFirst({
      where: { ownerUserId: userId, name: { contains: 'Personal' } },
      include: { boards: { include: { columns: { orderBy: { position: 'asc' } } } } }
    });

    if (workspace) {
      return { workspace, board: workspace.boards[0] };
    }

    // 2. Ensure User exists
    const user = await prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, firstName: firstName || 'User' },
      update: { firstName: firstName }
    });

    // 3. Create workspace (owner is always a member — guards rely on it)
    const newWorkspace = await prisma.workspace.create({
      data: {
        name: `${firstName || 'Personal'}'s Workspace`,
        ownerUserId: userId,
        members: { create: { userId, role: 'Owner' } },
      }
    });

    // 4. Create default board
    const board = await prisma.board.create({
      data: {
        workspaceId: newWorkspace.id,
        name: 'My Board',
        scope: 'personal'
      }
    });

    // 5. Create default columns
    const columnData = [
      { boardId: board.id, name: 'Запланировано', position: 1, isDone: false },
      { boardId: board.id, name: 'Завершено', position: 2, isDone: true },
    ];

    const columns = [];
    for (const col of columnData) {
      columns.push(await prisma.column.create({ data: col }));
    }

    return { workspace: newWorkspace, board: { ...board, columns } };
  }

  static async getPrimaryBoardForChat(chatId: bigint) {
    const binding = await prisma.workspaceChat.findFirst({
      where: { chatId },
      include: { workspace: { include: { boards: true } } }
    });

    if (!binding) return null;

    if (binding.primaryBoardId) {
      return prisma.board.findUnique({
        where: { id: binding.primaryBoardId },
        include: { columns: { orderBy: { position: 'asc' } } }
      });
    }

    return binding.workspace.boards[0] || null;
  }
}
