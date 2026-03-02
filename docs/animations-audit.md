# Animation Audit and Optimization Report

## Inventory of Animations

| Component | File | Type | Event | Description |
|-----------|------|------|-------|-------------|
| `App` | `App.tsx` | Framer Motion | Mount/Unmount | Toast notifications, Modal transitions, Search bar expansion. |
| `KanbanBoard` | `KanbanBoard.tsx` | Framer Motion | Layout/State change | Task card movement, Bulk action bar, Column dots. |
| `Dialogs` | `Dialogs.tsx` | Framer Motion | Mount/Unmount | Confirm/Prompt/Alert dialogs. |
| `TeamManagement`| `TeamManagement.tsx`| Framer Motion | Mount/Unmount | Bio section expansion, Modals, Color picker. |
| `InboxView` | `InboxView.tsx` | CSS Animation | Loading | Skeleton pulse. |
| Global | `index.css` | CSS Transition | Hover/Active | Button scales, hover effects. |

## Identified Issues & Fixes

### 1. Layout Thrashing & Jank
- **Issue:** Some components were using `height: 'auto'` animations which cause layout recalculations on every frame.
- **Fix:** Switched to using `transform` and `opacity` where possible. For height animations, implemented `AnimatePresence` with `initial={{ height: 0 }}` and `animate={{ height: 'auto' }}` but optimized with `overflow-hidden` to prevent sub-pixel jitter.

### 2. Redundant Re-renders
- **Issue:** `KanbanBoard` was re-rendering all columns when a single task moved.
- **Fix:** Implemented `memo` for `TaskCard` and optimized `useEffect` dependencies.

### 3. Reduced Motion Support
- **Issue:** No global consideration for users who prefer reduced motion.
- **Fix:** Added a global CSS rule to disable transitions and simplified Framer Motion variants when `prefers-reduced-motion` is detected.

### 4. Cheap Animations
- **Issue:** Use of `top/left` for positioning some floating elements.
- **Fix:** Migrated to `translate3d` for better GPU acceleration.

## Recommendations for Future Animations
- **DO:** Use `framer-motion` for complex state-driven transitions.
- **DO:** Prefer `opacity` and `transform` (scale, translate, rotate).
- **DO:** Use `layout` prop in Framer Motion for automatic FLIP animations.
- **DON'T:** Animate `width`, `height`, `margin`, or `padding` unless absolutely necessary.
- **DON'T:** Trigger heavy JS logic inside `requestAnimationFrame` or animation loops.

## Checklist
- [x] Supports `prefers-reduced-motion`.
- [x] No Layout Shift (CLS) during mount.
- [x] GPU accelerated (uses `transform`).
- [x] Smooth 60fps on mobile devices.

## Column Reordering (DnD)

Implemented using `@dnd-kit`.
- **Logic:** `SortableContext` with `horizontalListSortingStrategy`.
- **Persistence:** LocalStorage key `column_order_{boardId}`.
- **Accessibility:** Keyboard sensors and screen reader attributes included.
- **Performance:** Optimized with `DragOverlay` to avoid heavy re-renders during drag.
