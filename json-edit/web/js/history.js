// Undo/redo stacks with bounded history. Pure state, no DOM dependencies.

export function createHistory({ limit = 50 } = {}) {
  const undoStack = [];
  const redoStack = [];

  return {
    canUndo() {
      return undoStack.length > 0;
    },
    canRedo() {
      return redoStack.length > 0;
    },
    size() {
      return { undo: undoStack.length, redo: redoStack.length };
    },
    clear() {
      undoStack.length = 0;
      redoStack.length = 0;
    },
    push(snapshot) {
      undoStack.push(snapshot);
      if (undoStack.length > limit) undoStack.shift();
      redoStack.length = 0;
    },
    undo(currentSnapshot) {
      if (!undoStack.length) return null;
      const previous = undoStack.pop();
      redoStack.push(currentSnapshot);
      return previous;
    },
    redo(currentSnapshot) {
      if (!redoStack.length) return null;
      const next = redoStack.pop();
      undoStack.push(currentSnapshot);
      if (undoStack.length > limit) undoStack.shift();
      return next;
    },
  };
}
