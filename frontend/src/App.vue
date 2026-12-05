<template>
  <div class="workbench">
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot" />
        <span class="brand-title">AgentFlow Studio</span>
        <el-radio-group v-model="activeView" size="small" style="margin-left: 12px">
          <el-radio-button value="copilot">智能协同工作台</el-radio-button>
          <el-radio-button value="workflow">Agent 工作流画布</el-radio-button>
          <el-radio-button value="knowledge">企业知识库 (RAG)</el-radio-button>
        </el-radio-group>
      </div>
      <div class="topbar-actions">
        <span class="mode-label">运行模式：</span>
        <el-segmented
          v-model="mode"
          size="small"
          :options="[
            { label: '百炼实时 Agent', value: 'live' },
            { label: '内置演示剧本', value: 'demo' },
          ]"
        />
      </div>
    </header>

    <!-- View 1: Copilot Workbench (Multi-session + RAG Citations + Human-in-the-Loop + Generative UI) -->
    <main v-show="activeView === 'copilot'" class="main-split">
      <section class="chat-pane">
        <div class="session-bar">
          <el-select
            :model-value="activeSessionId"
            size="small"
            style="width: 200px"
            @change="switchSession"
          >
            <el-option v-for="s in sessions" :key="s.id" :label="s.title" :value="s.id" />
          </el-select>
          <el-button size="small" plain :disabled="isStreaming" @click="createNewSession">+ 新建会话</el-button>
        </div>

        <div ref="msgListRef" class="message-list">
          <div v-for="msg in messages" :key="msg.id" class="msg-row" :class="msg.role">
            <div class="msg-bubble">
              <template v-if="msg.steps?.length">
                <AgentStepCard v-for="step in msg.steps" :key="step.id" :step="step" />
              </template>

              <MarkdownRenderer v-if="msg.content" :content="msg.content" />
              <div v-if="msg.isStreaming && !msg.content" class="typing-hint">Agent 正在响应...</div>

              <!-- RAG Citations -->
              <div v-if="msg.citations?.length" class="citation-bar">
                <span class="citation-label">制度引用溯源：</span>
                <el-tag
                  v-for="c in msg.citations"
                  :key="c.id"
                  size="small"
                  type="warning"
                  effect="light"
                  class="citation-chip"
                  @click="openCitation(c)"
                >
                  [{{ c.citationIndex }}] {{ c.docTitle }}
                </el-tag>
              </div>

              <!-- Human-in-the-Loop Approval Card -->
              <div v-if="msg.humanConfirm" class="hitl-card">
                <div class="hitl-title">{{ msg.humanConfirm.title }}</div>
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
                  {{ msg.humanConfirm.status === "approved" ? "已人工批准执行" : "已跳过财务复核" }}
                </el-tag>
              </div>

              <el-alert v-if="msg.error" :title="msg.error" type="error" :closable="false" show-icon />
            </div>
          </div>
        </div>

        <div class="quick-prompts">
          <el-tag
            v-for="p in quickPrompts"
            :key="p.label"
            class="prompt-chip"
            effect="light"
            @click="handleSend(p.prompt)"
          >
            {{ p.label }}
          </el-tag>
        </div>

        <div class="composer">
          <el-input
            v-model="inputText"
            type="textarea"
            :rows="2"
            resize="none"
            placeholder="输入业务需求（Enter 发送，Shift+Enter 换行）..."
            @keydown.enter.exact.prevent="handleSend()"
          />
          <div class="composer-actions">
            <el-button v-if="isStreaming" type="danger" plain @click="stopStreaming">停止生成</el-button>
            <el-button v-else type="primary" :disabled="!inputText.trim()" @click="handleSend()">发送</el-button>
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

    <!-- Citation Detail Drawer -->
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
  { label: "采购申请单（RAG+人工确认）", prompt: "帮我生成一个办公用品采购申请单，先查一下制度规范、物料价格和审批流" },
  { label: "企业用车申请单", prompt: "生成一个企业用车申请单，包含用车人、出发时间、目的地和出车归还审批流" },
  { label: "追加备注栏（增量修改）", prompt: "在当前表单里加一个采购补充说明的备注栏" },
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
  background: #f1f5f9;
}
.topbar {
  height: 54px;
  padding: 0 20px;
  background: #ffffff;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}
.brand-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #2563eb;
}
.brand-title {
  font-weight: 700;
  font-size: 15px;
  color: #0f172a;
}
.topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.mode-label {
  font-size: 12.5px;
  color: #64748b;
}
.main-split {
  flex: 1;
  display: grid;
  grid-template-columns: 44% 56%;
  gap: 14px;
  padding: 14px;
  overflow: hidden;
}
.full-pane {
  flex: 1;
  padding: 14px;
  overflow: hidden;
}
.chat-pane {
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  overflow: hidden;
}
.session-bar {
  padding: 8px 14px;
  border-bottom: 1px solid #f1f5f9;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #f8fafc;
}
.message-list {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.msg-row {
  display: flex;
}
.msg-row.user {
  justify-content: flex-end;
}
.msg-bubble {
  max-width: 92%;
  padding: 10px 14px;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
}
.msg-row.user .msg-bubble {
  background: #eff6ff;
  border-color: #bfdbfe;
}
.typing-hint {
  font-size: 13px;
  color: #64748b;
}
.citation-bar {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed #cbd5e1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.citation-label {
  font-size: 12px;
  color: #64748b;
}
.citation-chip {
  cursor: pointer;
}
.hitl-card {
  margin-top: 10px;
  padding: 10px 12px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  border-radius: 8px;
}
.hitl-title {
  font-size: 13px;
  font-weight: 700;
  color: #92400e;
}
.hitl-desc {
  margin: 4px 0 8px;
  font-size: 12.5px;
  color: #78350f;
}
.hitl-actions {
  display: flex;
  gap: 8px;
}
.quick-prompts {
  padding: 8px 14px 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  border-top: 1px solid #f1f5f9;
}
.prompt-chip {
  cursor: pointer;
}
.composer {
  padding: 10px 14px 14px;
  display: flex;
  gap: 10px;
  align-items: flex-end;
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
