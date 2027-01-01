// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { ChatInput } from "./ChatInput";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

it("gets smaller only after the press that took the focus, so that the first press lands", async () => {
  vi.useFakeTimers();
  const el = document.createElement("div"), outside = document.createElement("button"), input = createRef<HTMLTextAreaElement>();
  document.body.append(el, outside);
  const root = createRoot(el);
  await act(async () => root.render(<ChatInput options={{ model: "quick", effort: "auto" }} onOptions={() => {}} draft="" onDraft={() => {}} placeholder="Ask" input={input} busy={false} stop={() => {}} />));
  const expanded = () => el.querySelector(".chat-input")!.getAttribute("data-expanded");
  await act(async () => input.current!.focus());
  expect(expanded()).toBe("true");
  await act(async () => outside.focus());
  expect(expanded()).toBe("true"); // still as it was while the finger is down
  await act(async () => { vi.advanceTimersByTime(250); });
  expect(expanded()).toBe("false");
  // Back in before the time is up: it stays open.
  await act(async () => input.current!.focus());
  await act(async () => outside.focus());
  await act(async () => input.current!.focus());
  await act(async () => { vi.advanceTimersByTime(250); });
  expect(expanded()).toBe("true");
  await act(async () => root.unmount());
});
