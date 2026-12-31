# Modular Agent Platform

一个从零实现的分布式插件式 Agent 平台。项目包含 Agent Runtime、插件 Worker、可恢复任务执行、人工审批和可追溯运行记录。

## 开发环境

- Node.js 24
- pnpm 11
- Docker Desktop（后续阶段用于本地 PostgreSQL、Redis 和插件 Worker）

## 安装与检查

```powershell
pnpm install
pnpm typecheck
pnpm test
```

## 启动骨架

```powershell
docker compose up -d postgres redis
pnpm dev:api
pnpm dev:web
```

API 健康检查地址为 `http://localhost:8080/health`，Web 开发地址为 `http://localhost:5173`。

## 设计约束

- API 和 Agent Worker 不直接加载插件代码。
- 只运行管理员审核过并登记的插件版本。
- PostgreSQL 保存持久化状态，Redis Streams 在后续增量中承担任务投递。
- 队列采用至少一次投递。副作用操作需要独立的操作身份和恢复策略。
- Fake Model 用于确定性测试。真实模型密钥不得写入仓库。

项目按 `docs/architecture.md` 的增量阶段开发。每个阶段先验收，再继续下一阶段。
