import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { handleCompile } from '../src/studio/compile.ts'
import { ModelUnavailableError } from '../src/studio/model.ts'

function request(body) {
  return Readable.from([Buffer.from(JSON.stringify(body))])
}

function response() {
  const state = { status: 0, chunks: [], ended: false }
  return {
    state,
    writeHead(status) { state.status = status },
    write(chunk) { state.chunks.push(String(chunk)); return true },
    end(chunk) { if (chunk !== undefined) state.chunks.push(String(chunk)); state.ended = true },
    on() { return this },
    get headersSent() { return state.status !== 0 },
    text() { return state.chunks.join('') },
  }
}

function portReturning(text) {
  return {
    async prepare() {
      return {
        config: { provider: 'p', model: 'm' },
        stream: () => (async function* () {
          yield { type: 'text-delta', index: 0, text }
        })(),
      }
    },
  }
}

const VALID = '---\nname: compiled-skill\ndescription: 编译出来的技能。\n---\n\n# Compiled\n'

function deps(root, overrides = {}) {
  return {
    port: portReturning(VALID),
    route: () => ({ provider: 'p', model: 'm' }),
    skillsDir: root,
    maxBodyBytes: 64 * 1024,
    maxSkillFileBytes: 256 * 1024,
    timeoutMs: 5_000,
    announce() {},
    logger: { warn() {} },
    ...overrides,
  }
}

test('compile generates, validates, writes, and announces', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  let announced = 0
  try {
    const res = response()
    await handleCompile(request({ transcript: '# chat' }), res, deps(root, { announce: () => { announced += 1 } }))
    const text = res.text()
    assert.ok(text.includes('"step":"generate","status":"done"'))
    assert.ok(text.includes('"step":"validate","status":"done"'))
    assert.ok(text.includes('"step":"write","status":"done"'))
    assert.ok(text.includes('event: result'))
    assert.ok(text.includes('"slug":"compiled-skill"'))
    assert.ok(text.includes('data: [DONE]'))
    assert.equal(announced, 1)
    assert.ok((await readFile(join(root, 'compiled-skill', 'SKILL.md'), 'utf8')).includes('# Compiled'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('generation uses the caller-supplied system prompt', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  let system
  const port = {
    async prepare() {
      return {
        config: { provider: 'p', model: 'm' },
        stream: (options) => {
          system = options.system
          return (async function* () { yield { type: 'text-delta', index: 0, text: VALID } })()
        },
      }
    },
  }
  try {
    const res = response()
    await handleCompile(request({ transcript: '# chat' }), res, deps(root, {
      port, systemPrompt: '基础契约\n\n## 技能撰写规范（yao-meta-skill）',
    }))
    assert.ok(system.startsWith('基础契约'))
    assert.ok(system.includes('yao-meta-skill'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('content bypasses generation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const res = response()
    await handleCompile(request({ content: VALID }), res, deps(root, {
      port: { async prepare() { throw new Error('must not be called') } },
    }))
    assert.ok(res.text().includes('"step":"generate","status":"skipped"'))
    assert.ok(res.text().includes('event: result'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('an existing slug is a name_conflict until overwrite is set', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const first = response()
    await handleCompile(request({ content: VALID }), first, deps(root))
    assert.ok(first.text().includes('event: result'))
    const conflict = response()
    await handleCompile(request({ content: VALID }), conflict, deps(root))
    assert.ok(conflict.text().includes('"code":"name_conflict"'))
    const overwrite = response()
    await handleCompile(request({ content: VALID, overwrite: true }), overwrite, deps(root))
    assert.ok(overwrite.text().includes('event: result'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('invalid frontmatter triggers one repair retry', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  let calls = 0
  const port = {
    async prepare() {
      calls += 1
      const text = calls === 1 ? '# no frontmatter' : VALID
      return {
        config: { provider: 'p', model: 'm' },
        stream: () => (async function* () { yield { type: 'text-delta', index: 0, text } })(),
      }
    },
  }
  try {
    const res = response()
    await handleCompile(request({ transcript: '# chat' }), res, deps(root, { port }))
    assert.equal(calls, 2)
    assert.ok(res.text().includes('event: result'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a still-invalid product ends at the validate phase with the raw text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const res = response()
    await handleCompile(request({ transcript: '# chat' }), res, deps(root, {
      port: portReturning('# still invalid'),
    }))
    assert.ok(res.text().includes('"step":"validate","status":"error"'))
    assert.ok(res.text().includes('invalid_frontmatter'))
    assert.ok(res.text().includes('# still invalid'))
    assert.equal(res.text().includes('data: [DONE]'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('model failures use the shared provider and model wire codes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const provider = response()
    await handleCompile(request({ transcript: '# chat' }), provider, deps(root, {
      port: { async prepare() { throw new Error('401 unauthorized') } },
    }))
    assert.ok(provider.text().includes('provider_error'))
    assert.equal(provider.text().includes('internal_error'), false)

    const unavailable = response()
    await handleCompile(request({ transcript: '# chat' }), unavailable, deps(root, {
      route: () => { throw new ModelUnavailableError() },
    }))
    assert.ok(unavailable.text().includes('model_not_configured'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a filesystem write failure is reported at the write phase', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  const blocker = join(root, 'not-a-directory')
  try {
    await writeFile(blocker, 'occupied', 'utf8')
    const res = response()
    await handleCompile(request({ content: VALID }), res, deps(blocker))
    const text = res.text()
    assert.ok(text.includes('"step":"write","status":"error"'))
    assert.ok(text.includes('write_error'))
    assert.equal(text.includes('data: [DONE]'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a missing transcript and content is bad_request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-compile-'))
  try {
    const res = response()
    await handleCompile(request({}), res, deps(root))
    assert.equal(res.state.status, 400)
    assert.ok(res.text().includes('bad_request'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
