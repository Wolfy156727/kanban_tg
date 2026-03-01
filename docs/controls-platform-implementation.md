# UI Action & Button Control Implementation Guide

This document describes the standardized implementation of UI actions and buttons for projects using React, TypeScript, and Tailwind CSS, optimized for both Desktop and Mobile experiences (Telegram Mini App context).

---

## 1) Desktop Version — Technological Implementation

### A. Action Model (Actions/Commands)
- **Action Registry**: A centralized registry defining all possible user actions. Each action has:
  - `id`: Unique identifier (e.g., `task.create`).
  - `label`: Localized string or key.
  - `icon`: Reference to a Lucide icon.
  - `shortcut`: Keyboard combination (e.g., `Ctrl+N`).
  - `enabled`/`visible`: Dynamic states based on application context.
- **Business Logic Layer**: Action handlers are separate from UI components. Handlers are pure functions or hooks (use-cases) called by the action system.
- **Button States**: Managed through CSS classes and React state: `default`, `hover`, `active`, `disabled`, `loading`, `toggled`.
- **Error Strategy**: Integration with a global toast/notification system on handler failure.

### B. Input Handling
- **Mouse**: Standard click, double-click (for editing), right-click (context menus via native or custom UI).
- **Keyboard**:
  - **Global Shortcuts**: `window.addEventListener('keydown')` with priority management.
  - **Focus Management**: Controlled `Tab` order and visual focus rings.
  - **ESC Behavior**: Standard for closing modals or canceling inputs.
- **Accessibility**: 
  - `aria-label`, `role="button"`, `aria-busy`.
  - Visible focus rings for keyboard users.
- **Safety**: Built-in `debounce` or `loading` states to prevent double submissions.

### C. UI Components
- **Unified Button API**:
  ```tsx
  <ActionButton actionId="task.create" variant="primary" size="md" />
  ```
- **Action Toolbar**: Renders a list of buttons based on the registry's configuration for the current context.

---

## 2) Mobile Version — Technological Implementation

### A. Mobile-Specific Actions
- **Platform Capability Checks**: Disabling desktop-only actions (like "Print") or showing mobile-only ones (like "Share").
- **Haptic Feedback**: Triggering `impactOccurred` or `selectionChanged` on action execution.

### B. Gestures & Touch
- **Touch Targets**: Minimum 44x44px for accessibility.
- **Long-press**: Triggers overflow menus or secondary actions.
- **Feedback**: Immediate visual change (active state) and haptic feedback.
- **Safe Areas**: Padding for notches and bottom navigation bars.

### C. Layout Patterns
- **Bottom Action Bar**: Primary actions docked at the bottom for easy thumb access.
- **FAB (Floating Action Button)**: For the most important action (e.g., "Add Task").
- **Overflow Menu**: Using a bottom sheet instead of a standard context menu.

---

## 3) Reference Implementation Checklist

1. **Setup Registry**: Define action types and IDs in `shared/actions/ActionRegistry.ts`.
2. **Context Provider**: Wrap app with `ActionProvider` to manage global action states.
3. **Hook Usage**: Use `useAction(id)` in components to get state and execute functions.
4. **Button Component**: Use `<ActionControl />` for all buttons to ensure consistency.
5. **Shortcuts**: Register global shortcuts in the `ShortcutManager`.
6. **Haptics**: Ensure `useAction` includes platform-specific haptics for mobile.
7. **Accessibility**: Verify `aria` tags are present in the final HTML.
8. **Tests**: Add unit tests for registry logic and integration tests for button clicks.

---

## Desktop-специфичные расширения (Shortcuts)
- **Shortcut Registry**: В `ActionRegistry.ts` уже есть поле `shortcut`.
- **Global Listener**: В `ActionProvider.tsx` можно добавить эффект, который слушает нажатия клавиш и ищет соответствующий `actionId` в реестре, вызывая `executeAction(id)`.
- **Keyboard Prioritization**: Система позволяет перехватывать нажатия (например, `Esc`) в модальных окнах, блокируя глобальные экшены.

## Mobile-специфичные расширения (Gestures & Haptics)
- **Haptic Feedback**: В `useAction` рекомендуется встроить вызовы `HapticFeedback.impactOccurred('medium')` при выполнении экшена.
- **Long-press Context Menu**: Для `ActionControl` на мобильных устройствах можно реализовать обработчик `onContextMenu`, который вместо стандартного меню открывает Bottom Sheet со списком доступных (related) действий.
- **Swipe-to-Action**: Паттерн, часто используемый в мобильных списках (например, свайп влево для удаления), где обработчик свайпа вызывает `executeAction('task.delete')`.

---

## Reference Implementation Summary
... (остальное без изменений)

The reference implementation is located in `frontend/src/shared/`:
1. `shared/actions/types.ts`: Core interfaces for actions and their states.
2. `shared/actions/ActionRegistry.ts`: Static configuration for all application actions (labels, icons, shortcuts).
3. `shared/actions/ActionProvider.tsx`: Global context for registering handlers and managing action states (loading, enabled).
4. `shared/actions/useAction.ts`: Hook for components to interact with the action system.
5. `shared/components/ActionControl.tsx`: A highly customizable button component that connects to the action system.

---

## Чеклист интеграции в другой проект (1–10 шагов)

1. **Копирование модуля**: Скопируйте папку `src/shared` в ваш новый проект.
2. **Настройка типов**: Обновите `ActionId` в `shared/actions/types.ts` под ваши бизнес-задачи.
3. **Регистрация действий**: В `shared/actions/ActionRegistry.ts` пропишите метаданные (иконки, ключи перевода) для всех кнопок.
4. **Оборачивание в Provider**: В корневом файле (например, `App.tsx`) оберните приложение в `<ActionProvider>`.
5. **Реализация обработчиков**: В компонентах (или кастомных хуках) вызовите `useAction(actionId, handler)`, чтобы привязать логику к кнопке.
6. **Размещение кнопок**: Используйте `<ActionControl id={actionId} />` в UI вместо стандартных `button`.
7. **Настройка стилей**: Отредактируйте `ActionControl.tsx`, чтобы привести стили вариантов (primary, danger и т.д.) в соответствие с вашим дизайном.
8. **Добавление хоткеев (Desktop)**: (Опционально) Добавьте глобальный слушатель в `ActionProvider.tsx`, который будет вызывать `executeAction` по `shortcut` из реестра.
9. **Обработка Haptics (Mobile)**: (Опционально) В `useAction.ts` вставьте вызовы API (например, `Telegram.WebApp.HapticFeedback`) в метод `run`.
10. **Тестирование**: Напишите тест, проверяющий, что при `loading: true` кнопка становится `disabled` и показывает лоадер.
