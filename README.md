# AgentFlow Studio — AI 智能表单与 Agent 工作流编排工作台

对标 Dify / CopilotKit / LobeChat 核心前端架构，面向 B 端 OA 审批、ERP 采购与旅游 OMS 询报价场景的 AI Agent 工作流编排与协同工作台。

## 功能演示截图

### 1. 智能协同工作台（RAG 制度溯源 + Human-in-the-Loop 审批确认）
![RAG 溯源与人工协同确认](./docs/screenshots/01-copilot-hitl.png)

### 2. Generative UI 动态表单引擎（多行明细表 + Decimal.js 汇总 + 审批流）
![Generative UI 动态表单](./docs/screenshots/02-generative-form.png)

### 3. 可视化 Agent 工作流画布（`@vue-flow/core` + DAG 拓扑调度 + Trace 监控）
![Agent 工作流画布与 Trace 监控](./docs/screenshots/03-workflow-trace.png)

### 4. 企业知识库管理（文档重叠窗口切片 + RAG 召回测试）
![企业知识库 RAG 切片与召回](./docs/screenshots/04-knowledge-rag.png)

---

## 核心架构与技术亮点

- **可视化 Agent DAG 工作流编排画布（`@vue-flow/core`）**：支持自定义 Agent 节点、拖拽连线、Minimap 微缩图；使用 `shallowRef` 规避复杂节点深层响应式与 TypeScript 递归类型开销；BFF 层实现拓扑排序（带循环检测）按节点调度执行，前端随 SSE 事件实时高亮节点状态并记录耗时与 Token 估算（Execution Trace）。
- **Human-in-the-Loop（人机协同中断确认）**：当检测到高额采购或财务复核节点时，挂起执行并在对话流中渲染内联审批卡片，用户确认后恢复执行并挂载对应审批节点。
- **轻量 RAG 知识库与引用溯源高亮**：支持企业规范文档段落切片、重叠窗口索引与召回测试，Agent 回复自动附带 `[1]` `[2]` 引用角标，点击可定位高亮原文切片。
- **SSE 流式优化与 Generative UI**：基于 `fetch` + `ReadableStream` 解析分包，结合 `requestAnimationFrame` 批量合并 Token 更新防闪烁，支持 `AbortController` 随时中断与多会话持久化；基于 JSON Schema 运行时渲染 Element Plus 动态表单与 `Decimal.js` 明细表汇总。

## 本地启动

### 1. 启动 Node BFF 后端
```bash
cd server
npm install
# 复制 .env.example 为 .env 并填入 DASHSCOPE_API_KEY
npm run dev
```

### 2. 启动 Vue 3 前端
```bash
cd frontend
npm install
npm run dev
```
访问 `http://localhost:5173`（支持「实时 Agent」与「演示模式」双模式切换）。
