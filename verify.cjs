const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const fromDsh = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
const load = name => import(pathToFileURL(fromDsh.resolve(name)).href)

async function main() {
  const [{ Context }, { CommandRuntime }, { Session, KNOWN_SESSION_EVENT_TYPES }, format, { apply }] = await Promise.all([
    load('@deepseek-ai/cordis'), load('@deepseek-ai/dsh-commands'), load('@deepseek-ai/dsh-session'),
    load('@deepseek-ai/dsh-session-format-v3-to-v4'), import('./index.js'),
  ])
  const root = new Context()
  const commands = new CommandRuntime(root)
  const session = Session.create('clear-verification', [], { version: 4, id: 'clear-verification', createdAt: Date.now(), isSeeded: false, delegationDepth: 0 })
  session.append('turn/start', { turn: 1 })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('system/message', { turn: 1, step: 1, message: { id: 'system', role: 'system', source: { kind: 'system-prompt' }, content: [{ type: 'text', text: 'System baseline' }] } }, { surfaceOp: 'append' })
  const user = (id, text) => session.append('user/message', { id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }, { surfaceOp: 'append' })
  const old = user('old', 'PRE_CLEAR_CANARY')
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  let flushed = 0
  let disposers = []
  apply({ commands, sessions: { async flush(target) { assert.equal(target, session); flushed++; return true } },
    tokenMeter: { measure: target => ({ nodes: target.surface.nodes.map(seq => ({ seq, heuristicTokens: 10 })) }) },
    effect: callback => { disposers = [...callback()] },
  })
  let active = false
  const agent = { id: session.id, session, ctx: root, asyncUnused: false, runMaintenance(job) {
    if (active) throw new Error('busy')
    return job(new AbortController().signal)
  } }
  const execute = line => commands.execute(agent, line, [], new AbortController().signal)
  assert.ok(commands.list(agent).some(command => command.name === 'clear'))
  assert.equal((await execute('/clear unexpected')).result.kind, 'error')
  active = true
  assert.equal((await execute('/clear')).result.kind, 'error')
  active = false
  assert.equal(flushed, 0)
  assert.ok(session.deriveMessages().some(message => message.id === 'old'))
  assert.equal((await execute('/clear')).result.kind, 'success')
  assert.equal(flushed, 1)
  assert.equal(session.id, 'clear-verification')
  assert.equal(session.eventAt(old.seq).data.content[0].text, 'PRE_CLEAR_CANARY')
  assert.deepEqual(session.deriveMessages().map(message => [message.role, message.content.length]), [['system', 1], ['user', 0]])
  assert.equal((await execute('/clear')).result.kind, 'success')
  assert.equal(flushed, 1)
  user('new', 'POST_CLEAR_CANARY')
  const artifact = JSON.parse(JSON.stringify({ header: session.header, inheritedEventCount: 0, events: session.snapshotEvents() }))
  format.restoreReleasedV4Artifact(artifact, KNOWN_SESSION_EVENT_TYPES)
  const restored = Session.fromRestore(session.id, artifact.events, artifact.header, 0, 'detached')
  assert.deepEqual(restored.deriveMessages().flatMap(message => message.content.map(block => block.text)), ['System baseline', 'POST_CLEAR_CANARY'])
  for (const dispose of disposers.reverse()) await dispose()
  assert.equal(commands.find(agent, 'clear'), undefined)
  console.log('PASS: command admission, busy/arguments, same session, empty marker, no prior text, repeat, V4 validation and restore, cleanup')
}
main().catch(error => { console.error(error.stack); process.exitCode = 1 })
