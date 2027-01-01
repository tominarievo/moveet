import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { jaMessages, setLocale, t, tc } from "./i18n";

const LITERAL = /"((?:[^"\\\n]|\\.)*)"/y;

interface Call {
  file: string;
  context?: string;
  message: string;
}

/** The first `count` arguments of a call, from just after its parenthesis. */
function readArguments(source: string, start: number, count: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let from = start;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      LITERAL.lastIndex = i;
      if (LITERAL.test(source)) i = LITERAL.lastIndex - 1;
    } else if ("([{".includes(char)) depth++;
    else if (depth === 0 && (char === "," || char === ")")) {
      args.push(source.slice(from, i).trim());
      from = i + 1;
      if (char === ")" || args.length === count) return args;
    } else if (")]}".includes(char)) depth--;
  }
  return args;
}

/** The texts an argument can be: a literal, or the branches of a conditional. */
function literals(argument: string): string[] {
  return [...argument.matchAll(/(^|[?:]\s*)("(?:[^"\\\n]|\\.)*")/g)].map(
    ([, , text]) => JSON.parse(text) as string
  );
}

function translatedCalls(): Call[] {
  const calls: Call[] = [];
  for (const file of readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file) || /(^|[\\/])i18n\.tsx$/.test(file)) {
      continue;
    }
    const source = readFileSync(`${import.meta.dirname}/${file}`, "utf8");
    for (const call of source.matchAll(/(?<![\w.$])(tc|tx|t)\(/g)) {
      const withContext = call[1] === "tc";
      const args = readArguments(source, call.index + call[0].length, withContext ? 2 : 1);
      const context = withContext ? literals(args[0])[0] : undefined;
      for (const message of literals(args[withContext ? 1 : 0] ?? "")) {
        calls.push({ file, context, message });
      }
    }
  }
  return calls;
}

const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])];

/** `{value}` holds the "s" or the noun of an English plural: Japanese may leave it out. */
const ENGLISH_PLURAL = /^\{value\d*\}$/;

describe("Japanese messages", () => {
  const calls = translatedCalls();

  it("finds the messages of the interface", () => {
    expect(calls.length).toBeGreaterThan(1000);
  });

  it("has a translation for every message in the code", () => {
    const missing = calls
      .filter(({ context, message }) => {
        const key = context === undefined ? message : `${context}|${message}`;
        return message !== "" && !(key in jaMessages);
      })
      .map(({ file, message }) => `${file}: ${message}`);
    expect(missing).toEqual([]);
  });

  it("keeps the placeholders of each message", () => {
    const wrong = Object.entries(jaMessages)
      .filter(([en, ja]) => {
        const [wanted, used] = [placeholders(en), placeholders(ja)];
        return (
          used.some((name) => !wanted.includes(name)) ||
          wanted.some((name) => !used.includes(name) && !ENGLISH_PLURAL.test(name))
        );
      })
      .map(([en, ja]) => `${en} => ${ja}`);
    expect(wrong).toEqual([]);
  });
});

describe("tc", () => {
  afterEach(() => setLocale("en"));

  it("shows the message itself in English", () => {
    expect(tc("weather", "Clear")).toBe("Clear");
  });

  it("uses the translation of the context", () => {
    setLocale("ja");
    expect(tc("weather", "Clear")).toBe(jaMessages["weather|Clear"]);
    expect(tc("weather", "Clear")).not.toBe(t("Clear"));
  });

  it("falls back to the message without one", () => {
    setLocale("ja");
    expect(tc("no such context", "Clear")).toBe(t("Clear"));
  });
});
