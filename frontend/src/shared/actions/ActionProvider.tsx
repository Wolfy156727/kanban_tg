import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import type { ActionId, ActionContextType, ActionState } from './types';

const ActionContext = createContext<ActionContextType | null>(null);

export const ActionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [states, setStates] = useState<Record<ActionId, ActionState>>({} as any);
  const handlers = useRef<Record<ActionId, () => Promise<void> | void>>({} as any);

  const registerHandler = useCallback((id: ActionId, handler: () => Promise<void> | void) => {
    handlers.current[id] = handler;
  }, []);

  const unregisterHandler = useCallback((id: ActionId) => {
    delete handlers.current[id];
  }, []);

  const updateActionState = useCallback((id: ActionId, newState: Partial<ActionState>) => {
    setStates(prev => ({
      ...prev,
      [id]: { ...(prev[id] || { enabled: true, visible: true, loading: false }), ...newState }
    }));
  }, []);

  const getActionState = useCallback((id: ActionId): ActionState => {
    return states[id] || { enabled: true, visible: true, loading: false };
  }, [states]);

  const executeAction = useCallback(async (id: ActionId) => {
    const state = getActionState(id);
    if (!state.enabled || state.loading) return;

    const handler = handlers.current[id];
    if (handler) {
      updateActionState(id, { loading: true });
      try {
        await handler();
      } catch (err) {
        console.error(`Action failed: ${id}`, err);
        // Integrate with Toast/Error system here
      } finally {
        updateActionState(id, { loading: false });
      }
    } else {
      console.warn(`No handler registered for action: ${id}`);
    }
  }, [getActionState, updateActionState]);

  return (
    <ActionContext.Provider value={{ registerHandler, unregisterHandler, executeAction, getActionState, updateActionState }}>
      {children}
    </ActionContext.Provider>
  );
};

export const useActionContext = () => {
  const context = useContext(ActionContext);
  if (!context) throw new Error('useActionContext must be used within ActionProvider');
  return context;
};
