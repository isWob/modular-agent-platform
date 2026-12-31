# Modular Agent Platform 架构概览

## 目标

实现一个远程、多用户、可扩展的 Agent Runtime。管理员发布审核过的插件，用户将可用插件组合成 preset。Agent Worker 通过 MCP 调用独立 Plugin Worker。

## 进程边界

```text
Browser ──HTTP/SSE──> API ──PostgreSQL
                         │
                         ├── Redis Streams ──> Agent Worker
                         │                         │
                         └── Redis Pub/Sub <───────┤
                                                   │ MCP
                                                   v
                                            Plugin Worker
```

## 持久化原则

- PostgreSQL 是用户、preset、session、run、审批、checkpoint 和事件的事实来源。
- Redis 用于任务分发和实时通知，不作为恢复任务所需的唯一数据存储。
- outbox 与业务状态在 PostgreSQL 同一事务中写入，再异步投递到 Redis。
- 队列至少一次投递。Worker 必须基于数据库中的 Run 状态和版本判断是否继续处理。
- 有副作用的工具调用通过 operation ID、审批记录和工具自身的幂等/回读契约恢复。

## 插件信任边界

插件由管理员审核和发布。API 与 Agent Worker 不执行插件代码，只按登记的 MCP endpoint 调用 Plugin Worker。用户只能启用和配置已发布版本。

## 开发阶段

见项目计划中的增量 0 至增量 14。增量 0 建立 workspace 和可运行的 API/Web 骨架。增量 1 定义跨进程共享的数据契约和 Run 状态机。

## Run 状态转换

Run 状态使用集中状态机校验。`completed`、`failed` 和 `cancelled` 为终态，不能再次进入执行状态。审批拒绝会以拒绝结果恢复原工具调用，因此 Run 从 `waiting_approval` 回到 `running`，由 Agent Loop 决定后续结束方式。

## Agent Runtime v1

单进程 `runAgent()` 接收模型 Provider、工具定义、任务上下文和运行预算。`ToolRegistry` 在执行前用 Ajv 校验工具参数。每条工具结果携带原始 `tool_call_id` 返回模型。Runtime 当前直接返回完成、失败、取消、调用上限、token/费用上限和 deadline 状态；持久化、审批和 Worker 投递由后续增量实现。

## Agent Runtime v1

单进程 `runAgent()` 接收模型 Provider、工具定义、任务上下文和运行预算。`ToolRegistry` 在执行前用 Ajv 校验工具参数。每条工具结果携带原始 `tool_call_id` 返回模型。Runtime 当前直接返回完成、失败、取消、调用上限、token/费用上限和 deadline 状态；持久化、审批和 Worker 投递由后续增量实现。
