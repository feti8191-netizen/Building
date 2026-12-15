// vela.js — a faithful Vela-subset interpreter for the browser farm game.
//
// This implements the core of the user's Vela language (checked against the
// real Vela interpreter's semantics where the subset overlaps it):
//
//   x := e                       immutable binding (creating it again in the
//                                same scope is an error)
//   x <- e                       mutable binding: creates x if new, otherwise
//                                updates the nearest enclosing x (error if
//                                that x was created with :=)
//   name(params) ==> expr;       function, expression body
//   name(params) ==> { ... -> v; }  function, block body ("->" returns)
//   param := expr                default parameter value
//   when cond { } else when cond { } else { }
//   unless cond { }              runs when cond is false
//   until cond { }               loops while cond is false
//   loop { }  /  loop cond { }   forever / while cond
//   repeat i from A through B { }   A..B inclusive (counts down if A > B)
//   repeat i from A to B { }        A..B exclusive of B
//   repeat x in list { }            also repeat c in "text" { }
//   repeat N times { }
//   stop;  next;                 break / continue
//   and  or  not                 (&&, ||, ! also accepted, as in real Vela)
//   == != < <= > >=  + - * / %   ("+" joins text: "score: " + 5)
//   x in list                    membership (also "a" in "cat")
//   e is empty / is not empty / is num / is text / is list / is bool / is nil
//   [1, 2, 3]  a[i]  a[i] <- v   lists, indexing (negative = from the end)
//   "..."  42  3.5  true  false  nil   // comments
//   say(...) print(...) len() str() num() bool() type() append(list, v)
//   push(list, v) pop(list)
//   x |> f(y)                    pipe: calls f(x, y);  x |> f calls f(x)
//   x += e  (also -= *= /= %=)   compound update, as in real Vela
//
// Statements may end with ";" or just a newline — semicolons are optional.
// Truthiness matches real Vela: nil, false, 0, "" and [] are false;
// everything else is true. Blocks create a child scope: names created with
// := or <- inside a block stay in that block, while <- updates an existing
// outer (e.g. global) name. Functions capture their defining scope, so
// closures and recursion work, and they can read/update globals with <-.
//
// API
// ---
//   import { runVela } from "./vela.js";
//
//   const result = await runVela(code, builtins, hooks);
//
//   builtins: { name: async (...args) => value } — host functions callable
//     from Vela code (e.g. move, turn, harvest). Execution is async and
//     awaits each builtin, so a builtin can animate before returning.
//     Returning undefined gives Vela nil. A builtin named say/print
//     overrides the built-in one. Vela values map to JS values directly:
//     num -> number, text -> string, bool -> boolean, nil -> null,
//     list -> Array (live reference: append/index-assign mutate it).
//   hooks: {
//     onLine(line),      called (and awaited if it returns a promise)
//                        before every statement executes — use it to
//                        highlight the current line. Also called on each
//                        loop iteration with the loop's line.
//     onSay(text),       receives say()/print() output, one call per line
//                        of output (arguments joined with spaces).
//                        Defaults to console.log.
//     shouldStop(),      polled before every statement and loop iteration;
//                        return true to abort. Aborting throws an error
//                        with .stopped === true (and .line set).
//     onStep(step, line) optional, called on every step.
//     maxSteps,          statement/iteration budget (default 200000).
//                        Exceeding it throws a friendly "too many steps"
//                        error — this is what stops accidental infinite
//                        loops. Pure-computation loops also yield to the
//                        event loop periodically so the page (and a Stop
//                        button) stays responsive.
//   }
//
//   Resolves to the value of a top-level "-> value;", else the value of
//   the last top-level expression statement, else nil (null).
//   Every failure throws an Error whose message is kid-friendly and which
//   carries a 1-based .line property pointing at the offending line.

export class VelaError extends Error {
  constructor(message, line) {
    super(message);
    this.name = "VelaError";
    this.line = line ?? null;
  }
}

const KEYWORDS = new Set([
  "when", "else", "unless", "until", "loop", "repeat", "from", "through",
  "to", "in", "times", "stop", "next", "and", "or", "not", "is",
  "true", "false", "nil",
]);

const IS_TYPES = new Set([
  "empty", "num", "text", "str", "list", "arr", "array", "bool", "nil",
  "fn", "function",
]);

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

function tokenize(code) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const n = code.length;

  const push = (type, value, tokLine) => tokens.push({ type, value, line: tokLine });

  while (i < n) {
    const c = code[i];

    if (c === "\n") { line++; i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }

    // // comment to end of line
    if (c === "/" && code[i + 1] === "/") {
      while (i < n && code[i] !== "\n") i++;
      continue;
    }

    const startLine = line;

    // Numbers: 42, 3.5, .5, 1e3
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(code[i + 1] || ""))) {
      let j = i;
      while (j < n && /[0-9]/.test(code[j])) j++;
      if (code[j] === "." && /[0-9]/.test(code[j + 1] || "")) {
        j++;
        while (j < n && /[0-9]/.test(code[j])) j++;
      }
      if ((code[j] === "e" || code[j] === "E") &&
          /[0-9]/.test(code[j + 1] || "") ||
          ((code[j] === "e" || code[j] === "E") &&
           (code[j + 1] === "+" || code[j + 1] === "-") &&
           /[0-9]/.test(code[j + 2] || ""))) {
        j++;
        if (code[j] === "+" || code[j] === "-") j++;
        while (j < n && /[0-9]/.test(code[j])) j++;
      }
      push("num", parseFloat(code.slice(i, j)), startLine);
      i = j;
      continue;
    }

    // Strings: "..." with \n \t \" \\ escapes; may span lines.
    if (c === '"') {
      let j = i + 1;
      let out = "";
      let closed = false;
      while (j < n) {
        const ch = code[j];
        if (ch === '"') { closed = true; j++; break; }
        if (ch === "\\" && j + 1 < n) {
          const esc = code[j + 1];
          if (esc === "n") out += "\n";
          else if (esc === "t") out += "\t";
          else if (esc === "r") out += "\r";
          else if (esc === '"') out += '"';
          else if (esc === "\\") out += "\\";
          else out += esc;
          j += 2;
          continue;
        }
        if (ch === "\n") line++;
        out += ch;
        j++;
      }
      if (!closed) {
        throw new VelaError(
          'This text is missing its closing quote — example: say("hello");',
          startLine);
      }
      push("str", out, startLine);
      i = j;
      continue;
    }

    // Names / keywords (unicode letters allowed)
    if (/[\p{L}_]/u.test(c)) {
      let j = i;
      while (j < n && /[\p{L}\p{N}_]/u.test(code[j])) j++;
      push("ident", code.slice(i, j), startLine);
      i = j;
      continue;
    }

    // Multi-character operators first
    const three = code.slice(i, i + 3);
    const two = code.slice(i, i + 2);
    if (three === "==>") { push("op", three, startLine); i += 3; continue; }
    if (["<=", ">=", "==", "!=", ":=", "<-", "->", "|>", "+=", "-=",
         "*=", "/=", "%=", "&&", "||", "**"].includes(two)) {
      push("op", two, startLine);
      i += 2;
      continue;
    }
    if ("+-*/%<>(){}[],;!".includes(c)) {
      push("op", c, startLine);
      i++;
      continue;
    }

    throw new VelaError(
      `I don't understand the character '${c}' here.`, startLine);
  }

  push("eof", null, line);
  return tokens;
}

// ---------------------------------------------------------------------------
// Parser (recursive descent). AST nodes are plain objects with .kind/.line.
// ---------------------------------------------------------------------------

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
    this.loopDepth = 0; // for friendly stop/next errors
  }

  peek(ahead = 0) {
    return this.tokens[Math.min(this.pos + ahead, this.tokens.length - 1)];
  }
  advance() { return this.tokens[this.pos++]; }
  atEof() { return this.peek().type === "eof"; }

  isOp(v, ahead = 0) {
    const t = this.peek(ahead);
    return t.type === "op" && t.value === v;
  }
  isKw(v, ahead = 0) {
    const t = this.peek(ahead);
    return t.type === "ident" && t.value === v;
  }
  matchOp(v) { if (this.isOp(v)) { this.advance(); return true; } return false; }
  matchKw(v) { if (this.isKw(v)) { this.advance(); return true; } return false; }

  describe(t) {
    if (t.type === "eof") return "the end of the program";
    if (t.type === "str") return `the text "${t.value}"`;
    return `'${t.value}'`;
  }
  error(message, tok = this.peek()) {
    return new VelaError(message, tok.line);
  }
  expectOp(v, hint) {
    if (!this.isOp(v)) {
      throw this.error(
        `Expected '${v}' but found ${this.describe(this.peek())}` +
        (hint ? ` — ${hint}` : "") + ".");
    }
    return this.advance();
  }
  expectName(what) {
    const t = this.peek();
    if (t.type !== "ident" || KEYWORDS.has(t.value)) {
      throw this.error(
        `Expected ${what} but found ${this.describe(t)}.` +
        (t.type === "ident" ? ` '${t.value}' is a Vela word, so it can't be a name.` : ""));
    }
    return this.advance();
  }
  skipSemis() { while (this.matchOp(";")) { /* empty statements */ } }

  parseProgram() {
    const stmts = [];
    this.skipSemis();
    while (!this.atEof()) {
      stmts.push(this.parseStatement());
      this.skipSemis();
    }
    return stmts;
  }

  // { stmts } — returns the statement list.
  parseBlock() {
    const open = this.expectOp("{", "example: when ready { say(\"go\"); }");
    const stmts = [];
    this.skipSemis();
    while (!this.isOp("}") && !this.atEof()) {
      stmts.push(this.parseStatement());
      this.skipSemis();
    }
    if (this.atEof()) {
      throw this.error(
        "This block is missing its closing '}' — every { needs a matching }.",
        open);
    }
    this.advance(); // }
    return stmts;
  }

  // A block, or (forgivingly) a single statement.
  parseBody() {
    if (this.isOp("{")) return this.parseBlock();
    return [this.parseStatement()];
  }

  // Is the statement starting here `name(params) ==>` ?
  looksLikeFuncDef() {
    if (this.peek().type !== "ident" || KEYWORDS.has(this.peek().value)) return false;
    if (!this.isOp("(", 1)) return false;
    let depth = 0;
    for (let k = this.pos + 1; k < this.tokens.length; k++) {
      const t = this.tokens[k];
      if (t.type === "eof") return false;
      if (t.type === "op" && (t.value === "(" || t.value === "[" || t.value === "{")) depth++;
      if (t.type === "op" && (t.value === ")" || t.value === "]" || t.value === "}")) {
        depth--;
        if (depth === 0) {
          const next = this.tokens[k + 1];
          return !!next && next.type === "op" && next.value === "==>";
        }
      }
    }
    return false;
  }

  parseStatement() {
    const t = this.peek();

    if (this.isKw("when")) return this.parseWhen();
    if (this.isKw("unless")) {
      this.advance();
      const cond = this.parseExpr();
      const body = this.parseBody();
      let elseBody = null;
      if (this.matchKw("else")) elseBody = this.parseBody();
      return { kind: "when", cond: { kind: "unary", op: "not", operand: cond, line: t.line },
               body, elseBody, line: t.line };
    }
    if (this.isKw("until")) {
      this.advance();
      const cond = this.parseExpr();
      this.loopDepth++;
      const body = this.parseBody();
      this.loopDepth--;
      return { kind: "until", cond, body, line: t.line };
    }
    if (this.isKw("loop")) {
      this.advance();
      const cond = this.isOp("{") ? null : this.parseExpr();
      this.loopDepth++;
      const body = this.parseBody();
      this.loopDepth--;
      return { kind: "loop", cond, body, line: t.line };
    }
    if (this.isKw("repeat")) return this.parseRepeat();
    if (this.isKw("stop") || this.isKw("next")) {
      this.advance();
      if (this.loopDepth === 0) {
        throw this.error(
          `'${t.value}' only works inside a loop or repeat.`, t);
      }
      return { kind: t.value, line: t.line };
    }
    if (this.isOp("->")) {
      this.advance();
      // A value on the same line is the return value; "->" alone returns nil.
      const next = this.peek();
      const hasValue = next.line === t.line &&
        !(next.type === "op" && (next.value === ";" || next.value === "}")) &&
        next.type !== "eof";
      const value = hasValue ? this.parseExpr() : null;
      return { kind: "return", value, line: t.line };
    }
    if (this.isOp("{")) {
      return { kind: "block", body: this.parseBlock(), line: t.line };
    }
    if (this.looksLikeFuncDef()) return this.parseFuncDef();

    // Binding / assignment / expression statement. The expression parser
    // stops before :=, <- and compound ops, so parse a target first.
    const expr = this.parseExpr();
    const opTok = this.peek();
    if (opTok.type === "op" &&
        [":=", "<-", "+=", "-=", "*=", "/=", "%="].includes(opTok.value)) {
      this.advance();
      if (expr.kind !== "var" && expr.kind !== "index") {
        throw this.error(
          `You can only use '${opTok.value}' on a name or a list item like a[0].`,
          opTok);
      }
      if (opTok.value === ":=" && expr.kind === "index") {
        throw this.error(
          "':=' can't be used for list items — use '<-' instead, like a[0] <- 5;",
          opTok);
      }
      const value = this.parseExpr();
      return { kind: "bind", op: opTok.value, target: expr, value, line: expr.line };
    }
    return { kind: "expr", expr, line: expr.line };
  }

  parseWhen() {
    const t = this.advance(); // when
    if (this.isOp("{")) {
      throw this.error(
        'when needs a condition before \'{\' — example: when score > 10 { say("win"); }', t);
    }
    const cond = this.parseExpr();
    const body = this.parseBody();
    let elseBody = null;
    if (this.matchKw("else")) {
      if (this.isKw("when")) elseBody = [this.parseWhen()];
      else elseBody = this.parseBody();
    }
    return { kind: "when", cond, body, elseBody, line: t.line };
  }

  parseRepeat() {
    const t = this.advance(); // repeat
    this.loopDepth++;
    try {
      // repeat [a, b] in pairs { }
      if (this.isOp("[")) {
        this.advance();
        const names = [];
        if (!this.isOp("]")) {
          do { names.push(this.expectName("a name in the repeat list").value); }
          while (this.matchOp(",") && !this.isOp("]"));
        }
        this.expectOp("]");
        if (!this.matchKw("in")) {
          throw this.error("Expected 'in' after the repeat list — example: repeat [k, v] in pairs { }");
        }
        const iterable = this.parseExpr();
        const body = this.parseBody();
        return { kind: "repeatIn", names, iterable, body, line: t.line };
      }

      // repeat i from A through/to B { }  /  repeat x in list { }
      if (this.peek().type === "ident" && !KEYWORDS.has(this.peek().value) &&
          (this.isKw("from", 1) || this.isKw("in", 1))) {
        const name = this.advance().value;
        if (this.matchKw("from")) {
          const start = this.parseExpr();
          let inclusive;
          if (this.matchKw("through")) inclusive = true;
          else if (this.matchKw("to")) inclusive = false;
          else {
            throw this.error(
              "Expected 'through' or 'to' — example: repeat i from 1 through 5 { }");
          }
          const end = this.parseExpr();
          const body = this.parseBody();
          return { kind: "repeatRange", name, start, end, inclusive, body, line: t.line };
        }
        this.advance(); // in
        const iterable = this.parseExpr();
        const body = this.parseBody();
        return { kind: "repeatIn", names: [name], iterable, body, line: t.line };
      }

      // repeat N times { } — N may be a number, a name, or an expression.
      const count = this.parseExpr();
      if (!this.matchKw("times")) {
        throw this.error(
          "Expected 'times', 'from' or 'in' after repeat — examples: " +
          "repeat 3 times { }, repeat i from 1 through 5 { }, repeat x in list { }");
      }
      const body = this.parseBody();
      return { kind: "repeatTimes", count, body, line: t.line };
    } finally {
      this.loopDepth--;
    }
  }

  parseFuncDef() {
    const nameTok = this.advance();
    this.expectOp("(");
    const params = [];
    if (!this.isOp(")")) {
      do {
        const p = this.expectName("a parameter name");
        let def = null;
        if (this.matchOp(":=")) def = this.parseExpr();
        params.push({ name: p.value, def, line: p.line });
      } while (this.matchOp(",") && !this.isOp(")"));
    }
    this.expectOp(")", "check the parameter list");
    this.expectOp("==>");
    const savedLoopDepth = this.loopDepth;
    this.loopDepth = 0; // stop/next can't cross a function boundary
    let exprBody = null;
    let blockBody = null;
    if (this.isOp("{")) blockBody = this.parseBlock();
    else exprBody = this.parseExpr();
    this.loopDepth = savedLoopDepth;
    return { kind: "funcdef", name: nameTok.value, params, exprBody, blockBody,
             line: nameTok.line };
  }

  // Expression grammar, loosest to tightest (pipe binds tighter than ==,
  // exactly as in real Vela):
  //   or -> and -> equality -> pipe -> comparison/in -> is -> + - -> * / %
  //   -> unary -> postfix (call/index) -> primary
  parseExpr() { return this.parseOr(); }

  parseOr() {
    let e = this.parseAnd();
    while (this.isKw("or") || this.isOp("||")) {
      const op = this.advance();
      e = { kind: "binary", op: "or", left: e, right: this.parseAnd(), line: op.line };
    }
    return e;
  }
  parseAnd() {
    let e = this.parseEquality();
    while (this.isKw("and") || this.isOp("&&")) {
      const op = this.advance();
      e = { kind: "binary", op: "and", left: e, right: this.parseEquality(), line: op.line };
    }
    return e;
  }
  parseEquality() {
    let e = this.parsePipe();
    while (this.isOp("==") || this.isOp("!=")) {
      const op = this.advance();
      e = { kind: "binary", op: op.value, left: e, right: this.parsePipe(), line: op.line };
    }
    return e;
  }
  parsePipe() {
    let e = this.parseComparison();
    while (this.isOp("|>")) {
      const op = this.advance();
      e = { kind: "pipe", left: e, right: this.parseComparison(), line: op.line };
    }
    return e;
  }
  parseComparison() {
    let e = this.parseIs();
    for (;;) {
      if (this.isOp("<") || this.isOp("<=") || this.isOp(">") || this.isOp(">=")) {
        const op = this.advance();
        e = { kind: "binary", op: op.value, left: e, right: this.parseIs(), line: op.line };
      } else if (this.isKw("in")) {
        const op = this.advance();
        e = { kind: "binary", op: "in", left: e, right: this.parseIs(), line: op.line };
      } else return e;
    }
  }
  parseIs() {
    let e = this.parseAdditive();
    while (this.isKw("is")) {
      const op = this.advance();
      let negate = false;
      if (this.isKw("not") || this.isOp("!")) { this.advance(); negate = true; }
      const typeTok = this.peek();
      if (typeTok.type !== "ident" || !IS_TYPES.has(typeTok.value)) {
        throw this.error(
          "Expected a kind after 'is' — examples: x is empty, x is num, " +
          "x is text, x is list, x is bool, x is not empty.");
      }
      this.advance();
      e = { kind: "is", operand: e, typeName: typeTok.value, negate, line: op.line };
    }
    return e;
  }
  parseAdditive() {
    let e = this.parseMultiplicative();
    while (this.isOp("+") || this.isOp("-")) {
      const op = this.advance();
      e = { kind: "binary", op: op.value, left: e, right: this.parseMultiplicative(), line: op.line };
    }
    return e;
  }
  parseMultiplicative() {
    let e = this.parseUnary();
    while (this.isOp("*") || this.isOp("/") || this.isOp("%") || this.isOp("**")) {
      const op = this.advance();
      e = { kind: "binary", op: op.value, left: e, right: this.parseUnary(), line: op.line };
    }
    return e;
  }
  parseUnary() {
    const t = this.peek();
    if (this.isOp("-")) {
      this.advance();
      return { kind: "unary", op: "-", operand: this.parseUnary(), line: t.line };
    }
    if (this.isKw("not") || this.isOp("!")) {
      this.advance();
      return { kind: "unary", op: "not", operand: this.parseUnary(), line: t.line };
    }
    return this.parsePostfix();
  }
  parsePostfix() {
    let e = this.parsePrimary();
    for (;;) {
      if (this.isOp("(")) {
        const open = this.advance();
        const args = [];
        if (!this.isOp(")")) {
          do { args.push(this.parseExpr()); }
          while (this.matchOp(",") && !this.isOp(")"));
        }
        this.expectOp(")", "check the arguments");
        e = { kind: "call", callee: e, args, line: e.line ?? open.line };
      } else if (this.isOp("[")) {
        const open = this.advance();
        const index = this.parseExpr();
        this.expectOp("]", "example: list[0]");
        e = { kind: "index", object: e, index, line: open.line };
      } else return e;
    }
  }
  parsePrimary() {
    const t = this.peek();
    if (t.type === "num") { this.advance(); return { kind: "lit", value: t.value, line: t.line }; }
    if (t.type === "str") { this.advance(); return { kind: "lit", value: t.value, line: t.line }; }
    if (this.isKw("true")) { this.advance(); return { kind: "lit", value: true, line: t.line }; }
    if (this.isKw("false")) { this.advance(); return { kind: "lit", value: false, line: t.line }; }
    if (this.isKw("nil")) { this.advance(); return { kind: "lit", value: null, line: t.line }; }
    if (this.isOp("(")) {
      this.advance();
      const e = this.parseExpr();
      this.expectOp(")", "every ( needs a matching )");
      return e;
    }
    if (this.isOp("[")) {
      this.advance();
      const items = [];
      if (!this.isOp("]")) {
        do { items.push(this.parseExpr()); }
        while (this.matchOp(",") && !this.isOp("]"));
      }
      this.expectOp("]", "every [ needs a matching ]");
      return { kind: "list", items, line: t.line };
    }
    if (t.type === "ident" && !KEYWORDS.has(t.value)) {
      this.advance();
      return { kind: "var", name: t.value, line: t.line };
    }
    throw this.error(
      `Expected a value but found ${this.describe(t)}.`, t);
  }
}

// ---------------------------------------------------------------------------
// Values and formatting
// ---------------------------------------------------------------------------

export function formatValue(v, nested = false, seen = new Set()) {
  if (v === null || v === undefined) return "nil";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (Number.isNaN(v)) return "nan";
    if (!Number.isFinite(v)) return v > 0 ? "inf" : "-inf";
    if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
    return String(parseFloat(v.toPrecision(15)));
  }
  if (typeof v === "string") {
    return nested
      ? '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
               .replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"'
      : v;
  }
  if (Array.isArray(v)) {
    if (seen.has(v)) return "[...]";
    seen.add(v);
    const out = "[" + v.map((x) => formatValue(x, true, seen)).join(", ") + "]";
    seen.delete(v);
    return out;
  }
  if (v && v.__velaFunction) return `<fn ${v.name}>`;
  if (v && v.__velaNative) return `<fn ${v.name}>`;
  if (typeof v === "function") return "<fn>";
  try { return JSON.stringify(v) ?? "nil"; } catch { return String(v); }
}

function typeName(v) {
  if (v === null || v === undefined) return "nil";
  if (typeof v === "number") return "num";
  if (typeof v === "string") return "text";
  if (typeof v === "boolean") return "bool";
  if (Array.isArray(v)) return "list";
  if ((v && (v.__velaFunction || v.__velaNative)) || typeof v === "function") return "fn";
  return "value";
}

// Real Vela truthiness: nil, false, 0, "" and [] are false.
function truthy(v) {
  if (v === null || v === undefined || v === false) return false;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string" || Array.isArray(v)) return v.length > 0;
  return true;
}

function valuesEqual(a, b, depth = 0) {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (depth > 200) return a === b;
    return a.length === b.length &&
      a.every((x, i) => valuesEqual(x, b[i], depth + 1));
  }
  return a === b; // type-strict: 1 == "1" and 1 == true are false
}

function isEmpty(v) {
  return v === null || v === undefined ||
    (typeof v === "string" && v.length === 0) ||
    (Array.isArray(v) && v.length === 0);
}

// ---------------------------------------------------------------------------
// Environments / scopes
// ---------------------------------------------------------------------------

class Env {
  constructor(parent = null) {
    this.parent = parent;
    this.vars = new Map(); // name -> { value, immutable }
  }
  owner(name) {
    for (let e = this; e; e = e.parent) {
      if (e.vars.has(name)) return e;
    }
    return null;
  }
  lookup(name) {
    const o = this.owner(name);
    return o ? o.vars.get(name) : null;
  }
}

// Control-flow signals (not errors).
class ReturnSignal { constructor(value) { this.value = value; } }
class BreakSignal { constructor(line) { this.line = line; } }
class ContinueSignal { constructor(line) { this.line = line; } }

// ---------------------------------------------------------------------------
// Interpreter
// ---------------------------------------------------------------------------

const MAX_CALL_DEPTH = 1000;

class Interpreter {
  constructor(builtins, hooks) {
    this.builtins = builtins || {};
    this.hooks = hooks || {};
    this.maxSteps = this.hooks.maxSteps ?? this.hooks.stepLimit ?? 200000;
    this.steps = 0;
    this.callDepth = 0;
    this.global = new Env(null);
    this.installStdlib();
  }

  native(name, fn) {
    return { __velaNative: true, name, fn };
  }

  installStdlib() {
    const say = this.native("say", async (args) => {
      const text = args.map((a) => formatValue(a)).join(" ");
      if (this.hooks.onSay) await this.hooks.onSay(text);
      else console.log(text);
      return null;
    });
    const need = (name, args, count, line) => {
      if (args.length !== count) {
        throw new VelaError(
          `${name} expects ${count} argument${count === 1 ? "" : "s"}, got ${args.length}.`,
          line);
      }
    };
    const stdlib = {
      say,
      print: this.native("print", say.fn),
      len: this.native("len", (args, line) => {
        need("len", args, 1, line);
        const v = args[0];
        if (typeof v === "string") return [...v].length; // characters, not bytes
        if (Array.isArray(v)) return v.length;
        throw new VelaError(
          `len expects text or a list, got ${typeName(v)} — example: len(items);`, line);
      }),
      str: this.native("str", (args, line) => {
        need("str", args, 1, line);
        return formatValue(args[0]);
      }),
      num: this.native("num", (args, line) => {
        need("num", args, 1, line);
        const v = args[0];
        if (typeof v === "number") return v;
        if (typeof v === "boolean") return v ? 1 : 0;
        if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) {
          return Number(v);
        }
        throw new VelaError(`Can't turn ${formatValue(v, true)} into a number.`, line);
      }),
      bool: this.native("bool", (args, line) => {
        need("bool", args, 1, line);
        return truthy(args[0]);
      }),
      type: this.native("type", (args, line) => {
        need("type", args, 1, line);
        return typeName(args[0]);
      }),
      // append/push add to the end of a list and return the list, so they
      // also work at the end of a pipe: items |> append(5)
      append: this.native("append", (args, line) => {
        need("append", args, 2, line);
        if (!Array.isArray(args[0])) {
          throw new VelaError(
            `append expects a list first, got ${typeName(args[0])} — example: append(items, 5);`,
            line);
        }
        args[0].push(args[1]);
        return args[0];
      }),
      push: this.native("push", (args, line) => {
        need("push", args, 2, line);
        if (!Array.isArray(args[0])) {
          throw new VelaError(
            `push expects a list first, got ${typeName(args[0])} — example: push(items, 5);`,
            line);
        }
        args[0].push(args[1]);
        return args[0];
      }),
      pop: this.native("pop", (args, line) => {
        need("pop", args, 1, line);
        if (!Array.isArray(args[0])) {
          throw new VelaError(`pop expects a list, got ${typeName(args[0])}.`, line);
        }
        if (args[0].length === 0) {
          throw new VelaError("pop from an empty list — there is nothing to take.", line);
        }
        return args[0].pop();
      }),
    };
    for (const [name, fn] of Object.entries(stdlib)) {
      this.global.vars.set(name, { value: fn, immutable: true });
    }
    // Host builtins live beside the stdlib (and may override say/print),
    // but user code can still shadow them in an inner scope.
    for (const [name, fn] of Object.entries(this.builtins)) {
      if (typeof fn !== "function") {
        throw new VelaError(`Builtin '${name}' is not a function.`, null);
      }
      this.global.vars.set(name, {
        value: this.native(name, async (args, line) => {
          try {
            const result = await fn(...args);
            return result === undefined ? null : result;
          } catch (err) {
            if (err && typeof err === "object" && err.line == null) err.line = line;
            throw err;
          }
        }),
        immutable: true,
      });
    }
  }

  // One step = one statement or one loop iteration. Checks the stop hook
  // and the step budget, reports the line for highlighting, and yields to
  // the event loop now and then so pure-computation loops can't freeze
  // the page (or the Stop button).
  async tick(line) {
    this.steps++;
    if (this.hooks.shouldStop && this.hooks.shouldStop()) {
      const err = new VelaError("Stopped.", line);
      err.stopped = true;
      throw err;
    }
    if (this.steps > this.maxSteps) {
      throw new VelaError(
        "Too many steps — this looks like a loop that never ends. " +
        "Check the loop's condition, or add a stop; inside it.",
        line);
    }
    if (this.hooks.onStep) {
      const r = this.hooks.onStep(this.steps, line);
      if (r && typeof r.then === "function") await r;
    }
    if (this.hooks.onLine) {
      const r = this.hooks.onLine(line);
      if (r && typeof r.then === "function") await r;
    }
    if (this.steps % 1000 === 0 && typeof setTimeout === "function") {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  async run(stmts) {
    let lastValue = null;
    let sawExpr = false;
    try {
      for (const stmt of stmts) {
        const v = await this.execStmt(stmt, this.global);
        if (stmt.kind === "expr") { lastValue = v; sawExpr = true; }
      }
    } catch (sig) {
      if (sig instanceof ReturnSignal) return sig.value;
      if (sig instanceof BreakSignal || sig instanceof ContinueSignal) {
        throw new VelaError("'stop'/'next' only works inside a loop or repeat.", sig.line);
      }
      throw sig;
    }
    return sawExpr ? lastValue : null;
  }

  // Execute a block's statements in a fresh child scope.
  async execBlock(stmts, env) {
    const child = new Env(env);
    let last = null;
    for (const stmt of stmts) last = await this.execStmt(stmt, child);
    return last;
  }

  // Execute loop body statements in the iteration scope (the body block
  // itself gets its own child scope, like every block).
  async execLoopBody(stmts, env) {
    await this.execBlock(stmts, env);
  }

  async execStmt(stmt, env) {
    await this.tick(stmt.line);
    switch (stmt.kind) {
      case "expr":
        return this.evalExpr(stmt.expr, env);

      case "block":
        await this.execBlock(stmt.body, env);
        return null;

      case "bind":
        return this.execBind(stmt, env);

      case "funcdef": {
        // Like real Vela, defining a function binds its name immutably in
        // the current scope (redefining a function replaces it) and the
        // function captures this scope, so recursion/closures work.
        const fn = {
          __velaFunction: true,
          name: stmt.name,
          params: stmt.params,
          exprBody: stmt.exprBody,
          blockBody: stmt.blockBody,
          closure: env,
          line: stmt.line,
        };
        env.vars.set(stmt.name, { value: fn, immutable: true });
        return null;
      }

      case "when": {
        const cond = await this.evalExpr(stmt.cond, env);
        if (truthy(cond)) await this.execBlock(stmt.body, env);
        else if (stmt.elseBody) await this.execBlock(stmt.elseBody, env);
        return null;
      }

      case "until": {
        for (;;) {
          await this.tick(stmt.line);
          const cond = await this.evalExpr(stmt.cond, env);
          if (truthy(cond)) break;
          try {
            await this.execLoopBody(stmt.body, env);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return null;
      }

      case "loop": {
        for (;;) {
          await this.tick(stmt.line);
          if (stmt.cond && !truthy(await this.evalExpr(stmt.cond, env))) break;
          try {
            await this.execLoopBody(stmt.body, env);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return null;
      }

      case "repeatRange": {
        const start = await this.evalExpr(stmt.start, env);
        const end = await this.evalExpr(stmt.end, env);
        if (typeof start !== "number" || typeof end !== "number" ||
            !Number.isFinite(start) || !Number.isFinite(end)) {
          throw new VelaError(
            "repeat ... from A through/to B needs numbers for A and B.", stmt.line);
        }
        const step = start <= end ? 1 : -1;
        const inRange = (i) => step > 0
          ? (stmt.inclusive ? i <= end : i < end)
          : (stmt.inclusive ? i >= end : i > end);
        for (let i = start; inRange(i); i += step) {
          await this.tick(stmt.line);
          const iter = new Env(env);
          iter.vars.set(stmt.name, { value: i, immutable: false });
          try {
            await this.execLoopBody(stmt.body, iter);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return null;
      }

      case "repeatIn": {
        const iterable = await this.evalExpr(stmt.iterable, env);
        let items;
        if (Array.isArray(iterable)) items = [...iterable]; // snapshot, like real Vela
        else if (typeof iterable === "string") items = [...iterable];
        else {
          throw new VelaError(
            `repeat ... in needs a list (or text), got ${typeName(iterable)} — ` +
            "example: repeat item in items { }", stmt.line);
        }
        for (const item of items) {
          await this.tick(stmt.line);
          const iter = new Env(env);
          if (stmt.names.length === 1) {
            iter.vars.set(stmt.names[0], { value: item, immutable: false });
          } else {
            stmt.names.forEach((name, idx) => {
              const v = Array.isArray(item) && idx < item.length ? item[idx] : null;
              iter.vars.set(name, { value: v, immutable: false });
            });
          }
          try {
            await this.execLoopBody(stmt.body, iter);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return null;
      }

      case "repeatTimes": {
        const count = await this.evalExpr(stmt.count, env);
        if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
          throw new VelaError(
            `repeat N times needs a whole number of times, got ${formatValue(count)} — ` +
            "example: repeat 3 times { }", stmt.line);
        }
        for (let i = 0; i < count; i++) {
          await this.tick(stmt.line);
          try {
            await this.execLoopBody(stmt.body, env);
          } catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) continue;
            throw sig;
          }
        }
        return null;
      }

      case "stop":
        throw new BreakSignal(stmt.line);
      case "next":
        throw new ContinueSignal(stmt.line);

      case "return": {
        const value = stmt.value ? await this.evalExpr(stmt.value, env) : null;
        throw new ReturnSignal(value);
      }

      default:
        throw new VelaError(`Unknown statement '${stmt.kind}'.`, stmt.line);
    }
  }

  async execBind(stmt, env) {
    const { op, target } = stmt;

    if (target.kind === "index") {
      // a[i] <- v  (also a[i] += v etc.)
      const obj = await this.evalExpr(target.object, env);
      const idx = await this.evalExpr(target.index, env);
      let value = await this.evalExpr(stmt.value, env);
      if (op !== "<-") {
        const current = this.indexGet(obj, idx, target.line);
        value = this.applyBinary(op.slice(0, -1), current, value, stmt.line);
      }
      this.indexSet(obj, idx, value, target.line);
      return null;
    }

    const name = target.name;
    const value = await this.evalExpr(stmt.value, env);

    if (op === ":=") {
      if (env.vars.has(name)) {
        const wasImmutable = env.vars.get(name).immutable;
        throw new VelaError(
          `Can't use := on '${name}' again — it already exists in this scope` +
          (wasImmutable ? " as immutable" : "") +
          ". := creates a name once (fixed). To change a value, create it " +
          `with <- and update it with <-. Example: ${name} <- 0; ${name} <- ${name} + 1;`,
          stmt.line);
      }
      env.vars.set(name, { value, immutable: true });
      return null;
    }

    // <- and compound ops update the nearest enclosing binding.
    const owner = env.owner(name);
    if (!owner) {
      if (op !== "<-") {
        throw new VelaError(
          `'${name}' doesn't exist yet — create it first with := (fixed) or <- (changeable).`,
          stmt.line);
      }
      env.vars.set(name, { value, immutable: false });
      return null;
    }
    const entry = owner.vars.get(name);
    if (entry.immutable) {
      throw new VelaError(
        `Can't change '${name}' — it was created with := (immutable). ` +
        "Use <- when you first create it if it needs to change. " +
        `Example: ${name} <- 0; ${name} <- ${name} + 1;  (not ${name} := 0)`,
        stmt.line);
    }
    entry.value = op === "<-"
      ? value
      : this.applyBinary(op.slice(0, -1), entry.value, value, stmt.line);
    return null;
  }

  indexGet(obj, idx, line) {
    if (Array.isArray(obj) || typeof obj === "string") {
      const items = Array.isArray(obj) ? obj : [...obj];
      if (typeof idx !== "number" || !Number.isInteger(idx)) {
        throw new VelaError(
          `An index must be a whole number, got ${formatValue(idx)} — example: list[0];`,
          line);
      }
      const i = idx < 0 ? idx + items.length : idx;
      if (i < 0 || i >= items.length) {
        throw new VelaError(
          `Index ${idx} is out of bounds — this ${Array.isArray(obj) ? "list" : "text"} ` +
          `has ${items.length} item${items.length === 1 ? "" : "s"} ` +
          `(valid indices are 0 .. ${items.length - 1}, or negative from the end).`,
          line);
      }
      return items[i];
    }
    throw new VelaError(
      `Can't index a value of type ${typeName(obj)} — only lists and text can be indexed.`,
      line);
  }

  indexSet(obj, idx, value, line) {
    if (!Array.isArray(obj)) {
      throw new VelaError(
        `Can't index-assign a value of type ${typeName(obj)} — only lists support a[i] <- v;`,
        line);
    }
    if (typeof idx !== "number" || !Number.isInteger(idx)) {
      throw new VelaError(
        `An index must be a whole number, got ${formatValue(idx)} — example: list[0] <- 5;`,
        line);
    }
    const i = idx < 0 ? idx + obj.length : idx;
    if (i < 0 || i >= obj.length) {
      throw new VelaError(
        `Index ${idx} is out of bounds — this list has ${obj.length} ` +
        `item${obj.length === 1 ? "" : "s"} (valid indices are 0 .. ${obj.length - 1}, ` +
        "or negative from the end). Use append(list, v) to grow it.",
        line);
    }
    obj[i] = value;
  }

  applyBinary(op, a, b, line) {
    if (op === "in") {
      if (Array.isArray(b)) return b.some((x) => valuesEqual(x, a));
      if (typeof b === "string" && typeof a === "string") return b.includes(a);
      throw new VelaError(
        "'in' expects a list or text on the right — example: 3 in nums;", line);
    }
    if (op === "+") {
      if (a === null || a === undefined || b === null || b === undefined) {
        throw new VelaError(
          "Can't use '+' with nil — make sure both sides have values.", line);
      }
      if (typeof a === "string" || typeof b === "string") {
        return formatValue(a) + formatValue(b);
      }
      if (typeof a === "number" && typeof b === "number") return a + b;
      throw new VelaError(
        `'+' expects numbers or text, got ${typeName(a)} and ${typeName(b)}.` +
        (Array.isArray(a) && Array.isArray(b)
          ? " To add to a list use append(list, v);" : ""),
        line);
    }
    if (op === "==") return valuesEqual(a, b);
    if (op === "!=") return !valuesEqual(a, b);
    if (op === "<" || op === "<=" || op === ">" || op === ">=") {
      const bothNum = typeof a === "number" && typeof b === "number";
      const bothText = typeof a === "string" && typeof b === "string";
      if (!bothNum && !bothText) {
        throw new VelaError(
          `'${op}' expects two numbers or two pieces of text, got ${typeName(a)} and ${typeName(b)}.`,
          line);
      }
      if (op === "<") return a < b;
      if (op === "<=") return a <= b;
      if (op === ">") return a > b;
      return a >= b;
    }
    // - * / % **
    if (a === null || a === undefined || b === null || b === undefined) {
      throw new VelaError(
        `Can't use '${op}' with nil — make sure both sides have values.`, line);
    }
    if (typeof a !== "number" || typeof b !== "number") {
      throw new VelaError(
        `'${op}' expects numbers, got ${typeName(a)} and ${typeName(b)}.`, line);
    }
    if (op === "-") return a - b;
    if (op === "*") return a * b;
    if (op === "/") {
      if (b === 0) throw new VelaError("Division by zero.", line);
      return a / b;
    }
    if (op === "%") {
      if (b === 0) throw new VelaError("Modulo by zero.", line);
      return a % b;
    }
    if (op === "**") return a ** b;
    throw new VelaError(`Unknown operator '${op}'.`, line);
  }

  async evalExpr(expr, env) {
    switch (expr.kind) {
      case "lit":
        return expr.value;

      case "var": {
        const entry = env.lookup(expr.name);
        if (!entry) {
          throw new VelaError(
            `'${expr.name}' doesn't exist yet — create it first with := (fixed) ` +
            "or <- (changeable).",
            expr.line);
        }
        return entry.value;
      }

      case "list": {
        const items = [];
        for (const item of expr.items) items.push(await this.evalExpr(item, env));
        return items;
      }

      case "index": {
        const obj = await this.evalExpr(expr.object, env);
        const idx = await this.evalExpr(expr.index, env);
        return this.indexGet(obj, idx, expr.line);
      }

      case "unary": {
        const v = await this.evalExpr(expr.operand, env);
        if (expr.op === "not") return !truthy(v);
        if (typeof v !== "number") {
          throw new VelaError(
            `Unary '-' expects a number, got ${typeName(v)}.`, expr.line);
        }
        return -v;
      }

      case "binary": {
        if (expr.op === "and") {
          const left = await this.evalExpr(expr.left, env);
          if (!truthy(left)) return false;
          return truthy(await this.evalExpr(expr.right, env));
        }
        if (expr.op === "or") {
          const left = await this.evalExpr(expr.left, env);
          if (truthy(left)) return true;
          return truthy(await this.evalExpr(expr.right, env));
        }
        const left = await this.evalExpr(expr.left, env);
        const right = await this.evalExpr(expr.right, env);
        return this.applyBinary(expr.op, left, right, expr.line);
      }

      case "is": {
        const v = await this.evalExpr(expr.operand, env);
        let result;
        switch (expr.typeName) {
          case "empty": result = isEmpty(v); break;
          case "num": result = typeof v === "number"; break;
          case "text": case "str": result = typeof v === "string"; break;
          case "list": case "arr": case "array": result = Array.isArray(v); break;
          case "bool": result = typeof v === "boolean"; break;
          case "nil": result = v === null || v === undefined; break;
          case "fn": case "function":
            result = !!v && (v.__velaFunction || v.__velaNative) ||
              typeof v === "function";
            break;
          default: result = false;
        }
        return expr.negate ? !result : result;
      }

      case "call": {
        const callee = await this.evalExpr(expr.callee, env);
        const args = [];
        for (const arg of expr.args) args.push(await this.evalExpr(arg, env));
        const nameHint = expr.callee.kind === "var" ? expr.callee.name : null;
        return this.callValue(callee, args, expr.line, nameHint);
      }

      case "pipe": {
        const left = await this.evalExpr(expr.left, env);
        if (expr.right.kind === "call") {
          // x |> f(y)  ==  f(x, y)
          const callee = await this.evalExpr(expr.right.callee, env);
          const args = [left];
          for (const arg of expr.right.args) args.push(await this.evalExpr(arg, env));
          const nameHint = expr.right.callee.kind === "var" ? expr.right.callee.name : null;
          return this.callValue(callee, args, expr.line, nameHint);
        }
        // x |> f  ==  f(x)
        const callee = await this.evalExpr(expr.right, env);
        const nameHint = expr.right.kind === "var" ? expr.right.name : null;
        return this.callValue(callee, [left], expr.line, nameHint);
      }

      default:
        throw new VelaError(`Unknown expression '${expr.kind}'.`, expr.line);
    }
  }

  async callValue(callee, args, line, nameHint = null) {
    if (callee && callee.__velaNative) {
      const result = await callee.fn(args, line);
      return result === undefined ? null : result;
    }
    if (typeof callee === "function") {
      // A plain JS function stored in a variable (e.g. returned by a builtin).
      const result = await callee(...args);
      return result === undefined ? null : result;
    }
    if (!callee || !callee.__velaFunction) {
      throw new VelaError(
        `Can't call ${nameHint ? `'${nameHint}'` : "that"} — it is ` +
        `${typeName(callee) === "nil" ? "nil" : `a ${typeName(callee)}`}, not a function.`,
        line);
    }

    const fn = callee;
    if (args.length > fn.params.length) {
      throw new VelaError(
        `Function '${fn.name}' expects at most ${fn.params.length} ` +
        `argument${fn.params.length === 1 ? "" : "s"}, got ${args.length}.`,
        line);
    }
    if (this.callDepth >= MAX_CALL_DEPTH) {
      throw new VelaError(
        `Too many nested function calls (limit ${MAX_CALL_DEPTH}) — ` +
        `'${fn.name}' may be calling itself forever. Check its stopping condition.`,
        line);
    }

    const callEnv = new Env(fn.closure);
    for (let i = 0; i < fn.params.length; i++) {
      const param = fn.params[i];
      let value;
      if (i < args.length) value = args[i];
      else if (param.def) value = await this.evalExpr(param.def, callEnv);
      else {
        throw new VelaError(
          `Function '${fn.name}' is missing argument '${param.name}' ` +
          `(it expects ${fn.params.length} argument${fn.params.length === 1 ? "" : "s"}, ` +
          `got ${args.length}).`,
          line);
      }
      callEnv.vars.set(param.name, { value, immutable: false });
    }

    this.callDepth++;
    try {
      if (fn.exprBody) {
        await this.tick(fn.line); // highlight the definition line
        return await this.evalExpr(fn.exprBody, callEnv);
      }
      try {
        await this.execBlock(fn.blockBody, callEnv);
      } catch (sig) {
        if (sig instanceof ReturnSignal) return sig.value;
        if (sig instanceof BreakSignal || sig instanceof ContinueSignal) {
          throw new VelaError(
            "'stop'/'next' only works inside a loop or repeat.", sig.line);
        }
        throw sig;
      }
      return null;
    } finally {
      this.callDepth--;
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function runVela(code, builtins = {}, hooks = {}) {
  if (typeof code !== "string") {
    throw new VelaError("runVela expects the program code as text.", null);
  }
  const stmts = new Parser(tokenize(code)).parseProgram();
  const interp = new Interpreter(builtins, hooks);
  return interp.run(stmts);
}

export default { runVela, VelaError, formatValue };
