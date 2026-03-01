import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TaskDetails from '../components/TaskDetails';

// Mock i18next
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const mockTask = {
  id: 'task-1',
  title: 'Test Task',
  columnId: '1',
  priority: 2,
  dueAt: new Date().toISOString(),
  description: 'Test description',
  assignee: { firstName: 'John' },
};

const mockColumns = [
  { id: '1', name: 'ToDo' },
  { id: '2', name: 'InProgress' },
  { id: '3', name: 'Done' },
];

const mockMembers = [
  { id: 'u1', firstName: 'John' },
  { id: 'u2', firstName: 'Jane' },
];

const mockLabels = [
  { id: 'l1', name: 'Urgent', color: '#ff0000' },
  { id: 'l2', name: 'Feature', color: '#00ff00' },
];

describe('TaskDetails', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders task details correctly', () => {
    render(
      <TaskDetails 
        task={mockTask} 
        columns={mockColumns} 
        members={mockMembers}
        labels={mockLabels}
        breakpoint="wide" 
        onClose={vi.fn()} 
        onUpdate={vi.fn()} 
      />
    );

    expect(screen.getByText('Test Task')).toBeInTheDocument();
    expect(screen.getByText('ToDo')).toBeInTheDocument();
    expect(screen.getByText('InProgress')).toBeInTheDocument();
    expect(screen.getByText('P2')).toBeInTheDocument();
    expect(screen.getByText('John')).toBeInTheDocument();
    expect(screen.getByText('Test description')).toBeInTheDocument();
  });

  it('does NOT call onUpdate immediately when changing priority', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <TaskDetails 
        task={mockTask} 
        columns={mockColumns} 
        members={mockMembers}
        labels={mockLabels}
        breakpoint="wide" 
        onClose={vi.fn()} 
        onUpdate={onUpdate} 
      />
    );

    const p1Button = screen.getByText('P1');
    fireEvent.click(p1Button);

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('calls onUpdate and onClose when clicking "done" with changes', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <TaskDetails 
        task={mockTask} 
        columns={mockColumns} 
        members={mockMembers}
        labels={mockLabels}
        breakpoint="wide" 
        onClose={onClose} 
        onUpdate={onUpdate} 
      />
    );

    // Change priority locally
    const p1Button = screen.getByText('P1');
    fireEvent.click(p1Button);

    // Click "done"
    const doneButton = screen.getByText('done');
    fireEvent.click(doneButton);

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith({ priority: 1 });
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('calls onClose but NOT onUpdate when clicking "done" without changes', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <TaskDetails 
        task={mockTask} 
        columns={mockColumns} 
        members={mockMembers}
        labels={mockLabels}
        breakpoint="wide" 
        onClose={onClose} 
        onUpdate={onUpdate} 
      />
    );

    const doneButton = screen.getByText('done');
    fireEvent.click(doneButton);

    await waitFor(() => {
      expect(onUpdate).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('calls onDelete when clicking the trash icon', async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    // Mock confirm dialog
    window.confirm = vi.fn().mockReturnValue(true);

    render(
      <TaskDetails 
        task={mockTask} 
        columns={mockColumns} 
        members={mockMembers}
        labels={mockLabels}
        breakpoint="wide" 
        onClose={vi.fn()} 
        onUpdate={vi.fn()}
        onDelete={onDelete}
      />
    );

    const trashButton = screen.getByLabelText('delete-task');
    fireEvent.click(trashButton);

    expect(window.confirm).toHaveBeenCalled();
    expect(onDelete).toHaveBeenCalledWith(mockTask.id);
  });
});
