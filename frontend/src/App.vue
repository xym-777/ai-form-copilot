<template>
  <div class="workbench">
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot" />
        <span class="brand-title">AI 智能表单与 Agent 业务工作台</span>
        <el-tag size="small" effect="plain" type="primary">Vue3 + SSE + Generative UI</el-tag>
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

    <main class="main-split">
      <!-- Left: Chat + Agent Stream -->
      <section class="chat-pane">
        <div ref="msgListRef" class="message-list">
          <div v-for="msg in messages" :key="msg.id" class="msg-row" :class="msg.role">
            <div class="msg-bubble">
              <template v-if="msg.steps?.length">
                <AgentStepCard v-for="step in msg.steps" :key="step.id" :step="step" />
              </template>
              <MarkdownRenderer v-if="msg.content" :content="msg.content" />
              <div v-if="msg.isStreaming && !msg.content" class="typing-hint">Agent 正在响应...</div>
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

      <!-- Right: Generative UI Dynamic Form -->
      <section class="form-pane">
        <GenerativeFormPanel :schema="currentSchema" />
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import AgentStepCard from "./components/AgentStepCard.vue";
import GenerativeFormPanel from "./components/GenerativeFormPanel.vue";
import MarkdownRenderer from "./components/MarkdownRenderer.vue";
import { useChatStream } from "./composables/useChatStream";
import type { FormSchema } from "./types/copilot";

const currentSchema = ref<FormSchema | null>(null);
const inputText = ref("");
const msgListRef = ref<HTMLElement>();

const { messages, isStreaming, mode, sendMessage, stopStreaming } = useChatStream((schema) => {
  currentSchema.value = schema;
});

const quickPrompts = [
  { label: "采购申请单（查物料+审批流）", prompt: "帮我生成一个办公用品采购申请单，先查一下物料库价格和采购审批流" },
  { label: "企业用车申请单", prompt: "生成一个企业用车申请单，包含用车人、出发时间、目的地和出车归还审批流" },
  { label: "追加备注栏（增量修改）", prompt: "在当前表单里加一个采购补充说明的备注栏" },
];

function handleSend(preset?: string) {
  const text = preset ?? inputText.value;
  if (!text.trim() || isStreaming.value) return;
  if (!preset) inputText.value = "";
  sendMessage(text, currentSchema.value);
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
.chat-pane {
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  overflow: hidden;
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
  max-width: 90%;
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
</style>
