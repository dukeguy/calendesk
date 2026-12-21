"use client";

import { useRef, useState, PointerEvent as ReactPointerEvent } from "react";

/**
 * Drag-to-reorder for a list, driven by Pointer Events instead of the
 * browser's native HTML5 drag-and-drop (`draggable`/`onDragStart`/...) —
 * that API is mouse-only and simply never fires on a touch device (Android
 * or iOS Chrome/Safari), which is why dragging didn't work on a phone.
 * Pointer Events fire the same way for mouse, touch and pen, so one
 * implementation covers both desktop and mobile.
 *
 * Usage: call `onHandlePointerDown(e, item.id)` from a dedicated drag-handle
 * element's `onPointerDown` (not the whole row, so touch-scrolling the rest
 * of the page still works), give every row element to `setRowRef(item.id,
 * el)` via its `ref` prop (needed to measure where the pointer is relative
 * to other rows), and render from `previewOrder ?? items` so the list
 * visually reorders live as the pointer moves. `onReorder` is called once,
 * with the final order, when the pointer is released — the caller persists
 * it (and should otherwise leave `items` as the source of truth).
 *
 * `groupKey`, if given, keeps a dragged item within the group of items that
 * share its key (e.g. services may only reorder within their own category)
 * — a drag can't cross into a different group's rows.
 */
export function useDragReorder<T extends { id: string }>(
  items: T[],
  onReorder: (newOrder: T[], draggedId: string) => void,
  groupKey?: (item: T) => string
) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [previewOrder, setPreviewOrder] = useState<T[] | null>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());

  function setRowRef(id: string, el: HTMLElement | null) {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  }

  function onHandlePointerDown(e: ReactPointerEvent<HTMLElement>, id: string) {
    // Only the primary mouse button (touch/pen have no concept of this and
    // report button -1, which isn't 0, so guard with a direct 0 check).
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();

    const handle = e.currentTarget;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture can be refused in some environments — the gesture
      // still works via the listeners below, just without it.
    }

    let working = items;
    setDraggingId(id);
    setPreviewOrder(working);

    function handleMove(ev: PointerEvent) {
      working = computeNewOrder(working, id, ev.clientY, rowRefs.current, groupKey);
      setPreviewOrder(working);
    }

    function handleUp() {
      handle.removeEventListener("pointermove", handleMove);
      handle.removeEventListener("pointerup", handleUp);
      handle.removeEventListener("pointercancel", handleUp);
      setDraggingId(null);
      setPreviewOrder(null);

      const changed = working.length !== items.length || working.some((it, i) => it.id !== items[i]?.id);
      if (changed) onReorder(working, id);
    }

    handle.addEventListener("pointermove", handleMove);
    handle.addEventListener("pointerup", handleUp);
    handle.addEventListener("pointercancel", handleUp);
  }

  return { draggingId, previewOrder, onHandlePointerDown, setRowRef };
}

/** Where `draggedId` should land in `list` given the pointer's current Y
 * position, measured against every other (same-group) row's vertical
 * midpoint — the standard "insert before the first row whose midpoint is
 * below the pointer, else at the end" reorder-list algorithm. */
function computeNewOrder<T extends { id: string }>(
  list: T[],
  draggedId: string,
  pointerY: number,
  refs: Map<string, HTMLElement>,
  groupKey?: (item: T) => string
): T[] {
  const draggedIndex = list.findIndex((it) => it.id === draggedId);
  if (draggedIndex === -1) return list;
  const dragged = list[draggedIndex];
  const draggedGroup = groupKey?.(dragged);

  let targetIndex: number | null = null;
  for (let i = 0; i < list.length; i++) {
    if (groupKey && groupKey(list[i]) !== draggedGroup) continue;
    const el = refs.get(list[i].id);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (pointerY < rect.top + rect.height / 2) {
      targetIndex = i;
      break;
    }
  }
  if (targetIndex === null) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (!groupKey || groupKey(list[i]) === draggedGroup) {
        targetIndex = i;
        break;
      }
    }
  }
  if (targetIndex === null || targetIndex === draggedIndex) return list;

  const next = [...list];
  next.splice(draggedIndex, 1);
  const insertAt = targetIndex > draggedIndex ? targetIndex - 1 : targetIndex;
  next.splice(insertAt, 0, dragged);
  return next;
}
