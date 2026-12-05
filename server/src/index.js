import "dotenv/config";
import express from "express";
import cors from "cors";
import { AGENT_TOOLS, executeTool } from "./tools.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 3001;
const BASE_URL = (process.env.DASHSCOPE_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1").replace(/\/$/, "");
const MODEL = process.env.DASHSCOPE_MODEL || "qwen-plus";

const SYSTEM_PROMPT = `你是面向企业 B 端业务（OA 审批、ERP 采购、旅游 OMS 询报价）的 AI 智能表单与工作流 Copilot。
你的核心职责：
1. 理解用户自然语言需求，优先调用 search_materials 或 get_approval_template 查询真实物料数据或审批流节点。
2. 当需要生成或修改表单时，必须调用 render_business_form 工具输出结构化 JSON Schema（字段清晰，明细表使用 type: "table"，金额小计列设置 computed: "subtotal" 并指定 unitPriceField 和 quantityField）。
3. 如果用户提供了当前表单 Schema（currentSchema），请在保留原有合理字段的基础上做增量修改后再调用 render_business_form。
4. 用简洁清晰的 Markdown 向用户说明表单结构、联动规则和审批流节点。`;

function sendSSE(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runDemoStream(res, messages, signal) {
  const lastUserMsg = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const isModify = lastUserMsg.includes("备注") || lastUserMsg.includes("必填") || lastUserMsg.includes("修改");

  sendSSE(res, "thinking", { text: "正在解析业务需求，规划表单字段与审批流..." });
  await sleep(500);
  if (signal.aborted) return;

  if (!isModify) {
    sendSSE(res, "tool_call", { id: "demo_t1", name: "search_materials", arguments: { keyword: "办公" } });
    await sleep(500);
    if (signal.aborted) return;
    const matRes = executeTool("search_materials", { keyword: "办公" });
    sendSSE(res, "tool_result", { id: "demo_t1", name: "search_materials", result: matRes });

    sendSSE(res, "tool_call", { id: "demo_t2", name: "get_approval_template", arguments: { scene: "procurement" } });
    await sleep(450);
    if (signal.aborted) return;
    const tplRes = executeTool("get_approval_template", { scene: "procurement" });
    sendSSE(res, "tool_result", { id: "demo_t2", name: "get_approval_template", result: tplRes });
  }

  const demoSchema = {
    title: "办公用品与 IT 设备采购申请单",
    description: "由 Agent 自动匹配企业物料库与采购审批流模板生成，支持明细自动汇总金额。",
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

  sendSSE(res, "tool_call", { id: "demo_t3", name: "render_business_form", arguments: { title: demoSchema.title } });
  await sleep(350);
  if (signal.aborted) return;
  sendSSE(res, "form_schema", { schema: demoSchema });
  sendSSE(res, "tool_result", { id: "demo_t3", name: "render_business_form", result: { status: "rendered" } });

  const replyText = isModify
    ? "已根据你的要求完成表单增量更新：\n\n1. 新增了 **采购补充说明** 多行文本字段。\n2. 保留原有物料明细表与 `Decimal.js` 自动汇总逻辑。\n\n你可以在右侧直接预览并测试校验。"
    : "已为你查询企业物料主数据并匹配 **采购审批流模板**，在右侧工作台实时生成了 **《办公用品与 IT 设备采购申请单》**：\n\n- **基础信息**：包含申请人、部门下拉与期望交付日期。\n- **动态明细表**：支持增删行与 `单价 × 数量` 实时高精度汇总。\n- **审批流预览**：已自动挂载 4 级采购审批节点。\n\n你可以继续对我说：`“加一个备注栏”` 来体验对话式增量修改。";

  for (const ch of replyText) {
    if (signal.aborted) return;
    sendSSE(res, "delta", { content: ch });
    await sleep(16);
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

  const { messages = [], currentSchema = null, mode = "live" } = req.body || {};

  try {
    if (mode === "demo" || !process.env.DASHSCOPE_API_KEY) {
      await runDemoStream(res, messages, controller.signal);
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

    // Multi-turn Agent Tool Calling loop (max 4 rounds)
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

        if (tc.function.name === "render_business_form" && args.fields) {
          sendSSE(res, "form_schema", { schema: args });
        }

        const result = executeTool(tc.function.name, args);
        sendSSE(res, "tool_result", { id: tc.id, name: tc.function.name, result });

        conversation.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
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
