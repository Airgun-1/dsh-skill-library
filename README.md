# 技能库 · Skill Library for DeepSeek Harness

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的 Web 界面加一个**技能库**面板：把下载的和自己写的技能集中列出来，每个技能单独开关，可以只应用到某个对话，也可以选择「由模型按情况调用」还是「由我指定」。

![技能库面板](docs/preview.png)

## 功能

- **技能一览**：自动扫描 DSH 已安装的技能（项目级 `.dsh/skills`、用户级 `~/.dsh/skills`、内置技能），每个技能显示名称、来源、中文介绍和路径。
- **单个开关**：每个技能一个启动/关闭开关，点一下即开即关，状态持久化。
- **作用范围**：每个技能可选「全部对话」或「仅本对话」；限定到单个对话时，其它对话调用会被拦截。
- **调用方式（按对话）**：
  - `自动 · 模型按情况调用`：模型可自主加载已启动的技能；
  - `手动 · 我来选`：只有你在面板里勾选的技能才能被调用。
- **真实拦截**：开关不只改界面，Host 侧对 `skill` 工具做了守卫，关闭 / 越界 / 未勾选的技能调用会被拒绝并给出原因；用户直接输入 `/技能名` 的注入路径同样会被拦下。
- **中文介绍默认值**：技能自带描述多为英文，技能库用 `descriptions.zh.json` 提供中文文案，未收录的技能回退到原始描述，往文件里加条目即可扩展。
- **零外部依赖**：Host 半侧只用 Node 内置模块；面板通过同源私有接口 `POST /skill-library/api` 与 Host 通信。

## 安装

```bash
# 从 GitHub 安装
dsh plugin install https://github.com/Airgun-1/dsh-skill-library

# 或从本地目录安装（开发时）
dsh plugin install /path/to/dsh-skill-library

# 面板位置：左侧边栏「技能库」
```

安装后如果面板没出现，刷新一次页面或重启 Web 服务。

## 使用

1. 左侧边栏点「技能库」；
2. 每行右侧的开关控制该技能是否可用；
3. 下拉框选择作用范围（全部对话 / 仅本对话）；
4. 顶部切换本对话的调用方式（自动 / 手动），手动模式下逐行勾选允许的技能；
5. 新技能放进 `~/.dsh/skills/<kebab-name>/SKILL.md` 或项目 `.dsh/skills/`，点「刷新」即可出现。

状态保存在 `~/.dsh/skill-library/state.json`：

```json
{
  "version": 1,
  "skills": { "grilling": { "enabled": true, "scope": "all" } },
  "sessions": { "session-…": { "mode": "auto", "skills": [] } }
}
```

## 结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半侧：状态读写、技能目录、调用守卫、`/技能名` 注入拦截、面板接口 |
| `client.js` | 浏览器半侧：侧边栏入口与技能库面板 |
| `descriptions.zh.json` | 技能中文介绍（按技能名） |
| `cordis.patch.yml` | bundle patch，插入插件行 |
| `locale/*.json` | 插件管理里显示的名称与描述 |
| `icon.svg` | 插件图标 |

## 接口

`POST /skill-library/api`，请求体 `{ "op": "...", ... }`：

| op | 参数 | 说明 |
| --- | --- | --- |
| `snapshot` | `sessionId?`, `cwd?` | 技能列表 + 当前对话的调用方式与勾选 |
| `toggle` | `name`, `enabled` | 开关一个技能 |
| `scope` | `name`, `scope` | `all` 或某个 `sessionId` |
| `mode` | `sessionId`, `mode` | `auto` / `manual` |
| `select` | `sessionId`, `name`, `selected` | 手动模式下勾选/取消 |
| `create` | `name`, `description`, `body`, `cwd?` | 新建一个技能目录与 `SKILL.md` |

## 许可

MIT