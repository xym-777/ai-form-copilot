<template>
  <div class="kb-panel">
    <div class="kb-left">
      <div class="kb-card">
        <h3>上传 / 新增企业规范文档（自动切片索引）</h3>
        <el-input v-model="docTitle" placeholder="文档标题，如：差旅报销补充规定" style="margin-bottom: 10px" />
        <el-input
          v-model="docContent"
          type="textarea"
          :rows="5"
          placeholder="粘贴企业制度、审批规则或业务规范文本，系统将自动按段落与重叠窗口切片..."
        />
        <el-button type="primary" style="margin-top: 10px" :loading="uploading" @click="uploadDoc">
          切片并写入知识库
        </el-button>
      </div>

      <div class="kb-card">
        <h3>RAG 召回测试</h3>
        <div class="search-row">
          <el-input v-model="testQuery" placeholder="输入问题测试检索召回，如：超5000元采购怎么审批？" @keyup.enter="testSearch" />
          <el-button type="primary" plain @click="testSearch">检索测试</el-button>
        </div>
        <div v-if="hits.length" class="hits-list">
          <div v-for="h in hits" :key="h.id" class="hit-item">
            <div class="hit-head">
              <el-tag size="small" type="primary">[{{ h.citationIndex }}] {{ h.docTitle }}</el-tag>
              <span class="hit-score">匹配度：{{ h.score }}</span>
            </div>
            <p class="hit-content">{{ h.content }}</p>
          </div>
        </div>
      </div>
    </div>

    <div class="kb-right">
      <div class="kb-list-header">
        <span>已索引知识切片（共 {{ chunks.length }} 条）</span>
        <el-button size="small" link type="primary" @click="loadChunks">刷新</el-button>
      </div>
      <div class="chunk-list">
        <div v-for="c in chunks" :key="c.id" class="chunk-item">
          <div class="chunk-meta">
            <strong>{{ c.docTitle }}</strong>
            <span>#{{ c.index }}</span>
          </div>
          <p class="chunk-text">{{ c.content }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import type { CitationItem } from "../types/copilot";

interface RawChunk {
  id: string;
  docTitle: string;
  index: number;
  content: string;
}

const chunks = ref<RawChunk[]>([]);
const docTitle = ref("");
const docContent = ref("");
const uploading = ref(false);
const testQuery = ref("单笔采购超过5000元需要什么审批？");
const hits = ref<CitationItem[]>([]);

async function loadChunks() {
  const resp = await fetch("/api/knowledge");
  const data = await resp.json();
  chunks.value = data.chunks || [];
}

async function uploadDoc() {
  if (!docContent.value.trim()) {
    ElMessage.warning("请输入文档内容");
    return;
  }
  uploading.value = true;
  try {
    const resp = await fetch("/api/knowledge/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: docTitle.value || "自定义企业规范", content: docContent.value }),
    });
    const data = await resp.json();
    chunks.value = data.chunks || [];
    docTitle.value = "";
    docContent.value = "";
    ElMessage.success(`已新增 ${data.added || 0} 条知识切片`);
  } finally {
    uploading.value = false;
  }
}

async function testSearch() {
  const resp = await fetch("/api/knowledge/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: testQuery.value }),
  });
  const data = await resp.json();
  hits.value = data.hits || [];
}

onMounted(() => {
  loadChunks();
  testSearch();
});
</script>

<style scoped>
.kb-panel {
  height: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  overflow: hidden;
}
.kb-left {
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
}
.kb-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 16px;
}
.kb-card h3 {
  margin: 0 0 10px;
  font-size: 14.5px;
  color: #0f172a;
}
.search-row {
  display: flex;
  gap: 8px;
}
.hits-list {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.hit-item {
  padding: 10px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 8px;
}
.hit-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.hit-score {
  font-size: 12px;
  color: #2563eb;
  font-weight: 600;
}
.hit-content {
  margin: 6px 0 0;
  font-size: 13px;
  color: #1e293b;
}
.kb-right {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.kb-list-header {
  padding: 12px 16px;
  border-bottom: 1px solid #f1f5f9;
  font-weight: 600;
  font-size: 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.chunk-list {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.chunk-item {
  padding: 10px 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}
.chunk-meta {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: #475569;
  margin-bottom: 4px;
}
.chunk-text {
  margin: 0;
  font-size: 13px;
  color: #1f2937;
  line-height: 1.5;
}
</style>
