import { StateEffect, StateField } from "@codemirror/state";
import { invertedEffects } from "@codemirror/commands";

// Mixed files need one character per break. "B" represents a CRLF pair.
const restoreBreaks = StateEffect.define<string>();

export function preserveLineEndings(original: string) {
  const separator = original.match(/\r\n|\r|\n/)?.[0] ?? "\n";
  const mixed = separator === "\r\n"
    ? /\r(?!\n)|(?<!\r)\n/.test(original)
    : original.includes(separator === "\r" ? "\n" : "\r");
  const breaks = mixed ? StateField.define<string>({
    create: () => original.replace(/\r\n|[^\r\n]+/g, (part) => part === "\r\n" ? "B" : ""),
    update(value, transaction) {
      // Grouped undo delivers effects newest first. The oldest one wins.
      for (let i = transaction.effects.length - 1; i >= 0; i--) {
        const effect = transaction.effects[i];
        if (effect.is(restoreBreaks)) return effect.value;
      }
      const doc = transaction.startState.doc;
      let cursor = 0;
      let result = "";
      transaction.changes.iterChanges((from, to, _start, _end, inserted) => {
        const first = doc.lineAt(from).number - 1;
        const last = doc.lineAt(to).number - 1;
        if (first === last && inserted.lines === 1) return;
        result += value.slice(cursor, first) + (separator === "\r\n" ? "B" : separator).repeat(inserted.lines - 1);
        cursor = last;
      });
      return cursor || result ? result + value.slice(cursor) : value;
    },
  }) : null;

  const rawText = StateField.define<string>({
    create: () => original,
    update(value, transaction) {
      if (!transaction.docChanged) return value;
      const doc = transaction.startState.doc;
      const previous = breaks && transaction.startState.field(breaks);
      const next = breaks && transaction.state.field(breaks);
      // CodeMirror counts a CRLF as one character. Uniform files can use
      // its line index directly, without scanning the document on each edit.
      let line = 0;
      let extra = 0;
      const rawOffset = (position: number) => {
        if (previous === null && separator !== "\r\n") return position;
        const before = doc.lineAt(position).number - 1;
        if (previous === null) return position + before;
        while (line < before) if (previous[line++] === "B") extra++;
        return position + extra;
      };
      let result = "";
      let cursor = 0;
      transaction.changes.iterChanges((from, to, start, _end, inserted) => {
        result += value.slice(cursor, rawOffset(from));
        if (next !== null && inserted.lines > 1) {
          let index = transaction.newDoc.lineAt(start).number - 1;
          result += inserted.toString().replace(/\n/g, () => {
            const ending = next[index++];
            return ending === "B" ? "\r\n" : ending;
          });
        } else {
          result += inserted.sliceString(0, inserted.length, separator);
        }
        cursor = rawOffset(to);
      });
      return result + value.slice(cursor);
    },
  });
  return {
    rawText,
    extensions: [
      rawText,
      breaks ? [breaks, invertedEffects.of((transaction) => {
        const before = transaction.startState.field(breaks);
        return before === transaction.state.field(breaks) ? [] : [restoreBreaks.of(before)];
      })] : [],
    ],
  };
}
