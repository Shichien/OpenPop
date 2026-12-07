import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
const source = readFileSync(new URL("../../public/static/practice-keybindings.js", import.meta.url), "utf8");
const scope: Record<string, any> = {};
runInNewContext(source.replace(/^export /gm, "") + "\nthis.matches = matchesPracticeBinding; this.dispatch = dispatchPracticeKey; this.render = renderPracticeBindings;", scope);
const key = (code: string, rest = {}) => ({ code, target: { tagName: "CANVAS" }, preventDefault() {}, ...rest });
const frame = () => ({ __originalPracticeKeyBindings: { listening: false, playing: true, actions: [{ command: 12, bindings: [{ keys: ["P"] }] }, { command: 19, bindings: [{ keys: ["Escape"] }] }] }, __originalPracticeKeyboardCommands: [] });
describe("native practice keyboard bindings", () => {
  it("matches physical letter, digit, function, punctuation and keypad keys", () => {
    for (const [native, browser] of [["P", "KeyP"], ["Key8", "Digit8"], ["F5", "F5"], ["Backquote", "Backquote"], ["PadPlus", "NumpadAdd"], ["LeftArrow", "ArrowLeft"], ["Equals", "Equal"]]) expect(scope.matches(key(browser), { keys: [native] })).toBe(true);
    expect(scope.matches(key("KeyP"), { keys: ["Q"] })).toBe(false);
  });
  it("requires bound modifiers and ignores unrelated shortcuts", () => {
    expect(scope.matches(key("Equal", { shiftKey: true }), { keys: ["Shift", "Equals"] })).toBe(true);
    expect(scope.matches(key("Equal"), { keys: ["Shift", "Equals"] })).toBe(false);
    expect(scope.matches(key("KeyP", { ctrlKey: true }), { keys: ["P"] })).toBe(false);
    expect(scope.matches(key("KeyP", { altKey: true }), { keys: ["Alt", "P"] })).toBe(true);
    expect(scope.matches(key("ShiftLeft", { shiftKey: true }), { keys: ["LeftShift"] })).toBe(true);
  });
  it("dispatches the new command once and releases its former key", () => {
    const target = frame();
    expect(scope.dispatch(key("F1"), target)).toBe(false);
    expect(scope.dispatch(key("KeyP"), target)).toBe(true);
    expect(scope.dispatch(key("KeyP", { repeat: true }), target)).toBe(true);
    expect(target.__originalPracticeKeyboardCommands).toEqual([12]);
  });
  it("ignores rebinding, composition and text input", () => {
    const target = frame();
    for (const input of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { isContentEditable: true }]) expect(scope.dispatch(key("KeyP", { target: input }), target)).toBe(false);
    expect(scope.dispatch(key("KeyP", { isComposing: true }), target)).toBe(false);
    target.__originalPracticeKeyBindings.listening = true;
    expect(scope.dispatch(key("KeyP"), target)).toBe(false);
    expect(target.__originalPracticeKeyboardCommands).toEqual([]);
  });
  it("only allows pause when gameplay is paused", () => {
    const target = frame(); target.__originalPracticeKeyBindings.playing = false;
    expect(scope.dispatch(key("KeyP"), target)).toBe(false);
    expect(scope.dispatch(key("Escape"), target)).toBe(true);
    expect(target.__originalPracticeKeyboardCommands).toEqual([19]);
  });
  it("updates sidebar hints and shows unmapped commands", () => {
    const hint = { hidden: true, textContent: "" };
    scope.render({ querySelectorAll: () => [hint] }, { actions: [{ command: 12, label: "P" }] });
    expect(hint).toEqual({ hidden: false, textContent: "P", title: "P" });
    scope.render({ querySelectorAll: () => [hint] }, { actions: [{ command: 12, label: "" }] });
    expect(hint.textContent).toBe("—");
  });
  it("uses consistent short labels across game versions", () => {
    const hint = { hidden: true, textContent: "", title: "" };
    for (const [native, expected] of [["Key9", "9"], ["Escape", "Esc"], ["Backquote", "`"]]) {
      scope.render({ querySelectorAll: () => [hint] }, { actions: [{ command: 1, label: "Version-specific label", bindings: [{ keys: [native] }] }] });
      expect(hint.textContent).toBe(expected);
    }
  });

});
