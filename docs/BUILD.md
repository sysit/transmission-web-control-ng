# 构建文档

## 环境要求

| 工具 | 最低版本 | 说明 |
|------|----------|------|
| Node.js | 18.x | LTS 版本即可 |
| npm | 9.x | 随 Node.js 附带 |

不需要全局安装任何包，所有依赖锁定在 `package.json` 中。

## 快速开始

```sh
# 1. 进入项目目录（仓库根目录）
cd ~/projects/transmission-web-control-ng

# 2. 安装依赖（仅首次）
npm install

# 3. 构建生产版本
npm run build
```

产物在 `dist/` 目录下：

```
dist/
├── index.html
├── favicon.ico
├── tr-web-control/          # 老版静态资产（logo / iconfont / 国旗，保留原相对路径）
└── assets/
    ├── index-XXXXXXXX.js        # 入口 + 共享代码
    ├── DashboardPage-XXXXXXXX.js  # 主页面（懒加载）
    ├── antd-XXXXXXXX.js
    ├── react-vendor-XXXXXXXX.js
    ├── query-XXXXXXXX.js
    └── index-XXXXXXXX.css
```

> 雪碧图 / 状态图标等小图片由 Vite 内联为 data URI，不产生独立文件。

## 可用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动开发服务器 (localhost:3000) |
| `npm run build` | TypeScript 检查 + Vite 生产构建 |
| `npx tsc --noEmit -p tsconfig.app.json` | 类型检查（裸 `npx tsc --noEmit` 是空操作，solution tsconfig 未列文件） |
| `npx vitest run` | 运行全部测试 |
| `npx vitest` | 测试监听模式 |
| `npm run lint` | oxlint |

## 开发模式

```sh
npm run dev
```

开发服务器：
- 监听 `localhost:3000`
- 支持 HMR（热模块替换）
- 自动代理 `/transmission/rpc` → `http://localhost:9091`

需要本地运行 Transmission 或修改 `vite.config.ts` 中的代理目标。

## 构建产物说明

所有资源路径使用**相对路径**（`./assets/...`），因此不依赖任何特定 URL 前缀，适配 Transmission 的任意挂载路径。

非 JS/CSS 的静态资源可以放在 `public/` 目录下，构建时原样复制到 `dist/`。

## 依赖项

```
生产依赖（打包进产物）：
  antd 6.x                 UI 组件库
  @ant-design/icons        图标库
  react 19.x               UI 框架
  react-dom 19.x           DOM 渲染
  react-router-dom 7.x     前端路由（HashRouter）
  @tanstack/react-query 5.x  数据获取 & 自动刷新
  zustand 5.x              客户端状态管理
  i18next + react-i18next  国际化
  react-resizable          列宽拖拽
  recharts                 详情面板图表

开发依赖（不进入产物）：
  typescript 6.x          类型检查
  vite 6.x                构建工具
  @vitejs/plugin-react    JSX 编译
  vitest 4.x              测试框架
  @testing-library/react  组件测试
  oxlint                  Lint
  jsdom                   DOM 模拟环境
```
