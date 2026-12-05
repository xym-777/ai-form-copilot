import "dotenv/config";
import express from "express";
import cors from "cors";
import { AGENT_TOOLS, executeTool } from "./tools.js";
import { addKnowledgeDocument, listKnowledgeChunks, searchKnowledge } from "./rag.js";
import { runWorkflowDAG } from "./workflow.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 3001;
const BASE_URL = (process.env.DASHSCOPE_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1").replace(/\/$/, "");
const MODEL = process.env.DASHSCOPE_MODEL || "qwen-plus";

const SYSTEM_PROMPT = `你是面向企业 B 端业务（OA 审批、ERP 采购、旅游 OMS 询报价）的 AI 智能表单与 Agent 工作流 Copilot。
你的核心职责：
1. 优先调用 search_knowledge_base 检索企业内部制度与审批规范，并在回答中使用 [1]、[2] 引用编号标注依据。
2. 结合业务需要调用 search_materials 或 get_approval_template 查询真实物料数据或审批流节点。
3. 当需要生成或修改表单时，必须调用 render_business_form 工具输出结构化 JSON Schema（明细表使用 type: "table"，金额小计列设置 computed: "subtotal" 并指定 unitPriceField 和 quantityField）。
4. 如果用户提供了当前表单 Schema（currentSchema），请在保留原有合理字段的基础上做增量修改后再调用 render_business_form。
5. 用简洁清晰的 Markdown 向用户说明表单结构、制度依据 [1][2] 和审批流节点。`;

function sendSSE(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runDemoStream(res, messages, signal, approvalDecision) {
  if (approvalDecision) {
    sendSSE(res, "thinking", { text: approvalDecision.approved ? "已收到人工批准，继续挂载财务复核节点并渲染表单..." : "用户已拒绝高额审批挂载，保留基础审批流..." });
    await sleep(350);
    if (signal.aborted) return;
    if (approvalDecision.pendingSchema) {
      const finalSchema = { ...approvalDecision.pendingSchema };
      if (!approvalDecision.approved && Array.isArray(finalSchema.approvalNodes)) {
        finalSchema.approvalNodes = finalSchema.approvalNodes.filter((n) => n.id !== "finance_confirm");
      }
      sendSSE(res, "form_schema", { schema: finalSchema });
    }
    const msg = approvalDecision.approved
      ? "已通过人工确认，正式为您激活 **4 级采购审批流（含财务复核）** 并同步右侧表单。"
      : "已按您的选择跳过财务复核节点，仅保留部门与采购审批流。";
    for (const ch of msg) {
      if (signal.aborted) return;
      sendSSE(res, "delta", { content: ch });
      await sleep(14);
    }
    sendSSE(res, "done", {});
    return;
  }

  const lastUserMsg = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const isModify = lastUserMsg.includes("备注") || lastUserMsg.includes("必填") || lastUserMsg.includes("修改");

  sendSSE(res, "thinking", { text: "正在检索企业制度知识库并规划工具调用..." });
  await sleep(420);
  if (signal.aborted) return;

  if (!isModify) {
    sendSSE(res, "tool_call", { id: "demo_rag", name: "search_knowledge_base", arguments: { query: lastUserMsg } });
    await sleep(380);
    if (signal.aborted) return;
    const ragHits = searchKnowledge(lastUserMsg || "采购 5000 财务复核", 3);
    if (ragHits.length > 0) {
      sendSSE(res, "citations", { citations: ragHits });
    }
    sendSSE(res, "tool_result", { id: "demo_rag", name: "search_knowledge_base", result: { total: ragHits.length, citations: ragHits } });

    sendSSE(res, "tool_call", { id: "demo_t1", name: "search_materials", arguments: { keyword: "办公" } });
    await sleep(400);
    if (signal.aborted) return;
    const matRes = executeTool("search_materials", { keyword: "办公" });
    sendSSE(res, "tool_result", { id: "demo_t1", name: "search_materials", result: matRes });

    sendSSE(res, "tool_call", { id: "demo_t2", name: "get_approval_template", arguments: { scene: "procurement" } });
    await sleep(350);
    if (signal.aborted) return;
    const tplRes = executeTool("get_approval_template", { scene: "procurement" });
    sendSSE(res, "tool_result", { id: "demo_t2", name: "get_approval_template", result: tplRes });
  }

  const demoSchema = {
    title: "办公用品与 IT 设备采购申请单",
    description: "已关联企业采购管理办法 [1][2]，支持明细自动汇总与超额审批协同确认。",
    fields: [
      { key: "applicant", label: "申请人", type: "input", required: true, placeholder: "请输入申请人姓名", defaultValue: "薛瑜曼" },
      {
        key: "department",
        label: "申请部门",
        type: "select",
        required: true,
        options: [
          { label: "技术研发部", value: "rd" },
          { label: "产品运营部", value: "ops" },
          { label: "行政人事部", value: "hr" },
        ],
      },
      { key: "expectedDate", label: "期望交付日期", type: "date", required: true },
      ...(isModify ? [{ key: "remark", label: "采购补充说明", type: "textarea", required: false, placeholder: "请输入紧急程度或特殊说明" }] : []),
      {
        key: "items",
        label: "采购物料明细",
        type: "table",
        required: true,
        columns: [
          {
            key: "materialName",
            label: "物料名称",
            type: "select",
            options: [
              { label: "A4 打印纸 (118.5元/箱)", value: "A4 打印纸" },
              { label: "人体工学办公椅 (860元/把)", value: "人体工学办公椅" },
              { label: "Type-C 扩展坞 (249元/个)", value: "Type-C 扩展坞" },
            ],
          },
          { key: "unitPrice", label: "单价(元)", type: "number" },
          { key: "quantity", label: "数量", type: "number" },
          { key: "subtotal", label: "小计(元)", type: "number", computed: "subtotal", unitPriceField: "unitPrice", quantityField: "quantity" },
        ],
      },
    ],
    approvalNodes: [
      { id: "apply", label: "申请人发起", role: "发起人" },
      { id: "dept_leader", label: "部门负责人审批", role: "部门主管" },
      { id: "purchase_audit", label: "采购专员核价", role: "采购部" },
      { id: "finance_confirm", label: "财务复核（超5000元）", role: "财务部" },
    ],
  };

  if (!isModify && (lastUserMsg.includes("采购") || lastUserMsg.includes("5000"))) {
    const replyText = "已检索《企业采购与预算审批管理办法》[1]，单笔超 5000 元需追加财务部复核 [2]。\n\n检测到当前包含高额采购审批节点，请先在下方确认是否挂载财务复核流程：";
    for (const ch of replyText) {
      if (signal.aborted) return;
      sendSSE(res, "delta", { content: ch });
      await sleep(14);
    }
    sendSSE(res, "human_confirm", {
      confirmId: `hc_${Date.now()}`,
      title: "Human-in-the-Loop：高额采购审批确认",
      summary: "依据制度 [2]，将为您挂载「财务复核（超5000元）」审批节点并渲染采购表单，是否确认？",
      pendingSchema: demoSchema,
    });
    sendSSE(res, "done", {});
    return;
  }

  sendSSE(res, "tool_call", { id: "demo_t3", name: "render_business_form", arguments: { title: demoSchema.title } });
  await sleep(300);
  if (signal.aborted) return;
  sendSSE(res, "form_schema", { schema: demoSchema });
  sendSSE(res, "tool_result", { id: "demo_t3", name: "render_business_form", result: { status: "rendered" } });

  const replyText = isModify
    ? "已完成表单增量更新，新增 **采购补充说明** 字段并保留原有 `Decimal.js` 自动汇总逻辑。"
    : "已生成 **《办公用品与 IT 设备采购申请单》** [1][2]。";

  for (const ch of replyText) {
    if (signal.aborted) return;
    sendSSE(res, "delta", { content: ch });
    await sleep(14);
  }
  sendSSE(res, "done", {});
}

async function callDashScopeStream(apiMessages, signal, onChunk) {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  const resp = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: apiMessages,
      tools: AGENT_TOOLS,
      stream: true,
    }),
    signal,
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Bailian API error ${resp.status}: ${errText}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  const toolCallsMap = new Map();
  let assistantText = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (dataStr === "[DONE]") continue;

      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }

      const delta = parsed.choices?.[0]?.delta;
      if (!delta) continue;

      if (delta.content) {
        assistantText += delta.content;
        onChunk(delta.content);
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          if (!toolCallsMap.has(idx)) {
            toolCallsMap.set(idx, {
              id: tc.id || `call_${idx}`,
              type: "function",
              function: { name: tc.function?.name || "", arguments: tc.function?.arguments || "" },
            });
          } else {
            const existing = toolCallsMap.get(idx);
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.function.name += tc.function.name;
            if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
          }
        }
      }
    }
  }

  return {
    assistantText,
    toolCalls: Array.from(toolCallsMap.values()),
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hasApiKey: Boolean(process.env.DASHSCOPE_API_KEY), model: MODEL });
});

// RAG Knowledge Base APIs
app.get("/api/knowledge", (_req, res) => {
  res.json({ chunks: listKnowledgeChunks() });
});

app.post("/api/knowledge/upload", (req, res) => {
  const { title, content } = req.body || {};
  if (!content || !String(content).trim()) {
    return res.status(400).json({ error: "文档内容不能为空" });
  }
  const newChunks = addKnowledgeDocument(title, content);
  res.json({ ok: true, added: newChunks.length, chunks: listKnowledgeChunks() });
});

app.post("/api/knowledge/search", (req, res) => {
  const { query = "" } = req.body || {};
  res.json({ hits: searchKnowledge(query, 4) });
});

// DAG Workflow SSE Execution API
app.post("/api/workflow/run", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  const { nodes = [], edges = [], input = "", mode = "live" } = req.body || {};

  try {
    await runWorkflowDAG({
      nodes,
      edges,
      input,
      mode: mode === "live" && process.env.DASHSCOPE_API_KEY ? "live" : "demo",
      sendSSE: (ev, data) => sendSSE(res, ev, data),
      signal: controller.signal,
      callLLM: async (promptText) => {
        let formSchema = null;
        let fullText = "";
        const conv = [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: promptText },
        ];
        for (let r = 0; r < 2; r++) {
          const { assistantText, toolCalls } = await callDashScopeStream(conv, controller.signal, (chunk) => {
            fullText += chunk;
            sendSSE(res, "delta", { content: chunk });
          });
          if (toolCalls.length === 0) break;
          conv.push({ role: "assistant", content: assistantText || null, tool_calls: toolCalls });
          for (const tc of toolCalls) {
            let args = {};
            try {
              args = JSON.parse(tc.function.arguments || "{}");
            } catch {
              args = {};
            }
            if (tc.function.name === "render_business_form" && args.fields) {
              formSchema = args;
            }
            const result = executeTool(tc.function.name, args);
            conv.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(result) });
          }
        }
        return { text: fullText, formSchema };
      },
    });
    sendSSE(res, "workflow_done", {});
    res.end();
  } catch (err) {
    if (err.name !== "AbortError") {
      sendSSE(res, "error", { message: err.message || "工作流执行失败" });
    }
    res.end();
  }
});

// Chat Copilot SSE API (supports Human-in-the-Loop & RAG Citations)
app.post("/api/chat", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  const { messages = [], currentSchema = null, mode = "live", approvalDecision = null } = req.body || {};

  try {
    if (mode === "demo" || !process.env.DASHSCOPE_API_KEY || approvalDecision) {
      await runDemoStream(res, messages, controller.signal, approvalDecision);
      return res.end();
    }

    const schemaContext = currentSchema
      ? `\n\n当前右侧工作台已渲染的表单 Schema 为：\n\`\`\`json\n${JSON.stringify(currentSchema)}\n\`\`\``
      : "";

    const conversation = [
      { role: "system", content: SYSTEM_PROMPT + schemaContext },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    sendSSE(res, "thinking", { text: "Agent 正在分析意图并规划工具调用..." });

    let pendingHumanConfirm = null;

    for (let round = 0; round < 4; round++) {
      if (controller.signal.aborted) break;

      const { assistantText, toolCalls } = await callDashScopeStream(
        conversation,
        controller.signal,
        (chunk) => sendSSE(res, "delta", { content: chunk })
      );

      if (toolCalls.length === 0) {
        break;
      }

      conversation.push({
        role: "assistant",
        content: assistantText || null,
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        let args = {};
        try {
          args = JSON.parse(tc.function.arguments || "{}");
        } catch {
          args = { raw: tc.function.arguments };
        }

        sendSSE(res, "tool_call", { id: tc.id, name: tc.function.name, arguments: args });

        const result = executeTool(tc.function.name, args);

        if (tc.function.name === "search_knowledge_base" && Array.isArray(result.citations) && result.citations.length > 0) {
          sendSSE(res, "citations", { citations: result.citations });
        }

        if (tc.function.name === "render_business_form" && args.fields) {
          const hasFinanceNode = Array.isArray(args.approvalNodes) && args.approvalNodes.some((n) => n.label?.includes("财务"));
          if (hasFinanceNode && !currentSchema) {
            pendingHumanConfirm = {
              confirmId: `hc_${Date.now()}`,
              title: "Human-in-the-Loop：高额财务复核节点确认",
              summary: `检测到表单「${args.title}」包含财务复核审批节点，是否确认挂载并渲染至工作台？`,
              pendingSchema: args,
            };
          } else {
            sendSSE(res, "form_schema", { schema: args });
          }
        }

        sendSSE(res, "tool_result", { id: tc.id, name: tc.function.name, result });

        conversation.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
    }

    if (pendingHumanConfirm) {
      sendSSE(res, "human_confirm", pendingHumanConfirm);
    }

    sendSSE(res, "done", {});
    res.end();
  } catch (err) {
    if (err.name !== "AbortError") {
      sendSSE(res, "error", { message: err.message || "请求大模型失败" });
    }
    res.end();
  }
});

app.listen(PORT, () => {
  console.log(`[ai-form-copilot-server] listening on http://localhost:${PORT} (model: ${MODEL})`);
});
