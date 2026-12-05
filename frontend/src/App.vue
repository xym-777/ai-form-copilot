<template>
  <div class="workbench">
    <header class="topbar">
      <div class="brand">
        <div class="brand-logo">AF</div>
        <div>
          <div class="brand-title">AgentFlow Studio</div>
          <div class="brand-sub">AI Agent Workflow & Generative UI</div>
        </div>
      </div>

      <nav class="nav-pills">
        <button
          v-for="tab in navTabs"
          :key="tab.value"
          class="nav-pill"
          :class="{ active: activeView === tab.value }"
          @click="activeView = tab.value"
        >
          {{ tab.label }}
        </button>
      </nav>

      <div class="topbar-actions">
        <span class="status-pill">
          <span class="status-dot-live" />
          {{ mode === "live" ? "qwen-plus 实时" : "演示剧本" }}
        </span>
        <el-segmented
          v-model="mode"
          size="small"
          :options="[
            { label: '实时 Agent', value: 'live' },
            { label: '演示模式', value: 'demo' },
          ]"
        />
      </div>
    </header>

    <!-- View 1: Copilot Workbench -->
    <main v-show="activeView === 'copilot'" class="main-split">
      <section class="chat-pane">
        <div class="session-bar">
          <div class="session-left">
            <span class="session-label">当前会话</span>
            <el-select
              :model-value="activeSessionId"
              size="small"
              style="width: 190px"
              @change="switchSession"
            >
              <el-option v-for="s in sessions" :key="s.id" :label="s.title" :value="s.id" />
            </el-select>
          </div>
          <el-button size="small" type="primary" plain :disabled="isStreaming" @click="createNewSession">
            + 新建会话
          </el-button>
        </div>

        <div ref="msgListRef" class="message-list">
          <div v-for="msg in messages" :key="msg.id" class="msg-row" :class="msg.role">
            <div v-if="msg.role === 'assistant'" class="avatar ai">AI</div>
            <div class="msg-bubble">
              <template v-if="msg.steps?.length">
                <AgentStepCard v-for="step in msg.steps" :key="step.id" :step="step" />
              </template>

              <MarkdownRenderer v-if="msg.content" :content="msg.content" />
              <div v-if="msg.isStreaming && !msg.content" class="typing-hint">
                <span class="pulse-dot" /> Agent 正在思考并组织输出...
              </div>

              <!-- RAG Citations -->
              <div v-if="msg.citations?.length" class="citation-bar">
                <span class="citation-label">制度溯源</span>
                <button
                  v-for="c in msg.citations"
                  :key="c.id"
                  class="citation-chip"
                  @click="openCitation(c)"
                >
                  [{{ c.citationIndex }}] {{ c.docTitle }}
                </button>
              </div>

              <!-- Human-in-the-Loop Approval Card -->
              <div v-if="msg.humanConfirm" class="hitl-card">
                <div class="hitl-header">
                  <span class="hitl-badge">人工协同确认</span>
                  <span class="hitl-title">{{ msg.humanConfirm.title }}</span>
                </div>
                <p class="hitl-desc">{{ msg.humanConfirm.summary }}</p>
                <div v-if="msg.humanConfirm.status === 'pending'" class="hitl-actions">
                  <el-button
                    size="small"
                    type="primary"
                    :disabled="isStreaming"
                    @click="submitApprovalDecision(msg.id, true)"
                  >
                    批准挂载并生成表单
                  </el-button>
                  <el-button
                    size="small"
                    plain
                    :disabled="isStreaming"
                    @click="submitApprovalDecision(msg.id, false)"
                  >
                    跳过财务复核
                  </el-button>
                </div>
                <el-tag v-else size="small" :type="msg.humanConfirm.status === 'approved' ? 'success' : 'info'">
                  {{ msg.humanConfirm.status === "approved" ? "✓ 已人工批准执行" : "已跳过财务复核" }}
                </el-tag>
              </div>

              <el-alert v-if="msg.error" :title="msg.error" type="error" :closable="false" show-icon />
            </div>
          </div>
        </div>

        <div class="composer-dock">
          <div class="quick-prompts">
            <button
              v-for="p in quickPrompts"
              :key="p.label"
              class="prompt-chip"
              @click="handleSend(p.prompt)"
            >
              {{ p.label }}
            </button>
          </div>

          <div class="composer-box">
            <el-input
              v-model="inputText"
              type="textarea"
              :rows="2"
              resize="none"
              placeholder="描述业务需求，例如：帮我生成一个采购申请单（Enter 发送，Shift+Enter 换行）..."
              @keydown.enter.exact.prevent="handleSend()"
            />
            <div class="composer-actions">
              <el-button v-if="isStreaming" type="danger" plain size="small" @click="stopStreaming">
                停止生成
              </el-button>
              <el-button
                v-else
                type="primary"
                size="small"
                :disabled="!inputText.trim()"
                @click="handleSend()"
              >
                发送 ↵
              </el-button>
            </div>
          </div>
        </div>
      </section>

      <section class="form-pane">
        <GenerativeFormPanel :schema="currentSchema" />
      </section>
    </main>

    <!-- View 2: Vue Flow Agent Workflow Studio -->
    <main v-show="activeView === 'workflow'" class="full-pane">
      <WorkflowCanvasPanel
        :mode="mode"
        @schema-generated="handleWorkflowSchema"
        @citations-found="handleWorkflowCitations"
      />
    </main>

    <!-- View 3: RAG Knowledge Base -->
    <main v-show="activeView === 'knowledge'" class="full-pane">
      <KnowledgeBasePanel />
    </main>

    <el-drawer v-model="citationDrawerVisible" title="RAG 知识库原文溯源高亮" size="420px">
      <div v-if="activeCitation" class="citation-drawer-body">
        <el-tag type="primary">[{{ activeCitation.citationIndex }}] 匹配度 {{ activeCitation.score }}</el-tag>
        <h4>{{ activeCitation.docTitle }}</h4>
        <div class="highlight-chunk">{{ activeCitation.content }}</div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import AgentStepCard from "./components/AgentStepCard.vue";
import GenerativeFormPanel from "./components/GenerativeFormPanel.vue";
import KnowledgeBasePanel from "./components/KnowledgeBasePanel.vue";
import MarkdownRenderer from "./components/MarkdownRenderer.vue";
import WorkflowCanvasPanel from "./components/WorkflowCanvasPanel.vue";
import { useChatStream } from "./composables/useChatStream";
import type { CitationItem, FormSchema } from "./types/copilot";

const navTabs = [
  { label: "智能协同工作台", value: "copilot" as const },
  { label: "Agent 工作流画布", value: "workflow" as const },
  { label: "企业知识库 (RAG)", value: "knowledge" as const },
];

const activeView = ref<"copilot" | "workflow" | "knowledge">("copilot");
const currentSchema = ref<FormSchema | null>(null);
const inputText = ref("");
const msgListRef = ref<HTMLElement>();
const citationDrawerVisible = ref(false);
const activeCitation = ref<CitationItem | null>(null);

const {
  sessions,
  activeSessionId,
  messages,
  isStreaming,
  mode,
  createNewSession,
  switchSession,
  sendMessage,
  stopStreaming,
  submitApprovalDecision,
} = useChatStream((schema) => {
  currentSchema.value = schema;
});

const quickPrompts = [
  { label: "✨ 采购申请单（RAG+人工确认）", prompt: "帮我生成一个办公用品采购申请单，先查一下制度规范、物料价格和审批流" },
  { label: "🚗 企业用车申请单", prompt: "生成一个企业用车申请单，包含用车人、出发时间、目的地和出车归还审批流" },
  { label: "✏️ 追加备注栏（增量修改）", prompt: "在当前表单里加一个采购补充说明的备注栏" },
];

function handleSend(preset?: string) {
  const text = preset ?? inputText.value;
  if (!text.trim() || isStreaming.value) return;
  if (!preset) inputText.value = "";
  sendMessage(text, currentSchema.value);
}

function openCitation(c: CitationItem) {
  activeCitation.value = c;
  citationDrawerVisible.value = true;
}

function handleWorkflowSchema(schema: FormSchema) {
  currentSchema.value = schema;
}

function handleWorkflowCitations(citations: CitationItem[]) {
  if (citations.length > 0) {
    activeCitation.value = citations[0];
  }
}

watch(
  () => messages.value.map((m) => m.content + (m.steps?.length || 0)).join(""),
  async () => {
    await nextTick();
    if (msgListRef.value) {
      msgListRef.value.scrollTop = msgListRef.value.scrollHeight;
    }
  }
);
</script>

<style scoped>
.workbench {
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: radial-gradient(circle at top left, #eef2ff 0%, #f6f8fc 38%, #f8fafc 100%);
}
.topbar {
  height: 60px;
  padding: 0 22px;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}
.brand-logo {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(135deg, #4f46e5, #7c3aed);
  color: #ffffff;
  font-weight: 800;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 10px rgba(79, 70, 229, 0.25);
}
.brand-title {
  font-weight: 700;
  font-size: 15px;
  color: #0f172a;
  line-height: 1.2;
}
.brand-sub {
  font-size: 11px;
  color: #64748b;
}
.nav-pills {
  display: flex;
  background: #f1f5f9;
  padding: 4px;
  border-radius: 10px;
  gap: 4px;
}
.nav-pill {
  border: none;
  background: transparent;
  padding: 6px 14px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 500;
  color: #475569;
  cursor: pointer;
  transition: all 0.18s;
}
.nav-pill:hover {
  color: #0f172a;
}
.nav-pill.active {
  background: #ffffff;
  color: #4f46e5;
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08);
}
.topbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #047857;
  font-size: 12px;
  font-weight: 500;
}
.status-dot-live {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #10b981;
}
.main-split {
  flex: 1;
  display: grid;
  grid-template-columns: 44% 56%;
  gap: 16px;
  padding: 16px 20px;
  overflow: hidden;
}
.full-pane {
  flex: 1;
  padding: 16px 20px;
  overflow: hidden;
}
.chat-pane {
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 16px;
  border: 1px solid #e2e8f0;
  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.04);
  overflow: hidden;
}
.session-bar {
  padding: 10px 16px;
  border-bottom: 1px solid #f1f5f9;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #fafbff;
}
.session-left {
  display: flex;
  align-items: center;
  gap: 8px;
}
.session-label {
  font-size: 12px;
  color: #64748b;
  font-weight: 500;
}
.message-list {
  flex: 1;
  overflow-y: auto;
  padding: 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.msg-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.msg-row.user {
  justify-content: flex-end;
}
.avatar.ai {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: linear-gradient(135deg, #4f46e5, #818cf8);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-top: 2px;
}
.msg-bubble {
  max-width: 88%;
  padding: 12px 15px;
  border-radius: 14px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}
.msg-row.user .msg-bubble {
  background: linear-gradient(135deg, #4f46e5, #6366f1);
  border-color: transparent;
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(79, 70, 229, 0.2);
}
.msg-row.user .msg-bubble :deep(.markdown-body),
.msg-row.user .msg-bubble :deep(p) {
  color: #ffffff;
}
.typing-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #64748b;
}
.pulse-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #4f46e5;
  animation: pulse 1.2s infinite ease-in-out;
}
@keyframes pulse {
  0%, 100% { opacity: 0.3; transform: scale(0.9); }
  50% { opacity: 1; transform: scale(1.15); }
}
.citation-bar {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed #cbd5e1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.citation-label {
  font-size: 11.5px;
  color: #64748b;
  font-weight: 500;
}
.citation-chip {
  border: 1px solid #fde68a;
  background: #fffbeb;
  color: #b45309;
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s;
}
.citation-chip:hover {
  background: #fef3c7;
}
.hitl-card {
  margin-top: 12px;
  padding: 12px 14px;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 10px;
}
.hitl-header {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hitl-badge {
  background: #f59e0b;
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
}
.hitl-title {
  font-size: 13px;
  font-weight: 700;
  color: #92400e;
}
.hitl-desc {
  margin: 6px 0 10px;
  font-size: 12.5px;
  color: #78350f;
  line-height: 1.5;
}
.hitl-actions {
  display: flex;
  gap: 8px;
}
.composer-dock {
  padding: 10px 14px 14px;
  background: #fafbff;
  border-top: 1px solid #f1f5f9;
}
.quick-prompts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.prompt-chip {
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s;
}
.prompt-chip:hover {
  border-color: #a5b4fc;
  color: #4f46e5;
  background: #eef2ff;
}
.composer-box {
  display: flex;
  gap: 10px;
  align-items: flex-end;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  padding: 8px 10px;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.composer-box:focus-within {
  border-color: #4f46e5;
  box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12);
}
.composer-box :deep(.el-textarea__inner) {
  border: none;
  box-shadow: none;
  padding: 2px 4px;
}
.composer-actions {
  display: flex;
  flex-direction: column;
}
.form-pane {
  overflow: hidden;
}
.citation-drawer-body h4 {
  margin: 12px 0 8px;
  color: #0f172a;
}
.highlight-chunk {
  padding: 14px;
  background: #fef9c3;
  border: 1px solid #fde047;
  border-radius: 8px;
  font-size: 14px;
  line-height: 1.7;
  color: #1e293b;
}
</style>
