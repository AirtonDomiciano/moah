import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Parse TypeScript rather than matching text: comments and prompt strings are data.
export function dependencies(text, filename) {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
  const imports = new Set();
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.add(node.moduleSpecifier.text);
    }
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const first = node.arguments[0];
      imports.add(first && ts.isStringLiteral(first) ? first.text : '<dynamic>');
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      imports.add(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return [...imports].sort();
}

export function forbidden(file, dependency) {
  const layer = file.split('/')[1];
  const target = dependency.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file), dependency)) : dependency;
  if (layer === 'domain') return dependency.startsWith('.') ? !target.startsWith('src/domain/') : dependency !== 'node:crypto';
  if (layer === 'application') {
    if (dependency.startsWith('.')) return !target.startsWith('src/domain/') && !target.startsWith('src/application/');
    return dependency !== 'node:crypto';
  }
  if (layer === 'infrastructure') return target.startsWith('src/cli/') || target.startsWith('src/bootstrap/') || dependency === '<dynamic>';
  return false;
}

export function violations(root) {
  const result = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.name.endsWith('.ts')) {
        const file = path.relative(root, absolute).split(path.sep).join('/');
        for (const dependency of dependencies(fs.readFileSync(absolute, 'utf8'), file)) {
          if (forbidden(file, dependency)) result.push(`${file} -> ${dependency}`);
        }
      }
    }
  }
  walk(path.join(root, 'src'));
  return result.sort();
}

export function compare(actual, baseline) {
  return {
    added: actual.filter(edge => !baseline.includes(edge)),
    removed: baseline.filter(edge => !actual.includes(edge)),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const baseline = JSON.parse(fs.readFileSync(new URL('./legacy-dependencies.json', import.meta.url), 'utf8'));
  const { added, removed } = compare(violations(root), baseline);
  if (added.length || removed.length) {
    for (const edge of added) console.error(`Dependência proibida: ${edge}`);
    for (const edge of removed) console.error(`Remova a exceção já resolvida: ${edge}`);
    process.exitCode = 1;
  } else {
    console.log(`Arquitetura verificada; ${baseline.length} dependências legadas explícitas. Novas exceções exigem revisão arquitetural.`);
  }
}
