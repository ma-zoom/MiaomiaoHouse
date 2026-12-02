> Conventional Commits 1.0.0 是一套轻量的 Git 提交信息约定，让提交历史同时便于人阅读和工具解析。

## 基本格式

```text
<type>[optional scope][!]: <description>

[optional body]

[optional footer(s)]
```

最常见的提交只需要一行：

```text
feat(dev-guide): 新增 OpenCode 快捷键指南
```

各部分含义：

| 部分 | 是否必需 | 说明 |
| --- | --- | --- |
| `type` | 必需 | 本次修改的类别，例如 `feat`、`fix` |
| `scope` | 可选 | 受影响的模块，例如 `auth`、`frontend` |
| `!` | 可选 | 表示存在破坏性变更 |
| `description` | 必需 | 对修改内容的简短说明 |
| `body` | 可选 | 补充背景、实现方式或原因 |
| `footer` | 可选 | Issue、审阅信息或 `BREAKING CHANGE` |

冒号后必须有一个空格。正文和 Footer 与前一部分之间需要保留一个空行。

## 常用提交类型

规范只强制定义了 `feat` 和 `fix` 的语义，其他类型属于常见扩展。项目内应固定一套并保持一致。

| 类型 | 使用场景 | 示例 |
| --- | --- | --- |
| `feat` | 新增用户可感知的功能 | `feat(weather): 增加逐小时降雨提示` |
| `fix` | 修复缺陷 | `fix(auth): 修复过期会话仍可续期的问题` |
| `docs` | 只修改文档 | `docs(deploy): 补充 PM2 回滚步骤` |
| `style` | 只调整格式，不改变行为 | `style(frontend): 统一模板缩进` |
| `refactor` | 重构代码，既非功能也非修复 | `refactor(menu): 统一菜单排序计算` |
| `perf` | 性能优化 | `perf(weather): 减少重复天气查询` |
| `test` | 新增或调整测试 | `test(stock): 补充分时数据解析用例` |
| `build` | 构建系统或外部依赖变化 | `build(frontend): 配置 Markdown 打包` |
| `ci` | CI 配置和脚本变化 | `ci: 增加后端测试任务` |
| `chore` | 日常维护，不涉及产品行为 | `chore(deps): 升级前端依赖` |
| `revert` | 回退先前提交 | `revert: 回退菜单排序调整` |

`style` 指代码格式、空格、分号等不影响行为的变化，不是指 CSS 或视觉样式。页面样式功能应根据实际目的使用 `feat`、`fix` 或 `refactor`。

## Scope 怎么写

Scope 用括号包裹，表示改动影响的模块。它不是必需项，但在模块较多时非常有用。

```text
fix(session): 修复空闲超时计算错误
```

适合本项目的 Scope：

| Scope | 对应范围 |
| --- | --- |
| `frontend` | 通用前端代码和样式 |
| `backend` | 通用后端代码 |
| `auth` | 登录、会话和鉴权 |
| `menu` | 菜单、路由和权限目录 |
| `dev-guide` | 开发指南页面和内容 |
| `doc-schedule` | 日报和周报 |
| `weather` | 天气服务和页面 |
| `stock` | 股票、基金和自选 |
| `db` | 数据库结构与迁移 |
| `deploy` | 部署配置和说明 |
| `deps` | 依赖升级 |

Scope 应使用稳定、简短的模块名。不要把文件名、开发者姓名或工单标题直接当作 Scope。

## Description 写法

Description 是提交历史中最常被阅读的部分，应直接说明“这次提交完成了什么”。

推荐做法：

- 简短明确，一次只描述一个主要目的。
- 使用统一语言；本项目可以继续使用中文说明。
- 不在结尾添加句号。
- 避免“修改一下”“备份”“更新代码”等无法说明内容的文字。
- 不写实现过程，具体原因和实现细节放在 Body。

```text
# 推荐
fix(weather): 修复定位失败后城市名称未回退的问题

# 不推荐
fix: 修改天气
```

## Body 与 Footer

复杂提交可以在标题后空一行增加 Body，说明修改原因、方案和影响。

```text
fix(weather): 避免过期请求覆盖最新城市天气

为每次查询分配请求标识，只接受最后一次查询的响应，
避免快速切换城市时旧请求后返回并覆盖页面。
```

Footer 位于 Body 之后，同样需要空一行。常见用途包括关联 Issue、记录审阅者和声明破坏性变更。

```text
Refs: #128
Reviewed-by: MAMA
```

Footer Token 中的空格通常使用 `-` 替代，例如 `Reviewed-by`。`BREAKING CHANGE` 是允许保留空格的特殊 Token。

## 破坏性变更

破坏性变更意味着已有调用方必须修改代码、配置或使用方式。可以用两种方式表示。

### 在类型后使用感叹号

```text
feat(api)!: 调整用户权限响应结构
```

### 使用 BREAKING CHANGE Footer

```text
feat(api): 调整用户权限响应结构

BREAKING CHANGE: permissions.menuKeys 改为按菜单树顺序返回，
依赖旧排序的调用方需要同步调整。
```

也可以同时使用 `!` 和 `BREAKING CHANGE:`，让标题醒目并在 Footer 中给出迁移说明。

`BREAKING CHANGE` 必须使用大写。任何提交类型都可以包含破坏性变更，不只限于 `feat`。

## 与语义化版本的关系

| 提交含义 | SemVer 版本变化 | 示例 |
| --- | --- | --- |
| Bug 修复 | `PATCH` | `1.2.3` → `1.2.4` |
| 新功能 | `MINOR` | `1.2.3` → `1.3.0` |
| 破坏性变更 | `MAJOR` | `1.2.3` → `2.0.0` |

- `fix` 通常对应 PATCH。
- `feat` 通常对应 MINOR。
- 带 `!` 或 `BREAKING CHANGE` 的提交对应 MAJOR，与 type 无关。
- 其他 type 默认不直接决定版本变化，除非团队工具另有配置。

## 本项目示例

### 新增功能

```text
feat(dev-guide): 新增开发指南页面
```

### 修复问题

```text
fix(menu): 修复直接刷新动态菜单路由时回到主页的问题
```

### 带正文的重构

```text
refactor(auth): 统一会话校验与用户状态检查

将路由中重复的会话和角色读取集中到鉴权中间件，
保持现有响应结构和权限行为不变。
```

### 数据库兼容调整

```text
fix(db): 补齐既有数据库的开发指南菜单权限

只插入缺失的系统角色权限，不覆盖管理员保存的菜单顺序。
```

### 关联 Issue

```text
fix(weather): 修复和风天气超时后未使用备用数据源

Closes: #42
```

### 回退提交

```text
revert: 回退菜单拖拽排序调整

Refs: 676104e
```

## 常见错误

| 不推荐 | 问题 | 推荐写法 |
| --- | --- | --- |
| `新增功能` | 缺少 type 和冒号 | `feat: 新增功能` |
| `feat新增登录` | 格式不完整 | `feat(auth): 新增登录功能` |
| `fixed: 修复天气` | type 不统一 | `fix(weather): 修复天气查询错误` |
| `feat (auth): 新增登录` | type 与 scope 之间多了空格 | `feat(auth): 新增登录` |
| `feat(auth):新增登录` | 冒号后缺少空格 | `feat(auth): 新增登录` |
| `update: 备份代码` | 意图不清晰 | 根据实际内容拆成 `feat`、`fix` 等提交 |
| `feat: 新增页面并修复登录并升级依赖` | 一个提交包含多个目的 | 拆分成多个独立提交 |

## 提交前检查

1. 确认一次提交只处理一个主要目的。
2. 使用 `git status` 和 `git diff` 检查实际改动。
3. 选择能准确表达意图的 type。
4. Scope 使用稳定的模块名，没有合适 Scope 时可以省略。
5. Description 能让不了解上下文的人看懂。
6. 行为不兼容时添加 `!` 或 `BREAKING CHANGE:`。
7. 运行与改动相关的测试、构建或检查。
8. 不提交密钥、真实 `.env`、日志和本机私有配置。

## 可直接使用的模板

```text
<type>(<scope>): <description>

<为什么修改，以及实现中需要说明的内容>

Refs: #<issue>
```

没有 Body、Footer 或 Scope 时应直接省略，不要保留空括号或占位文本。

```text
docs: 更新开发指南
```

## 官方参考

- [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/)
- [Semantic Versioning](https://semver.org/)
- [Git Trailer 文档](https://git-scm.com/docs/git-interpret-trailers)

Conventional Commits 规范允许团队扩展 type 和工作流，但一旦确定项目约定，应在所有提交中保持一致。
