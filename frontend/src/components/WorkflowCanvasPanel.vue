<template>
  <div class="workflow-studio">
    <div class="wf-toolbar">
      <div class="wf-input-group">
        <el-input
          v-model="workflowInput"
          size="small"
          placeholder="输入工作流测试指令，如：采购 4K 显示器 3 台（超5000元需财务复核）"
          style="width: 380px"
        />
        <el-button type="primary" size="small" :loading="isRunning" @click="runWorkflow">
          {{ isRunning ? "工作流执行中..." : "▶ 运行 Agent 工作流" }}
        </el-button>
        <el-button size="small" :disabled="isRunning" @click="addCustomToolNode">+ 添加自定义节点</el-button>
        <el-button size="small" :disabled="isRunning" @click="resetCanvas">重置画布</el-button>
      </div>
      <div class="wf-stats">
        <el-tag size="small" type="info">总耗时：{{ totalDurationMs }} ms</el-tag>
        <el-tag size="small" type="success">估算 Token：{{ totalTokens }}</el-tag>
      </div>
    </div>

    <div class="wf-main">
      <div class="canvas-wrap">
        <VueFlow
          v-model:nodes="nodes"
          v-model:edges="edges"
          fit-view-on-init
          @connect="onConnect"
          @node-click="onNodeClick"
        >
          <Background pattern-color="#cbd5e1" :gap="18" />
          <Controls />
          <MiniMap />

          <template #node-agentNode="{ data }">
            <div class="custom-node" :class="[data.status || 'idle', `type-${data.nodeType}`]">
              <div class="node-accent" />
              <div class="node-body">
                <div class="node-top">
                  <span class="node-type-badge">{{ data.nodeType.toUpperCase() }}</span>
                  <span v-if="data.durationMs !== undefined" class="node-ms">{{ data.durationMs }}ms</span>
                </div>
                <div class="node-label">{{ data.label }}</div>
                <div class="node-status-line">
                  <span class="status-dot" :class="data.status || 'idle'" />
                  <span>{{ statusText(data.status) }}</span>
                </div>
              </div>
            </div>
          </template>
        </VueFlow>
      </div>

      <aside class="trace-drawer">
        <div class="trace-header">Execution Trace & 节点调试</div>
        <div v-if="streamSummary" class="trace-summary">
          <div class="trace-sub">LLM 编排摘要</div>
          <p>{{ streamSummary }}</p>
        </div>

        <div class="trace-list">
          <div
            v-for="item in traceList"
            :key="item.nodeId"
            class="trace-item"
            :class="{ active: selectedNodeId === item.nodeId }"
            @click="selectedNodeId = item.nodeId"
          >
            <div class="trace-row">
              <strong>{{ item.label }}</strong>
              <el-tag size="small" :type="item.status === 'done' ? 'success' : item.status === 'running' ? 'primary' : 'info'">
                {{ statusText(item.status) }}
              </el-tag>
            </div>
            <div class="trace-meta">
              <span>类型: {{ item.nodeType }}</span>
              <span v-if="item.durationMs !== undefined">耗时: {{ item.durationMs }}ms</span>
              <span v-if="item.tokenEstimate">Tokens: ~{{ item.tokenEstimate }}</span>
            </div>
            <pre v-if="selectedNodeId === item.nodeId && item.output" class="trace-json">{{
              JSON.stringify(item.output, null, 2)
            }}</pre>
          </div>
          <el-empty v-if="traceList.length === 0" description="点击上方「运行 Agent 工作流」查看实时 Trace" :image-size="64" />
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { VueFlow, type Connection, type Edge, type Node } from "@vue-flow/core";
import { Background } from "@vue-flow/background";
import { Controls } from "@vue-flow/controls";
import { MiniMap } from "@vue-flow/minimap";
import { ElMessage } from "element-plus";
import "@vue-flow/core/dist/style.css";
import "@vue-flow/core/dist/theme-default.css";
import "@vue-flow/controls/dist/style.css";
import "@vue-flow/minimap/dist/style.css";
import type { CitationItem, FormSchema, WorkflowNodeStatus, WorkflowTraceItem } from "../types/copilot";

const props = defineProps<{ mode: "live" | "demo" }>();
const emit = defineEmits<{
  (e: "schema-generated", schema: FormSchema): void;
  (e: "citations-found", citations: CitationItem[]): void;
}>();

const workflowInput = ref("帮我申请采购 3 台 27寸 4K 显示器，需匹配制度规范和审批流");
const isRunning = ref(false);
const selectedNodeId = ref<string | null>(null);
const streamSummary = ref("");
const traceList = ref<WorkflowTraceItem[]>([]);

function createDefaultNodes(): Node[] {
  return [
    { id: "n1", type: "agentNode", position: { x: 40, y: 140 }, data: { label: "开始 (用户输入)", nodeType: "start", status: "idle" } },
    { id: "n2", type: "agentNode", position: { x: 250, y: 60 }, data: { label: "RAG 制度检索", nodeType: "rag", status: "idle" } },
    { id: "n3", type: "agentNode", position: { x: 250, y: 220 }, data: { label: "业务工具查询", nodeType: "tool", status: "idle" } },
    { id: "n4", type: "agentNode", position: { x: 480, y: 140 }, data: { label: "LLM 意图与编排", nodeType: "llm", status: "idle" } },
    { id: "n5", type: "agentNode", position: { x: 700, y: 140 }, data: { label: "Generative UI 输出", nodeType: "output", status: "idle" } },
  ];
}

function createDefaultEdges(): Edge[] {
  return [
    { id: "e1-2", source: "n1", target: "n2", animated: false },
    { id: "e1-3", source: "n1", target: "n3", animated: false },
    { id: "e2-4", source: "n2", target: "n4", animated: false },
    { id: "e3-4", source: "n3", target: "n4", animated: false },
    { id: "e4-5", source: "n4", target: "n5", animated: false },
  ];
}

const nodes = shallowRef<Node[]>(createDefaultNodes());
const edges = shallowRef<Edge[]>(createDefaultEdges());

function statusText(status?: WorkflowNodeStatus) {
  if (status === "running") return "执行中";
  if (status === "done") return "已完成";
  if (status === "error") return "异常";
  return "待执行";
}

const totalDurationMs = computed(() =>
  traceList.value.reduce((acc, item) => acc + (item.durationMs || 0), 0)
);
const totalTokens = computed(() =>
  traceList.value.reduce((acc, item) => acc + (item.tokenEstimate || 0), 0)
);

function onConnect(conn: Connection) {
  edges.value = [
    ...edges.value,
    {
      id: `e_${conn.source}_${conn.target}_${Date.now()}`,
      source: conn.source,
      target: conn.target,
    },
  ];
}

function onNodeClick({ node }: { node: Node }) {
  selectedNodeId.value = node.id;
}

function addCustomToolNode() {
  const id = `n_custom_${Date.now()}`;
  nodes.value = [
    ...nodes.value,
    {
      id,
      type: "agentNode",
      position: { x: 480, y: 280 },
      data: { label: "人工合规核验节点", nodeType: "human", status: "idle" },
    },
  ];
  ElMessage.success("已添加节点，可拖拽连线接入工作流");
}

function resetCanvas() {
  nodes.value = createDefaultNodes();
  edges.value = createDefaultEdges();
  traceList.value = [];
  streamSummary.value = "";
}

function updateNodeState(nodeId: string, patch: Record<string, unknown>) {
  nodes.value = nodes.value.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n));
}

async function runWorkflow() {
  if (isRunning.value) return;
  isRunning.value = true;
  traceList.value = [];
  streamSummary.value = "";
  nodes.value.forEach((n) => updateNodeState(n.id, { status: "idle", durationMs: undefined }));
  edges.value = edges.value.map((e) => ({ ...e, animated: true }));

  try {
    const resp = await fetch("/api/workflow/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodes: nodes.value,
        edges: edges.value,
        input: workflowInput.value,
        mode: props.mode,
      }),
    });

    if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);
    const reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let currentEvent = "message";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const raw of lines) {
        const line = raw.trimEnd();
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (!line.startsWith("data:")) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr) continue;

        let payload: Record<string, any>;
        try {
          payload = JSON.parse(dataStr);
        } catch {
          continue;
        }

        if (currentEvent === "node_start") {
          updateNodeState(payload.nodeId, { status: "running" });
          traceList.value.push({
            nodeId: payload.nodeId,
            label: payload.label,
            nodeType: payload.nodeType,
            status: "running",
          });
          selectedNodeId.value = payload.nodeId;
        } else if (currentEvent === "node_done") {
          updateNodeState(payload.nodeId, { status: "done", durationMs: payload.durationMs });
          const item = traceList.value.find((t) => t.nodeId === payload.nodeId);
          if (item) {
            item.status = "done";
            item.durationMs = payload.durationMs;
            item.tokenEstimate = payload.tokenEstimate;
            item.output = payload.output;
          }
        } else if (currentEvent === "delta") {
          streamSummary.value += String(payload.content || "");
        } else if (currentEvent === "form_schema" && payload.schema) {
          emit("schema-generated", payload.schema as FormSchema);
          ElMessage.success("工作流已生成表单，可切换至「协同工作台」查看并编辑");
        } else if (currentEvent === "citations" && Array.isArray(payload.citations)) {
          emit("citations-found", payload.citations as CitationItem[]);
        } else if (currentEvent === "error") {
          ElMessage.error(String(payload.message || "工作流异常"));
        }
      }
    }
  } catch (err: unknown) {
    ElMessage.error((err as Error)?.message || "工作流请求失败");
  } finally {
    isRunning.value = false;
    edges.value = edges.value.map((e) => ({ ...e, animated: false }));
  }
}
</script>

<style scoped>
.workflow-studio {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 16px;
  border: 1px solid #e2e8f0;
  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.04);
  overflow: hidden;
}
.wf-toolbar {
  padding: 12px 18px;
  border-bottom: 1px solid #e2e8f0;
  background: #fafbff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.wf-input-group {
  display: flex;
  align-items: center;
  gap: 8px;
}
.wf-stats {
  display: flex;
  gap: 8px;
}
.wf-main {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 340px;
  overflow: hidden;
}
.canvas-wrap {
  height: 100%;
  background: #f8fafc;
}
.custom-node {
  min-width: 185px;
  border-radius: 12px;
  background: #ffffff;
  border: 1.5px solid #cbd5e1;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.06);
  overflow: hidden;
  transition: all 0.2s;
}
.node-accent {
  height: 4px;
  background: #6366f1;
}
.type-start .node-accent { background: #10b981; }
.type-rag .node-accent { background: #f59e0b; }
.type-tool .node-accent { background: #06b6d4; }
.type-llm .node-accent { background: #4f46e5; }
.type-human .node-accent { background: #ec4899; }
.type-output .node-accent { background: #8b5cf6; }
.node-body {
  padding: 10px 12px;
}
.custom-node.running {
  border-color: #4f46e5;
  box-shadow: 0 0 0 4px rgba(79, 70, 229, 0.16);
}
.custom-node.done {
  border-color: #16a34a;
}
.node-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.node-type-badge {
  font-size: 10px;
  font-weight: 700;
  color: #2563eb;
  background: #eff6ff;
  padding: 1px 6px;
  border-radius: 4px;
}
.node-ms {
  font-size: 11px;
  color: #16a34a;
  font-weight: 600;
}
.node-label {
  font-size: 13px;
  font-weight: 600;
  color: #0f172a;
}
.node-status-line {
  margin-top: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: #64748b;
}
.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
}
.status-dot.running {
  background: #2563eb;
}
.status-dot.done {
  background: #16a34a;
}
.trace-drawer {
  border-left: 1px solid #e2e8f0;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  overflow: hidden;
}
.trace-header {
  padding: 12px 14px;
  font-weight: 600;
  font-size: 13.5px;
  border-bottom: 1px solid #f1f5f9;
  color: #0f172a;
}
.trace-summary {
  padding: 10px 14px;
  background: #eff6ff;
  border-bottom: 1px solid #dbeafe;
  font-size: 12px;
  color: #1e3a8a;
}
.trace-summary p {
  margin: 4px 0 0;
  white-space: pre-wrap;
}
.trace-sub {
  font-weight: 600;
}
.trace-list {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.trace-item {
  padding: 8px 10px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  cursor: pointer;
}
.trace-item.active {
  border-color: #2563eb;
  background: #f8fafc;
}
.trace-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
}
.trace-meta {
  margin-top: 4px;
  display: flex;
  gap: 10px;
  font-size: 11.5px;
  color: #64748b;
}
.trace-json {
  margin: 8px 0 0;
  padding: 8px;
  background: #0f172a;
  color: #e2e8f0;
  border-radius: 6px;
  font-size: 11px;
  max-height: 150px;
  overflow: auto;
}
</style>
