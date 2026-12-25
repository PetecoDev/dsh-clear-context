import { randomUUID } from 'node:crypto'

export const name = 'dsh-clear-context'
export const inject = ['commands', 'sessions', 'tokenMeter']

const noHistory = { kind: 'success', text: 'Não há histórico de conversa para limpar.' }
const busy = { kind: 'error', text: 'A sessão está ocupada. Aguarde o fim do turno ou da compactação e tente /clear novamente.' }
const cancelled = { kind: 'error', text: 'Limpeza cancelada antes do corte.' }

function hasOpenWork(session) {
  for (let seq = session.seq - 1, checkTurn = true, checkCompact = true;
    seq >= 0 && (checkTurn || checkCompact); seq--) {
    const { type } = session.eventAt(seq)
    if (type === 'session/end-seed') return false
    if (checkTurn && type === 'turn/start') return true
    if (checkCompact && type === 'compaction/start') return true
    if (type === 'turn/end') checkTurn = false
    if (type === 'compaction/end') checkCompact = false
  }
  return false
}

function clearContext(ctx, { agent, rawInput, commandId, signal }) {
  if (rawInput.trim()) return { kind: 'error', text: 'Uso: /clear (sem argumentos).' }
  if (signal.aborted) return cancelled

  try {
    return agent.runMaintenance(async agentSignal => {
      if (signal.aborted || agentSignal.aborted) return cancelled
      const { session } = agent
      if (hasOpenWork(session)) return busy
      const nodes = session.surface.nodes
      const head = nodes.length ? session.eventAt(nodes[0]) : undefined
      const shadowedSeqs = nodes.slice(head?.type === 'system/message' ? 1 : 0)
      if (!shadowedSeqs.length) return noHistory
      if (shadowedSeqs.length === 1) {
        const event = session.eventAt(shadowedSeqs[0])
        if (event?.type === 'user/message' && event.data.source.kind === 'compact-checkpoint'
          && event.data.content.length === 0) return noHistory
      }

      const start = shadowedSeqs[0]
      const end = shadowedSeqs.at(-1)
      const measured = ctx.tokenMeter.measure(session).nodes.slice(nodes.length - shadowedSeqs.length)
      if (measured.length !== shadowedSeqs.length || measured.some((node, i) => node.seq !== shadowedSeqs[i])) {
        throw new Error('O medidor de tokens não corresponde ao histórico ativo.')
      }
      const shadowedTokenCount = measured.reduce((total, node) => total + node.heuristicTokens, 0)
      const compactionId = randomUUID()
      const sourceCommandId = commandId
      const lifecycle = { compactionId, sourceCommandId, turn: null }
      const startSeq = session.seq
      if (signal.aborted || agentSignal.aborted) return cancelled

      const [, summary] = session.append([
        ['compaction/start', lifecycle],
        ['compaction/summary', {
          compactionId, sourceCommandId, summary: [], shadowedSeqs, shadowedTokenCount,
          shadowedRange: { start, end }, provider: 'local', model: 'none',
        }],
        ['user/message', {
          id: randomUUID(), role: 'user', content: [],
          source: { kind: 'compact-checkpoint', compactionId, sourceCommandId },
        }, {
          surfaceOp: { op: 'replace', startSeq: start, endSeq: end },
          sourceEventSeqs: [startSeq, startSeq + 1, ...shadowedSeqs],
        }],
        ['compaction/end', lifecycle],
      ])

      try {
        if (!await ctx.sessions.flush(session)) {
          return { kind: 'error', text: 'Contexto limpo em memória; não há persistência ativa para salvar o corte.' }
        }
      } catch {
        return { kind: 'error', text: 'Contexto limpo em memória, mas o DSH não conseguiu salvar o corte.' }
      }
      return { kind: 'success', text: 'Contexto da conversa limpo. O chat foi preservado.', sourceEventSeq: summary.seq }
    })
  } catch {
    return busy
  }
}

export function apply(ctx) {
  const active = new Set()
  ctx.effect(function* () {
    yield async () => { await Promise.allSettled(active) }
    yield ctx.commands.register({
      definitionId: '@local/dsh-clear-context',
      name: 'clear',
      description: 'Limpa o histórico no contexto do modelo sem abrir outro chat',
      handler(invocation) {
        const operation = Promise.resolve(clearContext(ctx, invocation))
        active.add(operation)
        const retire = () => { active.delete(operation) }
        void operation.then(retire, retire)
        return operation
      },
    })
  }, 'clear command lifecycle')
}
