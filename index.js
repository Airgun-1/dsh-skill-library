/**
 * 技能库 —— Host 半侧。
 *
 * 职责：
 *  - 持久化技能库状态（每个技能的开关、作用对话，以及每个对话的调用方式）；
 *  - 通过 `ctx.skills` 读出当前技能目录（名称 + 介绍 + 来源 + 路径）；
 *  - 用 `ctx.tools.guard` 把开关落到 `skill` 工具上：关闭的技能、限定其它对话的技能、
 *    手动模式下未勾选的技能都会被拒绝；
 *  - 给模型追加一段极短的「技能库状态」提示，避免它去调已经关闭的技能；
 *  - 为浏览器半侧提供私有 HTTP 接口 `POST /skill-library/api`（与面板同源）。
 *
 * 说明：技能本体仍由 DSH 原生 skill 体系扫描（~/.dsh/skills、项目 .dsh/skills），
 * 本插件只做「库」这一层的管理，不搬动技能文件。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'skill-library'
export const inject = ['tools', 'webServer', 'systemPrompt']

/** 状态文件版本，结构变化时递增。 */
const STATE_VERSION = 1
/** 面板使用的私有接口路径。 */
const API_PATH = '/skill-library/api'
/** 单次请求体上限。 */
const MAX_BODY_BYTES = 256 * 1024

/** `$DSH_HOME`，缺省回退 `~/.dsh`。 */
function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/** 状态文件路径。 */
function stateFile() {
  return join(dshHome(), 'skill-library', 'state.json')
}

/** 读入状态；损坏时退回空状态而不是让插件起不来。 */
function loadState() {
  const empty = { version: STATE_VERSION, skills: {}, sessions: {} }
  try {
    const file = stateFile()
    if (!existsSync(file)) return empty
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (!parsed || typeof parsed !== 'object') return empty
    return {
      version: STATE_VERSION,
      skills: typeof parsed.skills === 'object' && parsed.skills !== null ? parsed.skills : {},
      sessions: typeof parsed.sessions === 'object' && parsed.sessions !== null ? parsed.sessions : {},
    }
  } catch {
    return empty
  }
}

/** 原子写入状态。 */
function saveState(state) {
  const file = stateFile()
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  renameSync(temp, file)
}

/** 取一个技能的管理条目，缺省视为「开启 / 全部对话」。 */
function entryOf(state, skillName) {
  const entry = state.skills[skillName]
  if (!entry || typeof entry !== 'object') return { enabled: true, scope: 'all' }
  return {
    enabled: entry.enabled !== false,
    scope: typeof entry.scope === 'string' && entry.scope ? entry.scope : 'all',
  }
}

/** 取一个对话的调用方式，缺省为「自动」。 */
function sessionOf(state, sessionId) {
  const session = sessionId ? state.sessions[sessionId] : undefined
  if (!session || typeof session !== 'object') return { mode: 'auto', skills: [] }
  return {
    mode: session.mode === 'manual' ? 'manual' : 'auto',
    skills: Array.isArray(session.skills) ? session.skills.filter((value) => typeof value === 'string') : [],
  }
}

/** 拒绝原因：该技能对这个对话是否可用。 */
function denialReason(state, skillName, sessionId) {
  const entry = entryOf(state, skillName)
  if (!entry.enabled) {
    return `技能库已关闭技能 "${skillName}"。请先在「技能库」面板把它打开，再调用。`
  }
  if (entry.scope !== 'all' && entry.scope !== sessionId) {
    return `技能 "${skillName}" 在技能库中只对另一个对话开放，当前对话不可用。`
  }
  const session = sessionOf(state, sessionId)
  if (session.mode === 'manual' && !session.skills.includes(skillName)) {
    return `当前对话使用「手动选择」模式，未勾选技能 "${skillName}"。请在「技能库」勾选后再调用，或把调用方式切回「自动」。`
  }
  return undefined
}

/** 从请求里读出 JSON 请求体。 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error instanceof Error ? error : new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', (error) => reject(error instanceof Error ? error : new Error('读取请求失败')))
  })
}

/**
 * 技能介绍的中文默认文案：按技能名补充到 descriptions.zh.json 即可扩展；
 * 未收录的技能回退到技能自带的 description。
 */
function loadChineseDescriptions() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('./descriptions.zh.json', import.meta.url), 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** 合法的技能名（kebab-case）。 */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * 插件入口。
 * @param ctx Cordis 上下文。
 */
export function apply(ctx) {
  const state = loadState()
  const chineseDescriptions = loadChineseDescriptions()
  let flushScheduled = false

  const persist = () => {
    if (flushScheduled) return
    flushScheduled = true
    queueMicrotask(() => {
      flushScheduled = false
      try {
        saveState(state)
      } catch (error) {
        ctx.logger?.warn?.(`技能库状态写入失败：${error instanceof Error ? error.message : String(error)}`)
      }
    })
  }

  // ── 调用守卫 ────────────────────────────────────────────────────────────
  ctx.effect(() => ctx.tools.guard((execution) => {
    if (execution.name !== 'skill') return undefined
    const args = execution.arguments
    const skillName = args && typeof args === 'object' && typeof args.name === 'string' ? args.name : undefined
    if (!skillName) return undefined
    const sessionId = execution.agent === undefined ? '' : String(execution.agent.id)
    return denialReason(state, skillName, sessionId)
  }))

  // ── 用户直接输入 `/技能名` 的拦截 ────────────────────────────────────────
  // `disable-model-invocation` 的技能只能由 `/名称` 触发，这条路径不经过 skill 工具，
  // 因此在步骤组装完成后替换掉被关闭技能的注入内容，保持「关闭」语义一致。
  ctx.effect(() => ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (!decision || decision.kind !== 'enter') return decision
    const sessionId = payload && payload.agent ? String(payload.agent.id) : ''
    let changed = false
    const messages = decision.messages.map((message) => {
      const source = message && message.source
      if (!source || source.kind !== 'skill-invocation' || typeof source.name !== 'string') return message
      const reason = denialReason(state, source.name, sessionId)
      if (reason === undefined) return message
      changed = true
      return {
        ...message,
        content: [{ type: 'text', text: `技能库：${reason}` }],
      }
    })
    return changed ? { ...decision, messages } : decision
  }))

  // ── 模型可见的库状态提示 ────────────────────────────────────────────────
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'skill-library',
    order: 120,
    text: (context) => {
      const scopeAgent = context?.scope
      const sessionId = scopeAgent && typeof scopeAgent === 'object' && typeof scopeAgent.id === 'string'
        ? scopeAgent.id
        : ''
      if (!sessionId) return ''
      const closed = []
      for (const skillName of Object.keys(state.skills)) {
        const entry = entryOf(state, skillName)
        if (!entry.enabled) closed.push(`${skillName}（已关闭）`)
        else if (entry.scope !== 'all' && entry.scope !== sessionId) closed.push(`${skillName}（仅限其它对话）`)
      }
      const session = sessionOf(state, sessionId)
      if (session.mode === 'manual' && session.skills.length > 0) {
        return [
          '技能库：本对话为「手动选择」模式。模型可调用：',
          session.skills.join('、'),
          closed.length > 0 ? `；不可调用：${closed.join('、')}。` : '。',
        ].join('')
      }
      if (session.mode === 'manual' && session.skills.length === 0) {
        return '技能库：本对话为「手动选择」模式，宿主尚未勾选任何技能。不要调用 skill 工具，先请宿主在「技能库」中勾选。'
      }
      if (closed.length > 0) {
        return `技能库：以下技能在技能库中不可用，不要调用：${closed.join('、')}。`
      }
      return ''
    },
  }))

  // ── 面板接口 ────────────────────────────────────────────────────────────
  const skillItems = async (body) => {
    const skills = ctx.get('skills')
    if (!skills) return []
    const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
    const cwd = typeof body?.cwd === 'string' && body.cwd ? body.cwd : undefined
    const agents = ctx.get('agents')
    const agent = sessionId && agents ? agents.get(sessionId) : undefined
    const options = agent !== undefined ? { scope: agent, cwd } : { cwd }
    const list = await skills.list(options)
    return list.map((summary) => {
      const entry = entryOf(state, summary.name)
      return {
        name: summary.name,
        description: chineseDescriptions[summary.name] ?? summary.description,
        whenToUse: summary.whenToUse ?? '',
        source: summary.source,
        provider: summary.provider,
        path: summary.path ?? '',
        modelInvocable: summary.invocation?.modelInvocable !== false,
        userInvocable: summary.invocation?.userInvocable !== false,
        enabled: entry.enabled,
        scope: entry.scope,
      }
    })
  }

  const snapshot = async (body) => {
    const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
    const items = await skillItems(body)
    const session = sessionOf(state, sessionId)
    return {
      ok: true,
      skills: items,
      sessionId,
      mode: session.mode,
      selected: session.skills,
    }
  }

  const toggle = async (body) => {
    const skillName = body?.name
    if (typeof skillName !== 'string' || !SKILL_NAME.test(skillName)) return { ok: false, error: '技能名不合法' }
    const enabled = body?.enabled !== false
    const current = entryOf(state, skillName)
    state.skills[skillName] = { ...current, enabled }
    persist()
    return { ok: true, name: skillName, enabled, scope: current.scope }
  }

  const setScope = async (body) => {
    const skillName = body?.name
    if (typeof skillName !== 'string' || !SKILL_NAME.test(skillName)) return { ok: false, error: '技能名不合法' }
    const requested = body?.scope
    const scope = typeof requested === 'string' && requested ? requested : 'all'
    const current = entryOf(state, skillName)
    state.skills[skillName] = { ...current, scope }
    persist()
    return { ok: true, name: skillName, scope, enabled: current.enabled }
  }

  const setMode = async (body) => {
    const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
    if (!sessionId) return { ok: false, error: '缺少对话标识' }
    const mode = body?.mode === 'manual' ? 'manual' : 'auto'
    const current = sessionOf(state, sessionId)
    state.sessions[sessionId] = { mode, skills: current.skills }
    persist()
    return { ok: true, sessionId, mode, selected: current.skills }
  }

  const setSelected = async (body) => {
    const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
    if (!sessionId) return { ok: false, error: '缺少对话标识' }
    const skillName = body?.name
    if (typeof skillName !== 'string' || !SKILL_NAME.test(skillName)) return { ok: false, error: '技能名不合法' }
    const current = sessionOf(state, sessionId)
    const next = new Set(current.skills)
    if (body?.selected === true) next.add(skillName)
    else next.delete(skillName)
    state.sessions[sessionId] = { mode: current.mode === 'manual' ? 'manual' : current.mode, skills: [...next] }
    persist()
    return { ok: true, sessionId, selected: [...next] }
  }

  const createSkill = async (body) => {
    const skillName = body?.name
    if (typeof skillName !== 'string' || !SKILL_NAME.test(skillName)) {
      return { ok: false, error: '技能名必须是 kebab-case（小写字母、数字、连字符）' }
    }
    const description = typeof body?.description === 'string' ? body.description.trim() : ''
    if (!description) return { ok: false, error: '介绍不能为空' }
    const instructions = typeof body?.body === 'string' ? body.body.trim() : ''
    const cwd = typeof body?.cwd === 'string' && body.cwd ? body.cwd : ''
    const home = cwd ? join(cwd, '.dsh', 'skills') : join(dshHome(), 'skills')
    const directory = join(home, skillName)
    const file = join(directory, 'SKILL.md')
    if (existsSync(file)) return { ok: false, error: `技能 ${skillName} 已存在` }
    mkdirSync(directory, { recursive: true })
    const content = [
      '---',
      `name: ${skillName}`,
      `description: ${JSON.stringify(description)}`,
      '---',
      '',
      instructions || description,
      '',
    ].join('\n')
    writeFileSync(file, content, 'utf8')
    return { ok: true, name: skillName, path: file }
  }

  const operations = {
    snapshot,
    toggle,
    scope: setScope,
    mode: setMode,
    select: setSelected,
    create: createSkill,
  }

  const handler = async (req, res) => {
    const send = (status, payload) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify(payload))
    }
    try {
      if (req.method !== 'POST') {
        send(405, { ok: false, error: '只接受 POST' })
        return
      }
      let origin
      try {
        origin = ctx.webServer.getOrigin()
      } catch {
        origin = undefined
      }
      const requestOrigin = req.headers.origin
      if (origin && requestOrigin && requestOrigin !== origin) {
        send(403, { ok: false, error: '来源不被接受' })
        return
      }
      const body = await readJsonBody(req)
      const operation = operations[body?.op]
      if (typeof operation !== 'function') {
        send(400, { ok: false, error: `未知操作：${String(body?.op)}` })
        return
      }
      send(200, await operation(body))
    } catch (error) {
      send(500, { ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: API_PATH, handler }))
}