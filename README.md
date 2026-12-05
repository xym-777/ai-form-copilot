# AI 智能表单与 Agent 业务工作台（AI Form Copilot）

面向 B 端 OA 审批、ERP 采购与询报价场景的智能表单 Copilot，支持通过自然语言对话流式生成、增量修改复杂业务表单与审批流。

## 核心架构与技术亮点

- **SSE 流式传输与渲染优化**：基于 `fetch` + `ReadableStream` 实现 POST 流式响应，结合 `requestAnimationFrame` 批量合并 Token 更新，避免高频到达时 Markdown 与代码块高亮闪烁；支持 `AbortController` 随时中断生成。
- **Agent 多轮 Tool Calling 状态可视化**：BFF 层实现多轮工具调用循环（`search_materials` 查询物料主数据、`get_approval_template` 匹配审批流节点、`render_business_form` 输出结构化表单），前端以 `Thinking -> Tool Calling -> Result` 三态卡片实时呈现。
- **Generative UI（对话式动态表单引擎）**：基于 JSON Schema 运行时渲染 Element Plus 表单与多行明细表，集成 `Decimal.js` 实时计算单价/数量小计与合计金额，并针对流式 JSON 异常做 Schema 校验兜底。
- **双模式运行**：支持接入 **阿里云百炼（DashScope OpenAI 兼容接口）** 实时推理，同时内置**演示剧本模式**确保无网络/无额度时仍可完整演示。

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
访问 `http://localhost:5173`。
