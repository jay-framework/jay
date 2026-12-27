# Validating Component Code

A validator can check the component's TypeScript or JavaScript, alone or together with the jay-html. `jay-stack validate` parses the code once and gives every validator the same result in `ctx.code`. Do not read the files yourself, and do not match code with regular expressions: they also match comments and strings, and miss renamed variables.

For how to declare and export a validator, see [validation.md](validation.md).

## Setup

Add these to `peerDependencies` (and `devDependencies`), next to `@jay-framework/compiler-shared`:

- `@jay-framework/compiler-shared-typescript`: the helpers below, and the type of `ctx.code`
- `@jay-framework/typescript-bridge`: the TypeScript API (`ts.isCallExpression`, …)

Import them only from files that `lib/tools.ts` exports. Reached from `lib/index.ts`, they pull the compiler into the production bundle, and `validate-plugin` fails.

## What `ctx.code` contains

`ctx.code` is `undefined` when the jay-html has no component file. Otherwise:

- **`ctx.code.entry`**: the component's own file, `<name>.ts` next to the jay-html, else `page.ts`
- **`ctx.code.files`**: `entry`, then every `.ts` / `.js` file it imports by relative path, also through other files. Packages and path aliases (`@/x`) are not followed.

Each file is a `ParsedSource`:

| Member         | Use                                     |
| -------------- | --------------------------------------- |
| `sourceFile`   | The TypeScript syntax tree              |
| `text`         | The source text                         |
| `relativePath` | Path from the project root              |
| `locate(node)` | The `location` of a finding at `node`   |
| `resolver`     | Name bindings; prefer the helpers below |

There is no type checker: you see syntax and names, not types.

## Helpers

| Helper                                      | Answers                                                                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `interactiveConstructors(source)`           | The functions given to `.withInteractive(…)` or `makeJayComponent(render, …)`: the code that runs in the browser |
| `isGlobalAccess(source, node, name, path?)` | Is this the global `name` (or `name.path`)? `window.alert` is `alert`; a local `alert` is not                    |
| `refAccess(source, node, constructor)`      | The ref path, such as `['items', 'title']`, or `undefined` if it is not a ref. Follows `.find(…)`                |
| `isParam(source, node, param)`              | Is this the parameter `param`?                                                                                   |
| `resolveKnown(source, node)`                | What an expression refers to: `root` (a function, import, parameter, global, …) and property `path`              |

They follow aliases and destructuring. **Unknown means silent:** when a value is not certain, for example because the variable is assigned again, they answer `undefined` or `false`. Do the same in your own code, so that a warning is always worth reading. A property read from an object with a spread (`{ ...defaults }`) is unknown too, unless it is written after the spread.

**Crashes name the code.** If your validator throws, `jay-stack validate` reports `Validator "<plugin>/<name>" threw at src/lib/file.ts:12: …` when the crash happened inside the helpers. To get the same for your own walk, wrap the work on a node in `analyzingNode(node, () => …)` from `@jay-framework/compiler-shared-typescript`. Validators run over every file the page imports, so expect any valid JS/TS shape.

## Example: no `alert()` in interactive code

```typescript
import type { JayHtmlValidationFinding, JayHtmlValidatorFn } from '@jay-framework/compiler-shared';
import { interactiveConstructors, isGlobalAccess } from '@jay-framework/compiler-shared-typescript';
import { ts } from '@jay-framework/typescript-bridge';

export const validate: JayHtmlValidatorFn = (ctx) => {
  const source = ctx.code?.entry;
  if (!source) return [];
  const findings: JayHtmlValidationFinding[] = [];

  for (const constructor of interactiveConstructors(source)) {
    ts.forEachChild(constructor, function visit(node) {
      if (ts.isCallExpression(node) && isGlobalAccess(source, node.expression, 'alert'))
        findings.push({
          severity: 'warning',
          message: 'alert() blocks the page.',
          suggestion: 'Show the message in the jay-html, driven by ViewState.',
          rule: 'my-plugin/no-alert',
          location: source.locate(node),
        });
      ts.forEachChild(node, visit);
    });
  }
  return findings;
};
```

## Reporting

Give each finding in code a `rule` and a `location`:

- **`location`** makes `validate` report the code file and line instead of the jay-html. If the fix belongs in the jay-html, name that file in the message (`ctx.filePath`).
- **`rule`** is `<prefix>/<rule>`. Use the key of your `jay-validations` settings as the prefix, so a rule has one name everywhere.

With both set, a developer can suppress a **warning** with a comment on the line or the line above. `validate` handles the comment and adds the hint to your message:

```typescript
alert('Saved'); // jay-allow: my-plugin/no-alert
```

An `error` cannot be suppressed. Use it only for code that is always wrong.

A validator runs once per jay-html. If several pages import one helper file, a finding from `ctx.code.files` in that helper is reported once per page.
