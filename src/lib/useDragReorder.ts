"use client";

import { useLayoutEffect, useRef, useState, PointerEvent as ReactPointerEvent } from "react";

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
 * el)` via its `ref` prop, and render from `previewOrder ?? items` so the
 * list visually reorders live as the pointer moves. Add a `dragging`-style
 * class when `draggingId === item.id` (see globals.css's
 * .service-drag-row/.staff-drag-row rules) — that CSS supplies the "picked
 * up" look (shadow, lighter background, no transition-lag) and a baseline
 * `transition: transform` that this hook relies on to make every other row
 * slide smoothly into its new slot instead of snapping there. `onReorder` is
 * called once, with the final order, when the pointer is released — the
 * caller persists it (and should otherwise leave `items` as the source of
 * truth).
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

  // Bookkeeping for the live drag visuals below — kept in refs so updating
  // it doesn't itself trigger a re-render; only reordering the list does.
  const prevRectsRef = useRef<Map<string, DOMRect> | null>(null);
  const draggedIdRef = useRef<string | null>(null);
  const grabOffsetRef = useRef(0); // pointer's distance from the row's top edge, at grab time
  const lastPointerYRef = useRef(0);

  // Every reorder re-render moves real DOM nodes around (React reconciles
  // the new array order by physically repositioning the keyed elements),
  // and when that happens inside a scrollable container — a modal's
  // scrollable body, say — browsers' built-in "scroll anchoring" can decide
  // the content above the viewport shifted and nudge that container's
  // scrollTop to compensate, which is what was yanking the view back up
  // after a drag. This records where the nearest scrollable ancestor (or
  // the window itself) was scrolled to right as the drag starts, and the
  // layout effect below pins it back there after every reorder-triggered
  // re-render, mid-drag and at the final drop alike.
  const scrollAnchorRef = useRef<{ container: HTMLElement | null; top: number } | null>(null);

  function setRowRef(id: string, el: HTMLElement | null) {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  }

  function snapshotRects(): Map<string, DOMRect> {
    const map = new Map<string, DOMRect>();
    rowRefs.current.forEach((el, id) => map.set(id, el.getBoundingClientRect()));
    return map;
  }

  // Walks up from the dragged row to find the nearest ancestor that's
  // actually scrolling its own content (e.g. a modal's `.modal-box`, which
  // has a fixed height and `overflow-y: auto`). Returns null to mean "the
  // row isn't inside a scrolling container — it's the window/page itself
  // that might scroll".
  function findScrollParent(el: HTMLElement | null): HTMLElement | null {
    let node = el?.parentElement ?? null;
    while (node && node !== document.body) {
      const style = window.getComputedStyle(node);
      if (
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        node.scrollHeight > node.clientHeight
      ) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  // Keeps the dragged row's on-screen position glued to the pointer, by
  // offsetting it from wherever it currently sits in the normal document
  // flow (which shifts every time the list reorders).
  function repositionDraggedRow(id: string, pointerY: number) {
    const el = rowRefs.current.get(id);
    if (!el) return;
    el.style.transform = ""; // clear first so the rect below is its natural flow position
    const rect = el.getBoundingClientRect();
    const dy = pointerY - grabOffsetRef.current - rect.top;
    el.style.transform = `translateY(${dy}px)`;
  }

  // Runs right after a reorder-triggered re-render lands in the DOM: makes
  // every row other than the dragged one slide from where it WAS to where
  // it now is (the "FLIP" technique — invert the jump with a transform,
  // then clear it so the row's own CSS transition animates it back to
  // rest), and re-settles the dragged row under the pointer now that its
  // natural flow position has shifted too.
  useLayoutEffect(() => {
    const draggedId = draggedIdRef.current;
    if (draggedId) {
      const prevRects = prevRectsRef.current;
      if (prevRects) {
        rowRefs.current.forEach((el, id) => {
          if (id === draggedId) return;
          const before = prevRects.get(id);
          if (!before) return;
          const after = el.getBoundingClientRect();
          const dy = before.top - after.top;
          if (Math.abs(dy) > 0.5) {
            el.style.transform = `translateY(${dy}px)`;
            el.getBoundingClientRect(); // force the browser to register that starting position
            requestAnimationFrame(() => {
              el.style.transform = "";
            });
          }
        });
      }

      repositionDraggedRow(draggedId, lastPointerYRef.current);
    }

    // Independent of the FLIP animation above, and still run on the final
    // commit (previewOrder -> null) where draggedId is already cleared:
    // pin the scroll container back to where it was when the drag began.
    const anchor = scrollAnchorRef.current;
    if (anchor) {
      if (anchor.container) anchor.container.scrollTop = anchor.top;
      else window.scrollTo(window.scrollX, anchor.top);
    }
  }, [previewOrder]);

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

    const rowEl = rowRefs.current.get(id);
    grabOffsetRef.current = rowEl ? e.clientY - rowEl.getBoundingClientRect().top : 0;
    lastPointerYRef.current = e.clientY;
    draggedIdRef.current = id;

    const scrollParent = findScrollParent(rowEl ?? null);
    scrollAnchorRef.current = {
      container: scrollParent,
      top: scrollParent ? scrollParent.scrollTop : window.scrollY,
    };

    let working = items;
    setDraggingId(id);
    setPreviewOrder(working);

    function handleMove(ev: PointerEvent) {
      lastPointerYRef.current = ev.clientY;
      repositionDraggedRow(id, ev.clientY);

      const next = computeNewOrder(working, id, ev.clientY, rowRefs.current, groupKey);
      if (next !== working) {
        prevRectsRef.current = snapshotRects();
        working = next;
        setPreviewOrder(working);
      }
    }

    function handleUp() {
      handle.removeEventListener("pointermove", handleMove);
      handle.removeEventListener("pointerup", handleUp);
      handle.removeEventListener("pointercancel", handleUp);

      // Clear any transform left over from mid-flight dragging/animation —
      // the next render (previewOrder -> null) puts every row back to a
      // plain, un-transformed state anyway, this just avoids a one-frame
      // flash of a stale offset before that happens.
      rowRefs.current.forEach((el) => {
        el.style.transform = "";
      });
      draggedIdRef.current = null;
      prevRectsRef.current = null;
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

  // The dragged row itself is excluded from these comparisons — it's being
  // moved to track the pointer (see repositionDraggedRow), so its rect no
  // longer reflects a stable position and measuring against it would throw
  // the whole calculation off (this was the bug behind dragging only ever
  // moving one slot: comparing the pointer to the dragged row's own,
  // pointer-following rect made it "find itself" as the target almost
  // immediately and stop).
  let targetIndex: number | null = null;
  for (let i = 0; i < list.length; i++) {
    if (i === draggedIndex) continue;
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
      if (i === draggedIndex) continue;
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
