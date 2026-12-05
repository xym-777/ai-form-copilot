<template>
  <div class="agent-step-card" :class="step.kind">
    <div class="step-header" @click="expanded = !expanded">
      <span class="step-badge">
        <el-icon v-if="step.status === 'running'" class="is-loading"><Loading /></el-icon>
        <el-icon v-else-if="step.kind === 'thinking'"><Cpu /></el-icon>
        <el-icon v-else><CircleCheck /></el-icon>
      </span>
      <span class="step-title">{{ step.title }}</span>
      <span v-if="step.detail" class="step-toggle">{{ expanded ? "收起" : "详情" }}</span>
    </div>
    <pre v-if="expanded && step.detail" class="step-detail">{{ formattedDetail }}</pre>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { CircleCheck, Cpu, Loading } from "@element-plus/icons-vue";
import type { AgentStep } from "../types/copilot";

const props = defineProps<{ step: AgentStep }>();
const expanded = ref(false);

const formattedDetail = computed(() => {
  if (typeof props.step.detail === "string") return props.step.detail;
  try {
    return JSON.stringify(props.step.detail, null, 2);
  } catch {
    return String(props.step.detail);
  }
});
</script>

<style scoped>
.agent-step-card {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 6px 10px;
  margin-bottom: 6px;
  font-size: 12.5px;
}
.step-header {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  color: #334155;
}
.step-badge {
  display: inline-flex;
  color: #2563eb;
}
.step-title {
  flex: 1;
  font-weight: 500;
}
.step-toggle {
  color: #64748b;
  font-size: 12px;
}
.step-detail {
  margin: 6px 0 0;
  padding: 8px;
  background: #ffffff;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
  font-size: 11.5px;
  max-height: 180px;
  overflow: auto;
  color: #475569;
}
</style>
