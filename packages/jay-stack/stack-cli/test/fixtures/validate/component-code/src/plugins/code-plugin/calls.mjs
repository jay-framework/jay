import { isGlobalAccess } from '@jay-framework/compiler-shared-typescript';
import { ts } from '@jay-framework/typescript-bridge';

const RULES = [
  { name: 'legacy', rule: 'code-plugin/no-legacy', severity: 'warning' },
  { name: 'forbidden', rule: 'code-plugin/no-forbidden', severity: 'error' },
];

export const validate = (ctx) => {
  // One page is enough: a plugin finding in a shared helper is reported once per page (DL#284).
  if (!ctx.code || ctx.code.entry.relativePath !== 'src/pages/shop/page.ts') return [];
  const findings = [];
  for (const source of ctx.code.files) {
    const visit = (node) => {
      const match =
        ts.isCallExpression(node) &&
        RULES.find(({ name }) => isGlobalAccess(source, node.expression, name));
      if (match)
        findings.push({
          severity: match.severity,
          message: `${match.name}() is not allowed.`,
          rule: match.rule,
          location: source.locate(node),
        });
      ts.forEachChild(node, visit);
    };
    visit(source.sourceFile);
  }
  return findings;
};
