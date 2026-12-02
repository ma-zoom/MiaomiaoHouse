# Ma's 妙妙屋

一款面向本地或内网使用的个人效率工具箱，集成日历、天气、日报、常用转换工具、股票行情和权限管理等能力。

## 功能概览

- 首页：时钟、农历日历、天气看板、每日金句和桌面宠物
- 工作日报：待办记录、多行编辑、自动保存及导入导出
- 天气预报：实时天气、逐小时与 7 天预报、生活指数
- 实用工具：代码格式化、汇率和单位换算、时间戳、编码及进制转换
- AI 对话：支持 DeepSeek 与智谱 GLM、按需联网搜索与来源展示，多轮历史保存到 MySQL 并跨设备同步
- 轻松模块：吃什么转盘、塔罗抽卡、股票与基金行情
- 权限管理：用户、角色和菜单权限配置

## 技术栈

- 前端：Vue 3、Vite、Tailwind CSS、daisyUI
- 后端：Node.js、Express、MySQL 8
- 工程：npm workspaces（`frontend` 与 `backend`）

## 快速开始

1. 安装依赖：

   ```powershell
   npm install
   ```

2. 配置环境变量：复制 `backend/.env.example` 为 `backend/.env`，填写 MySQL 连接信息；如需使用附近美食功能，可额外配置 `AMAP_KEY`；如需使用 AI 对话，至少配置 `DEEPSEEK_API_KEY` 或 `ZHIPU_API_KEY` 之一。联网搜索默认关闭，用户主动开启后才调用供应商搜索工具，可能产生独立搜索费用。

3. 初始化数据库：

   ```powershell
   mysql -u root -p < database/init.sql
   ```

4. 启动开发服务：

   ```powershell
   npm run dev
   ```

默认前端地址为 `http://localhost:8787`，后端端口为 `8889`。也可以使用 `cmd` 目录中的启动脚本。

## 常用命令

```powershell
npm run dev           # 同时启动前后端
npm run dev:frontend  # 仅启动前端
npm run dev:backend   # 仅启动后端
npm run build         # 构建前端
npm test              # 运行后端测试
```

## 登录说明

普通用户由超级管理员在权限管理模块中创建。超级管理员 `MAMA` 采用服务端动态令牌与密码的双重校验；请在本地环境中妥善保管相关配置。
