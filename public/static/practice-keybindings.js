// InControl key names are emitted by the native keyboard menu; never infer bindings from labels.
export function matchesPracticeBinding(event, binding) {
  if (!binding.keys?.length) return false;
  const aliases = {
    Escape: "Escape", Backquote: "Backquote", Equals: "Equal", Minus: "Minus", Space: "Space",
    Return: "Enter", Tab: "Tab", Backspace: "Backspace", Delete: "Delete", Insert: "Insert",
    Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
    LeftArrow: "ArrowLeft", RightArrow: "ArrowRight", UpArrow: "ArrowUp", DownArrow: "ArrowDown",
    LeftBracket: "BracketLeft", RightBracket: "BracketRight", Backslash: "Backslash", Semicolon: "Semicolon",
    Quote: "Quote", Comma: "Comma", Period: "Period", Slash: "Slash", PadPlus: "NumpadAdd",
    PadMinus: "NumpadSubtract", PadMultiply: "NumpadMultiply", PadDivide: "NumpadDivide",
    PadEnter: "NumpadEnter", PadPeriod: "NumpadDecimal", PadEquals: "NumpadEqual",
    CapsLock: "CapsLock", Numlock: "NumLock", F13: "F13", F14: "F14", F15: "F15",
  };
  const modifiers = {
    Shift: event.shiftKey, LeftShift: event.shiftKey, RightShift: event.shiftKey,
    Control: event.ctrlKey, LeftControl: event.ctrlKey, RightControl: event.ctrlKey,
    Alt: event.altKey, LeftAlt: event.altKey, RightAlt: event.altKey,
    Command: event.metaKey, LeftCommand: event.metaKey, RightCommand: event.metaKey,
  };
  const codes = { LeftShift: "ShiftLeft", RightShift: "ShiftRight", LeftControl: "ControlLeft", RightControl: "ControlRight",
    LeftAlt: "AltLeft", RightAlt: "AltRight", LeftCommand: "MetaLeft", RightCommand: "MetaRight" };
  const primary = binding.keys.filter(key => !(key in modifiers));
  if (primary.length === 0) return binding.keys.some(key => codes[key] === event.code);
  for (const [names, pressed] of [[/Shift/, event.shiftKey], [/Control/, event.ctrlKey], [/Alt/, event.altKey], [/Command/, event.metaKey]]) {
    if (Boolean(pressed) !== binding.keys.some(key => names.test(key))) return false;
  }
  return binding.keys.every(key => {
    if (key in modifiers) return Boolean(modifiers[key]);
    const code = /^[A-Z]$/.test(key) ? `Key${key}` : /^Key[0-9]$/.test(key) ? `Digit${key.slice(3)}`
      : /^Pad[0-9]$/.test(key) ? `Numpad${key.slice(3)}` : aliases[key] || key;
    return event.code === code;
  });
}

export function dispatchPracticeKey(event, frameWindow) {
  const state = frameWindow?.__originalPracticeKeyBindings;
  if (!state || state.listening || event.isComposing) return false;
  const target = event.target;
  if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || "")) return false;
  const action = state.actions.find(action => (state.playing || action.command === 19)
    && action.bindings.some(binding => matchesPracticeBinding(event, binding)));
  if (!action) return false;
  event.preventDefault();
  if (event.repeat) return true;
  frameWindow.__originalPracticeKeyboardCommands.push(action.command);
  return true;
}

export function renderPracticeBindings(document, state) {
  for (const action of state.actions) {
    for (const hint of document.querySelectorAll(`[data-practice-command="${action.command}"]`)) {
      const primary = action.bindings?.find(binding => binding.keys?.length)?.keys;
      const single = primary?.length === 1 ? primary[0] : null;
      hint.textContent = single && /^Key[0-9]$/.test(single) ? single.slice(3)
        : single === "Escape" ? "Esc" : single === "Backquote" ? "`" : action.label?.split(" / ")[0] || "—";
      hint.title = action.label || "Unmapped";
      hint.hidden = false;
    }
  }
}
