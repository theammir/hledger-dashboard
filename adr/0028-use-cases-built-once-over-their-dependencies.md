> 🤖 Drafted by AI from [tasks/task2/ai/39-feedback-dependency-passing.md](/tasks/task2/ai/39-feedback-dependency-passing.md); reviewed by the author.

# 0028. Use cases are built once over their dependencies

- Status: accepted
- Date: 2026-12-10
- Assignment: task2

## Context

This ADR changes one part of
[ADR 0010](/adr/0010-layers-and-dependency-injection.md): how a use case receives
its dependencies. ADR 0010 chose layers, ports, and adapters wired by hand in
`main.ts`. All of that stays. Its chosen option also described a use case as "a
plain function `fn(deps: Pick<Deps, …>, input)`". That shape came along with the
option as an example; no alternative to it was considered.

An audit of `server/src` (trace 39) found what the shape led to:

- `deps` is passed far below the use cases. 31 functions in `app/` take it, 11 of
  them private helpers. `sampleParams` takes three ports to read three values (the
  journal's span, today, the main currency), and is called once per widget, so one
  assistant prompt reads the same settings again for every widget.
- A `Pick<Deps, …>` lists what the whole call tree below a function uses, not what
  the function itself uses. When ADR 0027 gave the draw check a `Drawer`, `draw` had
  to be added to `CheckDeps`, `AssistDeps`, `saveDraft`, the widget use cases and
  the test deps. There are 12 different `Pick` lists and 6 named aliases.
- Positional parameter lists grow around `deps`: `drawFacts` takes six arguments,
  `firstMessages` five, and `loop` takes `inference` next to `deps` that already
  holds it, only because it is narrowed to non-null.
- The assistant assembles one prompt's state by hand in a `ToolContext` of ten
  fields, one of them `deps`, and passes it to every tool call.
- `Deps` holds more than ports: account configuration (`accounts`), the sync
  trigger (`sync`, used only by `http/` and `main.ts`), and a port that may be null
  (`inference`). `main.ts` assigns `deps.sync` after `deps` is built, because the
  sync runner needs `syncOnce(deps)`; the test deps do the same.
- ADR 0010 expected tests to pass only what a `Pick` names. In practice 11 of 27
  test files build the full test deps (hledger and DuckDB), so the narrow `Pick`
  lists cost signature noise without making tests smaller.
- `http/` passes the whole `Deps` to every route factory, and every route calls
  `useCase(deps, …)`.

The negative consequence ADR 0010 named, "nothing stops a use case from asking for
more than it needs", is not the one that happened. The opposite did: every function
has to ask for what everything below it needs.

## Decision Drivers

- A helper's dependencies do not appear in the signatures of the functions that
  call it.
- Each module states its dependencies once, and the typecheck enforces them.
- The wiring stays plain code in `main.ts` that a reader can follow (ADR 0010).
- A test can still build a module over fakes.
- Works under type stripping: no decorators and no parameter properties.
- The change can be made one module at a time, with `pnpm verify` passing after
  each step.

## Considered Options

### Option A: Keep `fn(deps, input)`, and pass values to helpers

The use case reads what it needs at the top and passes plain values down; only
exported use cases take `deps`.

- Pro: no change to ADR 0010 and little churn.
- Pro: fixes the repeated reads and most long parameter lists.
- Con: every use case still lists, in its `Pick`, what its helpers need from the
  ports, so a new port in a leaf still changes the use case's signature and its
  callers'.
- Con: `http/` still passes `Deps` to every route, and every call still starts
  with `deps`.
- Con: a discipline, not a structure; hard to check automatically.

### Option B: One factory per module, closing over its dependencies

Each module in `app/` exports `create<Module>(deps)`. It returns the module's use
cases as an object of functions; the functions reach the ports through the closure.

- Pro: a module's dependencies are listed once, at its factory. A new port in a
  helper changes that factory and `main.ts`, nothing else.
- Pro: use cases take only their input; positional lists shrink.
- Pro: `http/` receives the use cases it calls, not `Deps`.
- Pro: one prompt of the assistant can be the same kind of object, built per prompt,
  instead of `ToolContext`.
- Con: every call site changes: about 35 in `http/` and 100 in the tests.
- Con: `main.ts` must build modules in order (sync after ingest), and a cycle
  between modules would have to be broken by moving code.

### Option C: Classes with constructor injection

- Pro: a familiar shape (`this.state`).
- Con: type stripping forbids parameter properties, so every dependency is declared
  as a field and assigned in the constructor.
- Con: a method passed as a callback (to a route or a job) loses `this` unless it is
  bound; closures have no such trap.
- Con: no gain over Option B in this codebase.

### Option D: One factory per use case

`createWidget = (deps) => (input) => …`

- Pro: each use case lists exactly its own dependencies.
- Con: `main.ts` would wire about 40 functions one by one.
- Con: helpers shared inside a module would again be passed their ports, which is
  the problem this ADR removes.

## Decision

Chosen: **Option B**. It is the only option that keeps a helper's dependencies out of
its callers' signatures (the first driver) while the wiring stays plain code in
`main.ts`. Option A is a subset of it and is applied inside each factory.

- **Factories.** Each module in `server/src/app/` exports one
  `create<Module>(deps)` and the type of what it returns. Its parameter lists the
  ports, settings and other modules it uses. Nothing inside a module takes a `deps`
  parameter: a helper that needs a port is defined in the factory's closure, and a
  helper that needs a value takes the value.

  ```ts
  // app/widgets.ts
  export function createWidgets(deps: Pick<Deps, "state" | "cache"> & { checks: Checks }) {
    const { state, cache, checks } = deps;
    async function create(input: NewWidget): Promise<Widget> { … }
    return { create, update, remove, preview, run };
  }
  export type Widgets = ReturnType<typeof createWidgets>;
  ```

- **Modules that use other modules** get them through the factory, and `main.ts`
  builds them in order: `createChecks` before `createWidgets` and the assistant,
  `createIngest` before `createSync`, `createJournal` and `createPrices`.
- **Use cases take one input.** A use case takes its input object, or an id and an
  input object; a longer positional list becomes an object.
- **`Deps` holds ports only.** `accounts` (configuration) is passed to the factories
  that use it. The sync trigger is built from the sync module and given to `http/`
  and the jobs; it is no longer a field of `Deps`, so nothing is assigned after
  construction. The assistant is built only when a model is configured:
  `assistant: Assistant | null`, so its code sees a non-null `Inference`.
- **`http/` gets use cases.** `main.ts` builds one object with every module and
  passes it to `createApp`; a route factory takes the modules it calls, not `Deps`.
- **The assistant builds one object per prompt**, holding what `ToolContext` holds
  now, with its tools as functions over it.
- **Enforced** by `server/test/architecture.test.ts`: in `app/`, only exported
  `create*` functions may take a parameter of type `Deps` or `Pick<Deps, …>`.

The rest of ADR 0010 stands: the layers, the ports, `main.ts` as the only place
that builds adapters, and the rejection of containers and `AsyncLocalStorage` for
dependencies.

## Consequences

- Positive: adding a port to a helper changes one factory and one line in
  `main.ts`, as ADR 0027's `Drawer` should have.
- Positive: a prompt reads the settings and the journal's span once, not once per
  widget; `sampleParams` takes the values it needs.
- Positive: `Deps` is a list of ports, fully built before anything uses it.
- Positive: `http/` depends on use cases only, so the layer rule could later forbid
  `http/` from importing `ports/` for anything but types.
- Negative: a large mechanical change: every exported function of `app/`, every
  route, and most tests. It is done module by module, each step its own commit with
  `pnpm verify` passing.
- Negative: a factory with many use cases is a long function. Pure helpers stay at
  the top level of the file and take values, so the closure holds only what touches
  a port.
- Negative: the order of construction in `main.ts` matters, and a cycle between
  modules would fail at startup until the shared code moves into its own module.
- Follow-up: tests build modules over `createTestDeps()`; a `createTestApp()`
  helper returns all modules for the HTTP tests.
- Follow-up: when this is accepted, ADR 0010's status becomes
  `accepted, amended by 0028`, and the spec's description of `app/` ("one function
  per use case") changes to one factory per module.
