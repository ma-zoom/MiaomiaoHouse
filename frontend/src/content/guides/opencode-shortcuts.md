> 本指南基于 OpenCode 官方 TUI 默认键位整理。默认 Leader Key 为 `Ctrl+X`，自定义配置可能让实际按键有所不同。

## 先记住 Leader Key

OpenCode 把许多操作设计成两段式按键，以减少和终端本身的快捷键冲突。

```text
Ctrl+X，然后松开，再按 N
```

这表示先按 `Ctrl+X`，再按 `N`，不是同时按下三个键。OpenCode 默认等待第二个按键的时间为 2000 毫秒。

| 写法 | 实际操作 | 作用 |
| --- | --- | --- |
| `Ctrl+X N` | `Ctrl+X` 后按 `N` | 新建会话 |
| `Ctrl+X L` | `Ctrl+X` 后按 `L` | 查看会话列表 |
| `Ctrl+X M` | `Ctrl+X` 后按 `M` | 选择模型 |
| `Ctrl+P` | 同时按 `Ctrl+P` | 打开命令面板 |

如果一时忘记按键，优先使用 `Ctrl+P` 搜索命令，或输入 `/help` 查看帮助。

## 高频快捷键

### 会话操作

| 快捷键 | 操作 | 说明 |
| --- | --- | --- |
| `Ctrl+X N` | 新建会话 | 等同于 `/new` |
| `Ctrl+X L` | 会话列表 | 切换或恢复历史会话 |
| `Ctrl+X G` | 会话时间线 | 查看当前会话的时间线 |
| `Ctrl+R` | 重命名会话 | 在支持该操作的会话界面生效 |
| `Ctrl+X C` | 压缩上下文 | 等同于 `/compact`，长会话常用 |
| `Ctrl+X X` | 导出会话 | 导出为 Markdown 并交给默认编辑器打开 |
| `Escape` | 中断响应 | 停止当前正在生成的回复 |
| `Ctrl+X Q` | 退出 OpenCode | 等同于 `/exit` |

`Ctrl+C` 和 `Ctrl+D` 也可能用于退出，但它们会根据当前焦点执行清空输入、删除字符或退出等不同操作。需要明确退出时，推荐使用 `Ctrl+X Q`。

### 消息与修改

| 快捷键 | 操作 | 注意事项 |
| --- | --- | --- |
| `Ctrl+X Y` | 复制当前消息 | 复制所选消息内容 |
| `Ctrl+X U` | 撤销上一条消息 | 同时撤回这条消息产生的文件改动 |
| `Ctrl+X R` | 重做 | 仅在执行撤销后可用 |
| `PageUp` | 向上翻页 | 浏览较长对话 |
| `PageDown` | 向下翻页 | 浏览较长对话 |
| `Home` | 跳到第一条消息 | 光标位于消息区域时生效 |
| `End` | 跳到最后一条消息 | 快速回到最新回复 |

撤销和重做会使用 Git 管理文件变化，因此项目需要位于 Git 仓库中。执行前仍应确认工作区中没有不希望被回退的改动。

### 模型、Agent 与界面

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl+X M` | 打开模型列表 |
| `F2` | 切换到下一个最近使用的模型 |
| `Shift+F2` | 反向切换最近使用的模型 |
| `Ctrl+X A` | 打开 Agent 列表 |
| `Tab` | 切换到下一个 Agent |
| `Shift+Tab` | 切换到上一个 Agent |
| `Ctrl+T` | 切换模型 Variant |
| `Ctrl+X T` | 打开主题列表 |
| `Ctrl+X B` | 显示或隐藏侧边栏 |
| `Ctrl+X S` | 打开状态视图 |
| `Ctrl+X E` | 使用外部编辑器编写消息 |
| `Ctrl+Alt+K` | 打开 Which Key 快捷键提示 |

### 子 Agent 会话导航

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl+X ↓` | 进入第一个子会话 |
| `→` | 切换到下一个子会话 |
| `←` | 切换到上一个子会话 |
| `↑` | 返回父会话 |

方向键是否用于子会话导航取决于当前焦点和界面状态；在输入框中时，它们仍主要用于移动光标或浏览输入历史。

## 输入框编辑

OpenCode 输入框支持常见的 Readline/Emacs 风格快捷键。

### 提交和换行

| 快捷键 | 操作 |
| --- | --- |
| `Enter` | 提交消息 |
| `Shift+Enter` | 插入换行 |
| `Ctrl+Enter` | 插入换行 |
| `Alt+Enter` | 插入换行 |
| `Ctrl+J` | 插入换行 |
| `Ctrl+C` | 清空当前输入；再次使用时可能触发退出 |
| `Ctrl+V` | 粘贴 |

不同终端对组合键的支持不同。如果 `Shift+Enter` 无法换行，可以先使用 `Ctrl+J`，或者按本文后面的 Windows Terminal 配置进行设置。

### 移动光标

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl+A` | 移到当前行开头 |
| `Ctrl+E` | 移到当前行末尾 |
| `Ctrl+B` | 向左移动一个字符 |
| `Ctrl+F` | 向右移动一个字符 |
| `Alt+B` / `Ctrl+←` | 向左移动一个单词 |
| `Alt+F` / `Ctrl+→` | 向右移动一个单词 |
| `Home` | 移到输入内容开头 |
| `End` | 移到输入内容末尾 |
| `↑` / `↓` | 移动光标，或浏览输入历史 |

### 删除和撤销

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl+K` | 删除到当前行末尾 |
| `Ctrl+U` | 删除到当前行开头 |
| `Ctrl+W` | 删除前一个单词 |
| `Alt+D` | 删除后一个单词 |
| `Ctrl+Shift+D` | 删除整行 |
| `Ctrl+-` / `Cmd+Z` | 撤销输入编辑 |
| `Ctrl+.` / `Cmd+Shift+Z` | 重做输入编辑 |

部分按键在不同区域有不同含义。例如 `Ctrl+A` 在输入框中表示行首，在模型提供商列表中可能用于打开提供商选择。

## 常用斜杠命令

快捷键不方便时，可以在输入框中直接执行命令。

| 命令 | 作用 | 默认快捷键 |
| --- | --- | --- |
| `/help` | 显示帮助 | 无 |
| `/new` | 新建会话 | `Ctrl+X N` |
| `/sessions` | 会话列表 | `Ctrl+X L` |
| `/models` | 模型列表 | `Ctrl+X M` |
| `/compact` | 压缩当前会话 | `Ctrl+X C` |
| `/editor` | 使用外部编辑器编写消息 | `Ctrl+X E` |
| `/export` | 导出当前对话 | `Ctrl+X X` |
| `/undo` | 撤销上一条消息和相关文件改动 | `Ctrl+X U` |
| `/redo` | 重做已撤销的消息 | `Ctrl+X R` |
| `/details` | 显示或隐藏工具执行详情 | 无 |
| `/thinking` | 显示或隐藏推理块 | 无 |
| `/init` | 创建或更新项目的 `AGENTS.md` | 无 |
| `/exit` | 退出 OpenCode | `Ctrl+X Q` |

## 文件与终端命令

### 引用文件

输入 `@` 后继续输入文件名，OpenCode 会在当前工作目录中进行模糊搜索，并把选中文件加入上下文。

```text
请说明 @backend/src/app.js 中的鉴权流程
```

### 执行终端命令

消息以 `!` 开头时，OpenCode 会执行终端命令，并把输出加入当前会话。

```text
!git status --short
```

执行命令前应确认其影响，尤其不要直接运行会删除文件、覆盖工作区或修改生产数据的命令。

## 自定义快捷键

TUI 快捷键通过 `tui.json` 或 `tui.jsonc` 配置，而不是旧版的 `opencode.json` 键位字段。只需要写出想覆盖的项目，其余按键继续使用默认值。

```json
{
  "$schema": "https://opencode.ai/tui.json",
  "leader_timeout": 2000,
  "keybinds": {
    "leader": "ctrl+x",
    "command_list": "ctrl+p",
    "messages_copy": ["<leader>y", "ctrl+shift+c"],
    "session_compact": "none"
  }
}
```

- 多个快捷键可以使用逗号分隔的字符串，也可以使用数组。
- 将某个键位设置为 `"none"` 或 `false` 可以禁用它。
- `<leader>` 会自动替换为当前配置的 Leader Key。
- `leader_timeout` 控制按下 Leader Key 后等待下一键的毫秒数。

## Windows Terminal 的 Shift+Enter

部分终端不会默认区分 `Enter` 和 `Shift+Enter`。Windows Terminal 中可以在 `settings.json` 的 `actions` 和 `keybindings` 中增加发送转义序列的配置。

```json
"actions": [
  {
    "command": {
      "action": "sendInput",
      "input": "\u001b[13;2u"
    },
    "id": "User.sendInput.ShiftEnterCustom"
  }
]
```

```json
"keybindings": [
  {
    "keys": "shift+enter",
    "id": "User.sendInput.ShiftEnterCustom"
  }
]
```

保存配置后，重新启动 Windows Terminal 或打开新标签页。

## 官方参考

- [OpenCode Keybinds](https://opencode.ai/docs/keybinds/)
- [OpenCode TUI](https://opencode.ai/docs/tui/)
- [OpenCode Config](https://opencode.ai/docs/config/)

官方默认键位可能随版本调整。遇到和本页不一致的情况时，以当前安装版本的 `Ctrl+P` 命令面板、`/help` 和官方文档为准。
