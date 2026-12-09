import assert from 'node:assert/strict';
import test from 'node:test';
import { dependencies, forbidden, compare } from './check.mjs';

test('encontra imports, reexports, tipos, require e import dinâmico sem ler comentários como código', () => {
  const found = dependencies(`
    // import x from 'fake';
    const prompt = "import x from 'prompt'";
    import type { A } from '../infrastructure/config.js';
    export { b } from './b.js';
    type C = import('./c.js').C;
    import('node:fs'); require('node:path'); import(variable);
  `, 'fixture.ts');
  assert.deepEqual(found, ['./b.js', './c.js', '../infrastructure/config.js', '<dynamic>', 'node:fs', 'node:path'].sort());
});

test('camadas internas não dependem de infraestrutura, composição ou efeitos de IO', () => {
  for (const dependency of ['../../infrastructure/config.js', '../../cli/run.js', '../../bootstrap/voice-model.js', 'node:sqlite', 'node:fs', 'node:child_process', '<dynamic>']) {
    assert.equal(forbidden('src/application/voice/example.ts', dependency), true, dependency);
  }
  assert.equal(forbidden('src/domain/example.ts', '../application/x.js'), true);
  assert.equal(forbidden('src/domain/example.ts', 'node:fs'), true);
  assert.equal(forbidden('src/application/voice/example.ts', '../../domain/voice.js'), false);
  assert.equal(forbidden('src/application/voice/example.ts', '../memory/work-log.js'), false);
  assert.equal(forbidden('src/domain/example.ts', './voice.js'), false);
  assert.equal(forbidden('src/domain/example.ts', 'node:crypto'), false);
  assert.equal(forbidden('src/infrastructure/audio/example.ts', '../../bootstrap/x.js'), true);
});

test('novas violações falham e exceções resolvidas devem sair da lista', () => {
  assert.deepEqual(compare(['old', 'new'], ['old', 'fixed']), { added: ['new'], removed: ['fixed'] });
});
