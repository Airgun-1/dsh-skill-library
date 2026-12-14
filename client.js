/**
 * 技能库 —— 浏览器半侧。
 *
 * 在左侧边栏注册「技能库」入口，在主区域渲染技能库面板：
 *  - 每个技能一张卡片：名称、介绍、来源、单项开关；
 *  - 作用范围：全部对话 / 仅当前对话；
 *  - 调用方式：自动（模型按情况调用）/ 手动（宿主勾选）；
 *  - 全部读写都走同源私有接口 `POST /skill-library/api`（Host 半侧实现）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-skill-library',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const API = '/skill-library/api'
    const PANEL_ID = 'skill-library'

    /** 调用 Host 半侧接口。 */
    async function call(op, payload) {
      const response = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op, ...(payload || {}) }),
      })
      if (!response.ok) throw new Error(`接口返回 ${response.status}`)
      const data = await response.json()
      if (!data || data.ok !== true) throw new Error((data && data.error) || '操作失败')
      return data
    }

    function errorText(error) {
      return error instanceof Error ? error.message : String(error)
    }

    const SOURCE_LABELS = {
      'project-dsh': '项目',
      'project-agents': '项目',
      'user-dsh': '用户',
      'user-agents': '用户',
      bundled: '内置',
      runtime: '运行时',
      custom: '自定义',
    }

    function openSessionOf(state) {
      const list = state && state.byId ? Object.values(state.byId) : []
      for (const session of list) {
        if (session && session.retainedBy && (session.retainedBy.mainView || 0) > 0) return session
      }
      return undefined
    }

    const selectSessionId = (state) => {
      const session = openSessionOf(state)
      return session ? session.id : null
    }
    const selectSessionTitle = (state) => {
      const session = openSessionOf(state)
      return session && typeof session.title === 'string' ? session.title : ''
    }
    const selectSessionCwd = (state) => {
      const session = openSessionOf(state)
      return session && typeof session.cwd === 'string' ? session.cwd : ''
    }

    function Icon({ size, active }) {
      const edge = typeof size === 'number' ? size : 18
      return h(
        'svg',
        {
          width: edge,
          height: edge,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          style: { opacity: active ? 1 : 0.82 },
        },
        h('path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5V7' }),
        h('path', { d: 'M7 8.5A1.5 1.5 0 0 1 8.5 7h9A1.5 1.5 0 0 1 19 8.5v10A1.5 1.5 0 0 1 17.5 20h-9A1.5 1.5 0 0 1 7 18.5z' }),
        h('path', { d: 'M10 12h6M10 15.5h4' }),
      )
    }

    const STYLE = `
.dsl-root{height:100%;overflow:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.dsl-page{max-width:880px;margin:0 auto;padding:28px 32px 64px}
.dsl-head h1{margin:0 0 6px;font-size:19px;font-weight:600;letter-spacing:.2px}
.dsl-head p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.6}
.dsl-session{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:14px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsl-chip{display:inline-flex;align-items:center;gap:6px;max-width:360px;padding:3px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsl-card{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dsl-modebar{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:16px;padding:12px 14px}
.dsl-modebar-left{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsl-seg{display:inline-flex;gap:2px;padding:2px;border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.dsl-seg button{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;padding:5px 12px;border-radius:7px;cursor:pointer}
.dsl-seg button[data-active="true"]{background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 1px 2px rgba(0,0,0,.14)}
.dsl-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:20px 0 10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsl-list{display:flex;flex-direction:column;gap:8px}
.dsl-row{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dsl-row[data-off="true"]{opacity:.6}
.dsl-check{display:flex;align-items:center;flex-shrink:0}
.dsl-check input{width:15px;height:15px;accent-color:var(--dsw-alias-brand-primary);cursor:pointer;margin:0}
.dsl-main{flex:1;min-width:0}
.dsl-name{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13px}
.dsl-badge{font-weight:400;font-size:10.5px;line-height:1;padding:3px 6px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.dsl-desc{margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dsl-controls{display:flex;align-items:center;gap:10px;flex-shrink:0}
.dsl-select{appearance:none;font:inherit;font-size:11.5px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:5px 8px;cursor:pointer;max-width:150px}
.dsl-switch{position:relative;width:36px;height:20px;flex-shrink:0;border:0;border-radius:999px;background:var(--dsw-alias-state-idle-primary);cursor:pointer;padding:0;transition:background .16s}
.dsl-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.dsl-knob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .16s}
.dsl-switch[aria-checked="true"] .dsl-knob{transform:translateX(16px)}
.dsl-note{margin-top:16px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.7}
.dsl-emptypad{padding:28px 14px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px}
.dsl-link{border:0;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;cursor:pointer;padding:0}
.dsl-notice{margin-top:10px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
`

    function Switch({ checked, busy, onToggle, label }) {
      return h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': checked,
          'aria-label': label,
          title: checked ? '关闭' : '启动',
          className: 'dsl-switch',
          disabled: busy,
          onClick: onToggle,
        },
        h('span', { className: 'dsl-knob' }),
      )
    }

    function SkillLibraryPanel(props) {
      const useSessions = props.useSessions
      const sessionId = useSessions(selectSessionId)
      const sessionTitle = useSessions(selectSessionTitle)
      const sessionCwd = useSessions(selectSessionCwd)

      const [data, setData] = React.useState({ status: 'loading', skills: [], mode: 'auto', selected: [], error: '' })
      const [busy, setBusy] = React.useState('')
      const [notice, setNotice] = React.useState('')

      const refresh = React.useCallback(async () => {
        setData((previous) => ({ ...previous, status: previous.skills.length > 0 ? previous.status : 'loading', error: '' }))
        try {
          const result = await call('snapshot', { sessionId: sessionId || '', cwd: sessionCwd || '' })
          setData({
            status: 'ready',
            skills: result.skills || [],
            mode: result.mode === 'manual' ? 'manual' : 'auto',
            selected: Array.isArray(result.selected) ? result.selected : [],
            error: '',
          })
        } catch (error) {
          setData((previous) => ({ ...previous, status: 'error', error: errorText(error) }))
        }
      }, [sessionId, sessionCwd])

      React.useEffect(() => {
        refresh()
      }, [refresh])

      const patchSkill = (name, patch) => {
        setData((previous) => ({
          ...previous,
          skills: previous.skills.map((skill) => (skill.name === name ? { ...skill, ...patch } : skill)),
        }))
      }

      const toggleSkill = async (skill) => {
        const next = !skill.enabled
        patchSkill(skill.name, { enabled: next })
        setBusy(skill.name)
        try {
          await call('toggle', { name: skill.name, enabled: next })
          setNotice(next ? `已启动「${skill.name}」` : `已关闭「${skill.name}」`)
        } catch (error) {
          setNotice(errorText(error))
          refresh()
        } finally {
          setBusy('')
        }
      }

      const changeScope = async (skill, scope) => {
        patchSkill(skill.name, { scope })
        try {
          await call('scope', { name: skill.name, scope })
          setNotice(scope === 'all' ? `「${skill.name}」已应用到所有对话` : `「${skill.name}」只在本对话可用`)
        } catch (error) {
          setNotice(errorText(error))
          refresh()
        }
      }

      const changeMode = async (mode) => {
        if (!sessionId) return
        const previous = data.mode
        setData((current) => ({ ...current, mode }))
        try {
          await call('mode', { sessionId, mode })
          setNotice(mode === 'auto' ? '已切换为「由模型按情况调用」' : '已切换为「由我在本对话选择」')
        } catch (error) {
          setData((current) => ({ ...current, mode: previous }))
          setNotice(errorText(error))
        }
      }

      const toggleSelected = async (skill) => {
        if (!sessionId) return
        const next = !data.selected.includes(skill.name)
        setData((current) => ({
          ...current,
          selected: next
            ? [...current.selected, skill.name]
            : current.selected.filter((value) => value !== skill.name),
        }))
        try {
          await call('select', { sessionId, name: skill.name, selected: next })
        } catch (error) {
          setNotice(errorText(error))
          refresh()
        }
      }

      const manual = data.mode === 'manual' && Boolean(sessionId)
      const modeDisabled = !sessionId

      return h(
        'div',
        { className: 'dsl-root' },
        h(
          'div',
          { className: 'dsl-page' },
          h(
            'div',
            { className: 'dsl-head' },
            h('h1', null, '技能库'),
            h('p', null, '存放你下载与自制的技能。每个技能都能单独启动或关闭，并决定它作用于所有对话还是只作用于当前对话。'),
          ),
          h(
            'div',
            { className: 'dsl-session' },
            h('span', null, sessionId ? '当前对话' : '尚未打开对话'),
            sessionId
              ? h('span', { className: 'dsl-chip', title: sessionTitle || '' }, sessionTitle || sessionId)
              : h('span', null, '先在左侧打开或新建一个对话，才能把技能限定到单个对话。'),
          ),
          h(
            'div',
            { className: 'dsl-card dsl-modebar' },
            h(
              'div',
              { className: 'dsl-modebar-left' },
              h('span', { style: { fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, '本对话的调用方式'),
              h(
                'div',
                { className: 'dsl-seg', role: 'group', 'aria-label': '调用方式' },
                h('button', {
                  type: 'button',
                  'data-active': data.mode === 'auto',
                  disabled: modeDisabled,
                  onClick: () => changeMode('auto'),
                }, '自动 · 模型按情况调用'),
                h('button', {
                  type: 'button',
                  'data-active': manual,
                  disabled: modeDisabled,
                  onClick: () => changeMode('manual'),
                }, '手动 · 我来选'),
              ),
            ),
            h('span', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } }, modeDisabled
              ? '需要先打开对话'
              : manual
                ? `只允许已勾选的 ${data.selected.length} 个技能`
                : '模型可自主加载已启动的技能'),
          ),
          h(
            'div',
            { className: 'dsl-toolbar' },
            h('span', null, data.skills.length > 0 ? `共 ${data.skills.length} 个技能` : '技能'),
            h('button', { type: 'button', className: 'dsl-link', onClick: refresh }, '刷新'),
          ),
          h(
            'div',
            { className: 'dsl-list' },
            data.skills.length === 0
              ? h(
                'div',
                { className: 'dsl-card dsl-emptypad' },
                data.status === 'error'
                  ? `读取技能失败：${data.error}`
                  : data.status === 'loading'
                    ? '正在读取技能…'
                    : '还没有技能。把技能放进 ~/.dsh/skills/<名称>/SKILL.md 或项目 .dsh/skills 后刷新。',
              )
              : data.skills.map((skill) => h(
                'div',
                { key: skill.name, className: 'dsl-row', 'data-off': !skill.enabled },
                manual
                  ? h(
                    'label',
                    { className: 'dsl-check', title: '勾选后模型才能在本对话调用' },
                    h('input', {
                      type: 'checkbox',
                      checked: data.selected.includes(skill.name),
                      onChange: () => toggleSelected(skill),
                    }),
                  )
                  : null,
                h(
                  'div',
                  { className: 'dsl-main' },
                  h(
                    'div',
                    { className: 'dsl-name' },
                    h('span', null, skill.name),
                    h('span', { className: 'dsl-badge' }, SOURCE_LABELS[skill.source] || skill.source || '自定义'),
                    skill.modelInvocable === false ? h('span', { className: 'dsl-badge' }, '仅 / 调用') : null,
                    skill.scope !== 'all' ? h('span', { className: 'dsl-badge' }, '单对话') : null,
                  ),
                  h('div', { className: 'dsl-desc', title: skill.description }, skill.description || '（未填写介绍）'),
                ),
                h(
                  'div',
                  { className: 'dsl-controls' },
                  h(
                    'select',
                    {
                      className: 'dsl-select',
                      value: skill.scope,
                      title: '作用范围',
                      onChange: (event) => changeScope(skill, event.target.value),
                    },
                    h('option', { value: 'all' }, '全部对话'),
                    sessionId ? h('option', { value: sessionId }, '仅本对话') : null,
                    skill.scope !== 'all' && skill.scope !== sessionId
                      ? h('option', { value: skill.scope }, '其它对话')
                      : null,
                  ),
                  h(Switch, {
                    checked: skill.enabled,
                    busy: busy === skill.name,
                    label: skill.name,
                    onToggle: () => toggleSkill(skill),
                  }),
                ),
              )),
          ),
          h(
            'div',
            { className: 'dsl-note' },
            '关闭后该技能即不可用：模型不会加载它，输入 /技能名 主动调用也会被拦下。',
            ' 作用范围设为「仅本对话」时，其它对话不能调用该技能。',
          ),
          notice ? h('div', { className: 'dsl-notice' }, notice) : null,
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-dsh-skill-library', '')
          style.textContent = STYLE
          document.head.appendChild(style)
          return () => {
            style.remove()
          }
        })
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          label: '技能库',
          order: 11,
        }, Icon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, SkillLibraryPanel))
      },
    }
  },
})