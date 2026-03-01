import { useEffect, useCallback } from 'react';
import { useActionContext } from './ActionProvider';
import type { ActionId, ActionState } from './types';
import { actionRegistry } from './ActionRegistry';

export const useAction = (id: ActionId, handler?: () => Promise<void> | void) => {
  const { registerHandler, unregisterHandler, executeAction, getActionState } = useActionContext();
  const config = actionRegistry[id];

  useEffect(() => {
    if (handler) {
      registerHandler(id, handler);
      return () => unregisterHandler(id);
    }
  }, [id, handler, registerHandler, unregisterHandler]);

  const run = useCallback(() => executeAction(id), [id, executeAction]);
  const state: ActionState = getActionState(id);

  return {
    ...config,
    ...state,
    run
  };
};
