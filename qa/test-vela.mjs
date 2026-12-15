// Tests for js/vela.js — run with:  node qa/test-vela.mjs
import assert from "node:assert/strict";
import { runVela } from "../js/vela.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}\n     ${err.message.split("\n").join("\n     ")}`);
  }
}

// Run code, collecting say() output.
async function run(code, builtins = {}, hooks = {}) {
  const said = [];
  const result = await runVela(code, builtins, {
    onSay: (text) => said.push(text),
    ...hooks,
  });
  return { result, said };
}

async function expectError(code, check, builtins = {}, hooks = {}) {
  let err = null;
  try {
    await run(code, builtins, hooks);
  } catch (e) {
    err = e;
  }
  assert.ok(err, `expected an error from: ${code}`);
  check(err);
  return err;
}

// --- arithmetic & expressions ---------------------------------------------
await test("arithmetic, precedence, parentheses, modulo", async () => {
  const { result } = await run(`
    a := 2 + 3 * 4;
    b := (2 + 3) * 4;
    c := 17 % 5;
    d := 10 / 4;
    e := -3 + 10;
    -> a + b + c + d + e;
  `);
  assert.equal(result, 14 + 20 + 2 + 2.5 + 7);
});

await test("comparison and logic operators", async () => {
  const { result } = await run(`
    -> [1 < 2, 2 <= 2, 3 > 4, 4 >= 5, 1 == 1, 1 != 1,
        true and false, true or false, not true, 1 == "1"];
  `);
  assert.deepEqual(result,
    [true, true, false, false, true, false, false, true, false, false]);
});

await test("and/or short-circuit", async () => {
  let calls = 0;
  const { result } = await run(
    `-> [false and probe(), true or probe()];`,
    { probe: async () => { calls++; return true; } });
  assert.deepEqual(result, [false, true]);
  assert.equal(calls, 0);
});

await test("division by zero is a friendly error with a line", async () => {
  await expectError("x := 10;\ny := x / 0;", (err) => {
    assert.match(err.message, /Division by zero/);
    assert.equal(err.line, 2);
  });
});

// --- bindings ---------------------------------------------------------------
await test("immutable := cannot be changed with <-", async () => {
  await expectError("score := 0;\nscore <- 5;", (err) => {
    assert.match(err.message, /immutable/);
    assert.equal(err.line, 2);
  });
});

await test("immutable := cannot be created twice in one scope", async () => {
  await expectError("x := 1;\nx := 2;", (err) => {
    assert.match(err.message, /already exists/);
    assert.equal(err.line, 2);
  });
});

await test("mutable <- creates and updates", async () => {
  const { result } = await run(`
    count <- 0;
    count <- count + 1;
    count += 10;
    -> count;
  `);
  assert.equal(result, 11);
});

await test("block scope: inner := shadows, <- updates the global", async () => {
  const { result } = await run(`
    total <- 1;
    x := 10;
    when true {
      x := 99;
      total <- total + x;
    }
    -> [x, total];
  `);
  assert.deepEqual(result, [10, 100]);
});

await test("undefined variable error names the variable and line", async () => {
  await expectError("say(1);\nsay(nope);", (err) => {
    assert.match(err.message, /'nope' doesn't exist/);
    assert.equal(err.line, 2);
  });
});

// --- functions ----------------------------------------------------------------
await test("function with expression body", async () => {
  const { result } = await run(`
    double(n) ==> n * 2;
    -> double(21);
  `);
  assert.equal(result, 42);
});

await test("function with block body and -> return", async () => {
  const { result } = await run(`
    clamp(n) ==> {
      when n > 10 { -> 10; }
      -> n;
    }
    -> [clamp(3), clamp(99)];
  `);
  assert.deepEqual(result, [3, 10]);
});

await test("default parameters", async () => {
  const { result } = await run(`
    greet(name, punct := "!") ==> "hi " + name + punct;
    add(a, b := a * 10) ==> a + b;
    -> [greet("farm"), greet("farm", "?"), add(2), add(2, 3)];
  `);
  assert.deepEqual(result, ["hi farm!", "hi farm?", 22, 5]);
});

await test("recursion", async () => {
  const { result } = await run(`
    fib(n) ==> {
      when n < 2 { -> n; }
      -> fib(n - 1) + fib(n - 2);
    }
    -> fib(10);
  `);
  assert.equal(result, 55);
});

await test("closures capture their defining scope", async () => {
  const { result } = await run(`
    makeCounter() ==> {
      count <- 0;
      bump() ==> {
        count <- count + 1;
        -> count;
      }
      -> bump;
    }
    counter := makeCounter();
    counter();
    counter();
    -> counter();
  `);
  assert.equal(result, 3);
});

await test("function locals don't leak; globals are writable with <-", async () => {
  const { result } = await run(`
    score <- 0;
    addPoints(n) ==> {
      bonus := n * 2;
      score <- score + bonus;
      -> score;
    }
    addPoints(5);
    -> score;
  `);
  assert.equal(result, 10);
  await expectError(`
    f() ==> { secret := 1; -> secret; }
    f();
    say(secret);
  `, (err) => assert.match(err.message, /'secret' doesn't exist/));
});

await test("wrong argument count is a friendly error", async () => {
  await expectError("f(a, b) ==> a + b;\nf(1);", (err) => {
    assert.match(err.message, /missing argument 'b'/);
    assert.equal(err.line, 2);
  });
  await expectError("f(a) ==> a;\nf(1, 2);", (err) => {
    assert.match(err.message, /at most 1 argument/);
  });
});

// --- conditionals -------------------------------------------------------------
await test("when / else when / else", async () => {
  const code = (n) => `
    grade(n) ==> {
      when n >= 90 { -> "A"; }
      else when n >= 50 { -> "B"; }
      else { -> "C"; }
    }
    -> [grade(${n}), grade(70), grade(10)];
  `;
  const { result } = await run(code(95));
  assert.deepEqual(result, ["A", "B", "C"]);
});

await test("unless", async () => {
  const { result, said } = await run(`
    raining := false;
    unless raining { say("water the crops"); }
    unless true { say("never"); }
    -> 1;
  `);
  assert.deepEqual(said, ["water the crops"]);
  assert.equal(result, 1);
});

await test("Vela truthiness: 0, empty text and empty list are false", async () => {
  const { result } = await run(`
    out <- [];
    when 0 { append(out, "zero"); } else { append(out, "not-zero"); }
    when "" { append(out, "empty-text"); } else { append(out, "not-empty-text"); }
    when [] { append(out, "empty-list"); } else { append(out, "not-empty-list"); }
    when "x" { append(out, "text"); }
    -> out;
  `);
  assert.deepEqual(result, ["not-zero", "not-empty-text", "not-empty-list", "text"]);
});

// --- loops ----------------------------------------------------------------------
await test("repeat from A through B is inclusive", async () => {
  const { result } = await run(`
    total <- 0;
    repeat i from 1 through 5 { total <- total + i; }
    -> total;
  `);
  assert.equal(result, 15);
});

await test("repeat from A to B excludes B; counting down works", async () => {
  const { result } = await run(`
    seen <- [];
    repeat i from 0 to 3 { append(seen, i); }
    repeat j from 3 through 1 { append(seen, j); }
    repeat k from 3 to 1 { append(seen, k); }
    -> seen;
  `);
  assert.deepEqual(result, [0, 1, 2, 3, 2, 1, 3, 2]);
});

await test("repeat x in list", async () => {
  const { result } = await run(`
    crops := ["wheat", "corn", "pumpkin"];
    out <- "";
    repeat crop in crops { out <- out + crop + " "; }
    -> out;
  `);
  assert.equal(result, "wheat corn pumpkin ");
});

await test("repeat N times (literal and expression)", async () => {
  const { result } = await run(`
    n <- 0;
    repeat 3 times { n <- n + 1; }
    repeat n + 1 times { n <- n + 10; }
    -> n;
  `);
  assert.equal(result, 43);
});

await test("until loops while the condition is false", async () => {
  const { result } = await run(`
    n <- 0;
    until n >= 5 { n <- n + 1; }
    -> n;
  `);
  assert.equal(result, 5);
});

await test("loop with condition and bare loop + stop", async () => {
  const { result } = await run(`
    n <- 0;
    loop n < 3 { n <- n + 1; }
    loop {
      n <- n + 1;
      when n >= 6 { stop; }
    }
    -> n;
  `);
  assert.equal(result, 6);
});

await test("stop and next in repeat", async () => {
  const { result } = await run(`
    seen <- [];
    repeat i from 1 through 10 {
      when i == 3 { next; }
      when i == 6 { stop; }
      append(seen, i);
    }
    -> seen;
  `);
  assert.deepEqual(result, [1, 2, 4, 5]);
});

await test("stop outside a loop is an error", async () => {
  await expectError("stop;", (err) => {
    assert.match(err.message, /only works inside a loop/);
    assert.equal(err.line, 1);
  });
});

// --- lists, text, membership ------------------------------------------------------
await test("lists, indexing, index assignment, negative index", async () => {
  const { result } = await run(`
    grid := [[1, 2], [3, 4]];
    grid[0][1] <- 20;
    nums <- [10, 20, 30];
    nums[-1] <- 99;
    -> [grid, nums, nums[0], nums[-2], len(nums)];
  `);
  assert.deepEqual(result, [[[1, 20], [3, 4]], [10, 20, 99], 10, 20, 3]);
});

await test("append and push grow a list", async () => {
  const { result } = await run(`
    items <- [1];
    append(items, 2);
    push(items, 3);
    -> items;
  `);
  assert.deepEqual(result, [1, 2, 3]);
});

await test("index out of bounds is a friendly error", async () => {
  await expectError("a := [1, 2];\nsay(a[5]);", (err) => {
    assert.match(err.message, /out of bounds/);
    assert.equal(err.line, 2);
  });
});

await test("in: list membership and text substring", async () => {
  const { result } = await run(`
    -> [3 in [1, 2, 3], 9 in [1, 2, 3], "at" in "cat", [1, 2] in [[1, 2], [3]]];
  `);
  assert.deepEqual(result, [true, false, true, true]);
});

await test("is: empty / num / text / list / bool / nil / not empty", async () => {
  const { result } = await run(`
    -> ["" is empty, [] is empty, nil is empty, 0 is empty,
        5 is num, "x" is text, [1] is list, true is bool, nil is nil,
        "x" is not empty, 5 is not text];
  `);
  assert.deepEqual(result,
    [true, true, true, false, true, true, true, true, true, true, true]);
});

await test("string concatenation with + converts values", async () => {
  const { result, said } = await run(`
    score := 42;
    say("score: " + score + "!");
    say("list: " + [1, "two", true]);
    -> "a" + "b";
  `);
  assert.deepEqual(said, ["score: 42!", 'list: [1, "two", true]']);
  assert.equal(result, "ab");
});

await test("len/str/num and text indexing", async () => {
  const { result } = await run(`
    -> [len("hello"), len([1, 2, 3]), str(3.5), num("12") + 1, "cat"[1], "cat"[-1]];
  `);
  assert.deepEqual(result, [5, 3, "3.5", 13, "a", "t"]);
});

await test("say/print join arguments with spaces", async () => {
  const { said } = await run(`
    say("harvested", 5, "wheat");
    print(true, nil);
  `);
  assert.deepEqual(said, ["harvested 5 wheat", "true nil"]);
});

await test("comments and optional semicolons", async () => {
  const { result } = await run(`
    // a comment
    x := 5 // trailing comment
    y := 6
    say(x + y)
    -> x * y
  `);
  assert.equal(result, 30);
});

// --- host integration ---------------------------------------------------------------
await test("async builtin is awaited and its value used", async () => {
  const moves = [];
  const { result } = await run(`
    repeat 3 times { move(); }
    found := look();
    when found == "wheat" { harvest(); }
    -> found;
  `, {
    move: async () => { await new Promise((r) => setTimeout(r, 1)); moves.push("move"); },
    look: async () => "wheat",
    harvest: async () => { moves.push("harvest"); },
  });
  assert.equal(result, "wheat");
  assert.deepEqual(moves, ["move", "move", "move", "harvest"]);
});

await test("onLine highlights each statement before it runs", async () => {
  const lines = [];
  await run("x := 1;\nrepeat 2 times {\n  say(x);\n}\nsay(\"done\");",
    {}, { onLine: (line) => lines.push(line) });
  // 1: bind, 2: repeat stmt + each iteration, 3: say twice, 5: say
  assert.deepEqual(lines, [1, 2, 2, 3, 2, 3, 5]);
});

await test("shouldStop aborts with .stopped and a line", async () => {
  let steps = 0;
  await expectError("loop { say(\"x\"); }", (err) => {
    assert.equal(err.stopped, true);
    assert.equal(typeof err.line, "number");
  }, {}, { onStep: () => { steps++; }, shouldStop: () => steps >= 10 });
});

await test("step limit stops an infinite loop with a friendly error", async () => {
  await expectError("n <- 0;\nloop { n <- n + 1; }", (err) => {
    assert.match(err.message, /Too many steps/);
    assert.equal(err.line, 2);
  }, {}, { maxSteps: 500 });
});

await test("builtin errors gain the call-site line", async () => {
  await expectError("say(1);\nmove();", (err) => {
    assert.match(err.message, /blocked/);
    assert.equal(err.line, 2);
  }, { move: async () => { throw new Error("blocked by a fence"); } });
});

await test("pipe: x |> f(y) and x |> f", async () => {
  const { result } = await run(`
    add(a, b) ==> a + b;
    double(n) ==> n * 2;
    items <- [1];
    items |> append(2);
    -> [5 |> add(3), 5 |> double, 5 |> add(3) |> double, items];
  `);
  assert.deepEqual(result, [8, 10, 16, [1, 2]]);
});

await test("pipe into a host builtin", async () => {
  const seen = [];
  await run(`"wheat" |> plant(3);`, {
    plant: async (crop, count) => { seen.push([crop, count]); },
  });
  assert.deepEqual(seen, [["wheat", 3]]);
});

await test("parse errors carry a line number", async () => {
  await expectError("x := 1;\nwhen x > { say(1); }", (err) => {
    assert.equal(err.line, 2);
  });
  await expectError("say(\"unterminated);", (err) => {
    assert.match(err.message, /closing quote/);
    assert.equal(err.line, 1);
  });
  await expectError("when true {\n  say(1);", (err) => {
    assert.match(err.message, /closing '\}'/);
    assert.equal(err.line, 1);
  });
});

await test("return value: last expression statement, else nil", async () => {
  assert.equal((await run("1 + 2;")).result, 3);
  assert.equal((await run("x := 1;")).result, null);
  assert.equal((await run("")).result, null);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
