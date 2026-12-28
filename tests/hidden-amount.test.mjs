import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const nativeRequire = createRequire(import.meta.url);

function mount() {
  let state;
  const mod = { exports: {} };
  const filename = fileURLToPath(new URL('../src/components/finance/hidden-amount.tsx', import.meta.url));
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX }, fileName: filename,
  }).outputText;
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: (id) => {
    // Minimal hook adapter to invoke the real component's click handler and
    // rerender. This is a component logic test, not a browser hydration test.
    if (id === 'react') return { useState: (initial) => {
      if (state === undefined) state = initial;
      return [state, (next) => { state = typeof next === 'function' ? next(state) : next; }];
    } };
    if (id === 'lucide-react') return {
      Eye: (props) => createElement('svg', { ...props, 'data-icon': 'eye' }),
      EyeOff: (props) => createElement('svg', { ...props, 'data-icon': 'eye-off' }),
    };
    return nativeRequire(id);
  } }, { filename });
  return () => mod.exports.HiddenAmount({ value: 'Rs. 125,000', label: 'Collection' });
}

function findButton(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'button') return node;
  for (const child of [node.props?.children].flat(Infinity)) {
    const found = findButton(child);
    if (found) return found;
  }
  return null;
}

test('collection amount is hidden by default with an accessible show button', () => {
  const tree = mount()();
  const html = renderToStaticMarkup(tree);
  assert.ok(!html.includes('125,000'));
  assert.ok(html.includes('Amount hidden'));
  assert.ok(html.includes('data-icon="eye"'));
  const button = findButton(tree);
  assert.equal(button.props.type, 'button');
  assert.equal(button.props['aria-label'], 'Show collection amount');
  assert.equal(button.props['aria-pressed'], false);
});

test('eye click reveals amount; next click hides it; a new mount starts hidden', () => {
  const render = mount();
  findButton(render()).props.onClick();
  let tree = render();
  assert.ok(renderToStaticMarkup(tree).includes('Rs. 125,000'));
  assert.equal(findButton(tree).props['aria-label'], 'Hide collection amount');
  assert.equal(findButton(tree).props['aria-pressed'], true);
  assert.ok(renderToStaticMarkup(tree).includes('data-icon="eye-off"'));
  findButton(tree).props.onClick();
  tree = render();
  assert.ok(!renderToStaticMarkup(tree).includes('125,000'));
  assert.ok(!renderToStaticMarkup(mount()()).includes('125,000'));
});
