import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useTouchHold as renderTouchHold } from "@openoak/shared/hooks/use-touch-hold";
import { useKeyboardReorder as renderKeyboardReorder } from "@openoak/shared/hooks/use-keyboard-reorder";
import { useSidebarShortcut as renderSidebarShortcut } from "@openoak/shared/hooks/use-sidebar-shortcut";

const { cleanups, setState } = vi.hoisted(() => ({
  cleanups: [] as Array<() => void>,
  setState: vi.fn(),
}));

vi.mock("react", () => ({
  useRef: <T,>(current: T) => ({ current }),
  useEffect: (setup: () => void | (() => void)) => {
    const cleanup = setup();
    if (cleanup) cleanups.push(cleanup);
  },
  useState: <T,>(initial: T) => [initial, setState],
}));

beforeEach(() => {
  vi.useFakeTimers();
  setState.mockClear();
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function pointerFixture(pointerType = "touch", haptics = true) {
  const document = new EventTarget();
  const vibrate = vi.fn();
  const window = Object.assign(new EventTarget(), { navigator: { vibrate } });
  const source = { isConnected: true, ownerDocument: Object.assign(document, { defaultView: window }) };
  const handlers = { onActivate: vi.fn(), onMove: vi.fn(), onDrop: vi.fn(), onCancel: vi.fn() };
  const props = renderTouchHold({ ...handlers, haptics })("task");
  props.onPointerDown({
    pointerId: 1, pointerType, currentTarget: source, clientX: 0, clientY: 0, isPrimary: true, button: 0,
  } as unknown as ReactPointerEvent<HTMLElement>);

  return {
    ...handlers,
    vibrate,
    send(type: string, clientX = 0, clientY = 0, pointerId = 1) {
      const event = new Event(type, { cancelable: true });
      document.dispatchEvent(Object.assign(event, { pointerId, clientX, clientY }));
      return event;
    },
  };
}

describe("useTouchHold", () => {
  it("activates at 400 ms and allows exactly 10 px of movement", () => {
    const pointer = pointerFixture();
    expect(pointer.send("touchmove").defaultPrevented).toBe(false);
    pointer.send("pointermove", 6, 8);
    vi.advanceTimersByTime(399);
    expect(pointer.onActivate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(pointer.onActivate).toHaveBeenCalledExactlyOnceWith("task", { clientX: 0, clientY: 0 });
    expect(pointer.vibrate).toHaveBeenCalledExactlyOnceWith(20);
    expect(pointer.send("touchmove").defaultPrevented).toBe(true);
    pointer.send("pointermove", 30, 50);
    expect(pointer.onMove).toHaveBeenCalledOnce();
    pointer.send("pointerup", 30, 50);
    expect(pointer.onDrop).toHaveBeenCalledOnce();
    expect(pointer.send("touchmove").defaultPrevented).toBe(false);
  });

  it("cancels on diagonal movement beyond 10 px", () => {
    const pointer = pointerFixture();
    pointer.send("pointermove", 8, 8);
    vi.advanceTimersByTime(400);
    expect(pointer.onActivate).not.toHaveBeenCalled();
  });

  it.each(["pointerup", "pointercancel"])("clears the pending hold on %s", (event) => {
    const pointer = pointerFixture();
    pointer.send(event);
    vi.advanceTimersByTime(400);
    expect(pointer.onActivate).not.toHaveBeenCalled();
    expect(pointer.onDrop).not.toHaveBeenCalled();
  });

  it("cancels an active drag and supports turning off haptics", () => {
    const pointer = pointerFixture("touch", false);
    vi.advanceTimersByTime(400);
    expect(pointer.onActivate).toHaveBeenCalledOnce();
    expect(pointer.vibrate).not.toHaveBeenCalled();
    pointer.send("pointerup", 0, 0, 2);
    expect(pointer.onDrop).not.toHaveBeenCalled();
    pointer.send("pointercancel");
    expect(pointer.onCancel).toHaveBeenCalledExactlyOnceWith("task");
    pointer.send("pointerup");
    expect(pointer.onDrop).not.toHaveBeenCalled();
  });

  it("cleans up a pending hold on unmount", () => {
    const pointer = pointerFixture();
    for (const cleanup of cleanups.splice(0)) cleanup();
    vi.advanceTimersByTime(400);
    expect(pointer.onActivate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts pen drag at 8 px without a hold and leaves mouse to native drag", () => {
    const pen = pointerFixture("pen");
    vi.advanceTimersByTime(400);
    pen.send("pointermove", 0, 7);
    expect(pen.onActivate).not.toHaveBeenCalled();
    pen.send("pointermove", 0, 8);
    expect(pen.onActivate).toHaveBeenCalledOnce();
    expect(pen.onMove).toHaveBeenCalledOnce();
    const mouse = pointerFixture("mouse");
    mouse.send("pointermove", 0, 20);
    vi.advanceTimersByTime(400);
    expect(mouse.onActivate).not.toHaveBeenCalled();
  });
});

class TestElement {
  constructor(public tagName: string, public isContentEditable = false) {}
  closest(selector: string) {
    return selector.split(", ").includes(this.tagName) ? this : null;
  }
}

function key(properties: Record<string, unknown> = {}) {
  vi.stubGlobal("HTMLElement", TestElement);
  return Object.assign(new Event("keydown", { cancelable: true }), {
    key: "ArrowUp",
    altKey: true,
    nativeEvent: { isComposing: false },
    ...properties,
  });
}

describe("keyboard shortcuts", () => {
  it("calls the reorder handler with the item and direction and formats position updates", () => {
    const move = vi.fn();
    const keyboard = renderKeyboardReorder(move);
    const up = key();
    const down = key({ key: "ArrowDown" });
    keyboard.onKeyDown(up as unknown as ReactKeyboardEvent, "task");
    keyboard.onKeyDown(down as unknown as ReactKeyboardEvent, "task");
    expect(up.defaultPrevented).toBe(true);
    expect(move.mock.calls).toEqual([["task", -1, up], ["task", 1, down]]);
    keyboard.announce(3, 8);
    expect(setState.mock.lastCall?.[0]({ revision: 1 })).toEqual({ text: "Moved to position 3 of 8", revision: 2 });
  });

  it.each([
    { target: new TestElement("input") },
    { target: new TestElement("textarea") },
    { target: new TestElement("select") },
    { target: new TestElement("span", true) },
    { nativeEvent: { isComposing: true } },
    { altKey: false },
    { ctrlKey: true },
    { key: "ArrowLeft" },
  ])("ignores editing and other keys (%j)", (properties) => {
    const move = vi.fn();
    const event = key();
    // Event.target has a read-only DOM accessor.
    for (const [name, value] of Object.entries(properties)) {
      Object.defineProperty(event, name, { value });
    }
    renderKeyboardReorder(move).onKeyDown(event as unknown as ReactKeyboardEvent, "task");
    expect(event.defaultPrevented).toBe(false);
    expect(move).not.toHaveBeenCalled();
  });

  it("toggles the sidebar for Ctrl or Cmd+B outside editors and cleans up its listener", () => {
    const window = new EventTarget();
    vi.stubGlobal("window", window);
    const toggle = vi.fn();
    renderSidebarShortcut(toggle);

    const shortcut = { key: "b", altKey: false };
    const editing = key({ ...shortcut, ctrlKey: true });
    Object.defineProperty(editing, "target", { value: new TestElement("span", true) });
    window.dispatchEvent(editing);
    expect(editing.defaultPrevented).toBe(false);
    expect(toggle).not.toHaveBeenCalled();

    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      const event = key({ ...shortcut, ...modifier });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    expect(toggle).toHaveBeenCalledTimes(2);

    for (const cleanup of cleanups.splice(0)) cleanup();
    window.dispatchEvent(key({ ...shortcut, ctrlKey: true }));
    expect(toggle).toHaveBeenCalledTimes(2);
  });
});
