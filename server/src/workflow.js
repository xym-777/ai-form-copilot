import { searchKnowledge } from "./rag.js";
import { executeTool } from "./tools.js";

export function topologicalSort(nodes = [], edges = []) {
  const inDegree = new Map();
  const adj = new Map();
  const nodeMap = new Map();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const e of edges) {
    if (nodeMap.has(e.source) && nodeMap.has(e.target)) {
      adj.get(e.source).push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
    }
  }

  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  const ordered = [];
  while (queue.length > 0) {
    const curr = queue.shift();
    ordered.push(nodeMap.get(curr));
    for (const next of adj.get(curr) || []) {
      const nextDeg = (inDegree.get(next) || 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (ordered.length !== nodes.length) {
    throw new Error("工作流画布存在循环依赖（Cycle），请检查连线后重试");
  }
  return ordered;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runWorkflowDAG({ nodes, edges, input, mode, sendSSE, signal, callLLM }) {
  const orderedNodes = topologicalSort(nodes, edges);
  const context = {
    userInput: input,
    citations: [],
    materials: null,
    approvalTemplate: null,
    formSchema: null,
  };

  for (const node of orderedNodes) {
    if (signal.aborted) return;
    const nodeType = node.data?.nodeType || node.type || "custom";
    const startAt = Date.now();

    sendSSE("node_start", {
      nodeId: node.id,
      label: node.data?.label || node.id,
      nodeType,
    });

    let output = {};
    let tokenEstimate = 0;

    if (nodeType === "start") {
      await sleep(220);
      output = { query: input };
    } else if (nodeType === "rag") {
      await sleep(320);
      const hits = searchKnowledge(input, 3);
      context.citations = hits;
      output = { hitCount: hits.length, citations: hits };
      if (hits.length > 0) {
        sendSSE("citations", { citations: hits });
      }
      tokenEstimate = hits.reduce((acc, h) => acc + h.content.length, 0);
    } else if (nodeType === "tool") {
      await sleep(300);
      const isVehicle = /用车|车辆|派车/.test(input);
      const scene = isVehicle ? "vehicle" : /旅游|团房|报价|酒店/.test(input) ? "quotation" : "procurement";
      context.materials = executeTool("search_materials", { keyword: isVehicle ? "" : "办公" });
      context.approvalTemplate = executeTool("get_approval_template", { scene });
      output = {
        materialsCount: context.materials.total,
        approvalScene: scene,
        nodesCount: context.approvalTemplate.nodes?.length || 0,
      };
      tokenEstimate = 180;
    } else if (nodeType === "llm") {
      if (mode === "live" && callLLM) {
        const promptText = `用户需求：${input}\n\n检索到的制度规范：${JSON.stringify(
          context.citations.map((c) => `[${c.citationIndex}] ${c.content}`)
        )}\n\n审批模板：${JSON.stringify(context.approvalTemplate)}\n\n物料参考：${JSON.stringify(
          context.materials?.items?.slice(0, 3) || []
        )}\n\n请用简短 Markdown 总结你的编排方案（如有引用规范请标注 [1]、[2]），并调用 render_business_form 输出表单 Schema。`;

        const llmRes = await callLLM(promptText);
        if (llmRes.formSchema) {
          context.formSchema = llmRes.formSchema;
        }
        output = { summaryLength: llmRes.text.length, hasSchema: Boolean(llmRes.formSchema) };
        tokenEstimate = Math.max(120, Math.round(llmRes.text.length * 1.4));
      } else {
        await sleep(480);
        const tpl = context.approvalTemplate || executeTool("get_approval_template", { scene: "procurement" });
        context.formSchema = {
          title: `${tpl.name || "智能业务"}申请单`,
          description: "由 AgentFlow DAG 工作流编排引擎自动生成（已关联知识库规范 [1][2]）",
          fields: [
            { key: "applicant", label: "申请人", type: "input", required: true, defaultValue: "薛瑜曼" },
            {
              key: "department",
              label: "所属部门",
              type: "select",
              required: true,
              options: [
                { label: "技术研发部", value: "rd" },
                { label: "行政采购部", value: "admin" },
              ],
            },
            { key: "expectedDate", label: "期望日期", type: "date", required: true },
            {
              key: "items",
              label: "采购明细",
              type: "table",
              required: true,
              columns: [
                { key: "name", label: "名称", type: "input" },
                { key: "unitPrice", label: "单价(元)", type: "number" },
                { key: "quantity", label: "数量", type: "number" },
                { key: "subtotal", label: "小计(元)", type: "number", computed: "subtotal", unitPriceField: "unitPrice", quantityField: "quantity" },
              ],
            },
          ],
          approvalNodes: tpl.nodes || [],
        };
        const msg = `已完成工作流编排：\n- 已检索制度规范 [1]，单笔超 5000 元将触发财务复核 [2]。\n- 已自动生成 **${context.formSchema.title}** 并挂载 ${context.formSchema.approvalNodes.length} 个审批节点。`;
        for (const ch of msg) {
          if (signal.aborted) return;
          sendSSE("delta", { content: ch });
          await sleep(12);
        }
        output = { generatedTitle: context.formSchema.title };
        tokenEstimate = 240;
      }
    } else if (nodeType === "human") {
      await sleep(250);
      output = { status: "awaiting_confirmation", policy: "超预算/敏感字段人工核验" };
    } else if (nodeType === "output") {
      await sleep(220);
      if (context.formSchema) {
        sendSSE("form_schema", { schema: context.formSchema });
      }
      output = { rendered: Boolean(context.formSchema), title: context.formSchema?.title || "" };
    }

    const durationMs = Date.now() - startAt;
    sendSSE("node_done", {
      nodeId: node.id,
      label: node.data?.label || node.id,
      nodeType,
      durationMs,
      tokenEstimate,
      input: nodeType === "start" ? { input } : { prevContextKeys: Object.keys(context) },
      output,
    });
  }
}
