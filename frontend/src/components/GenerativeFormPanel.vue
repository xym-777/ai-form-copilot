<template>
  <div class="form-panel">
    <div v-if="!schema" class="empty-state">
      <div class="empty-hero">
        <div class="empty-icon">⚡</div>
        <h3>Generative UI 动态表单画布</h3>
        <p>在左侧输入自然语言需求或运行工作流，Agent 将自动匹配企业制度与物料数据，在此实时渲染可交互的 B 端业务表单与审批流。</p>
      </div>
    </div>

    <template v-else>
      <div class="panel-header">
        <div>
          <h2 class="form-title">{{ schema.title }}</h2>
          <p v-if="schema.description" class="form-desc">{{ schema.description }}</p>
        </div>
        <el-radio-group v-model="activeTab" size="small">
          <el-radio-button value="preview">表单预览</el-radio-button>
          <el-radio-button value="schema">JSON Schema</el-radio-button>
        </el-radio-group>
      </div>

      <div v-show="activeTab === 'preview'" class="panel-body">
        <el-form ref="formRef" :model="formData" :rules="formRules" label-position="top">
          <template v-for="field in schema.fields" :key="field.key">
            <el-form-item :label="field.label" :prop="field.key">
              <el-input
                v-if="field.type === 'input'"
                v-model="formData[field.key]"
                :placeholder="field.placeholder || `请输入${field.label}`"
              />
              <el-input
                v-else-if="field.type === 'textarea'"
                v-model="formData[field.key]"
                type="textarea"
                :rows="3"
                :placeholder="field.placeholder || `请输入${field.label}`"
              />
              <el-input-number
                v-else-if="field.type === 'number'"
                v-model="formData[field.key]"
                :min="0"
                style="width: 100%"
              />
              <el-select
                v-else-if="field.type === 'select'"
                v-model="formData[field.key]"
                :placeholder="field.placeholder || `请选择${field.label}`"
                style="width: 100%"
              >
                <el-option
                  v-for="opt in field.options || []"
                  :key="opt.value"
                  :label="opt.label"
                  :value="opt.value"
                />
              </el-select>
              <el-date-picker
                v-else-if="field.type === 'date'"
                v-model="formData[field.key]"
                type="date"
                value-format="YYYY-MM-DD"
                :placeholder="field.placeholder || `请选择${field.label}`"
                style="width: 100%"
              />

              <!-- Multi-row detail table with Decimal.js auto calculation -->
              <div v-else-if="field.type === 'table'" class="detail-table-wrap">
                <el-table :data="formData[field.key]" border size="small" style="width: 100%">
                  <el-table-column
                    v-for="col in field.columns || []"
                    :key="col.key"
                    :label="col.label"
                    min-width="130"
                  >
                    <template #default="{ row }">
                      <span v-if="col.computed === 'subtotal'" class="subtotal-cell">
                        ¥ {{ computeSubtotal(row, col) }}
                      </span>
                      <el-select
                        v-else-if="col.type === 'select'"
                        v-model="row[col.key]"
                        size="small"
                        placeholder="请选择"
                        style="width: 100%"
                      >
                        <el-option
                          v-for="opt in col.options || []"
                          :key="opt.value"
                          :label="opt.label"
                          :value="opt.value"
                        />
                      </el-select>
                      <el-input-number
                        v-else-if="col.type === 'number'"
                        v-model="row[col.key]"
                        :min="0"
                        size="small"
                        controls-position="right"
                        style="width: 100%"
                      />
                      <el-input v-else v-model="row[col.key]" size="small" placeholder="请输入" />
                    </template>
                  </el-table-column>
                  <el-table-column label="操作" width="70" align="center">
                    <template #default="{ $index }">
                      <el-button
                        type="danger"
                        link
                        size="small"
                        :disabled="formData[field.key].length <= 1"
                        @click="removeRow(field.key, $index)"
                      >
                        删除
                      </el-button>
                    </template>
                  </el-table-column>
                </el-table>

                <div class="table-footer">
                  <el-button size="small" type="primary" plain @click="addRow(field.key, field.columns || [])">
                    + 新增明细行
                  </el-button>
                  <span v-if="hasSubtotalColumn(field)" class="grand-total">
                    合计金额：<strong>¥ {{ computeGrandTotal(field) }}</strong>
                  </span>
                </div>
              </div>
            </el-form-item>
          </template>
        </el-form>

        <!-- Approval workflow nodes preview -->
        <div v-if="schema.approvalNodes?.length" class="approval-box">
          <div class="approval-title">关联审批流节点</div>
          <el-steps :active="1" finish-status="success" simple>
            <el-step
              v-for="node in schema.approvalNodes"
              :key="node.id"
              :title="node.label"
              :description="node.role"
            />
          </el-steps>
        </div>

        <div class="form-actions">
          <el-button @click="resetForm">重置表单</el-button>
          <el-button type="primary" @click="handleSubmit">校验并预览提交数据</el-button>
        </div>
      </div>

      <div v-show="activeTab === 'schema'" class="panel-body">
        <pre class="schema-viewer">{{ JSON.stringify(schema, null, 2) }}</pre>
      </div>
    </template>

    <el-dialog v-model="submitDialogVisible" title="表单校验通过 - 提交数据结构预览" width="520px">
      <pre class="schema-viewer">{{ JSON.stringify(submittedPayload, null, 2) }}</pre>
      <template #footer>
        <el-button type="primary" @click="submitDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import Decimal from "decimal.js";
import { ElMessage, type FormInstance, type FormRules } from "element-plus";
import type { FormFieldSchema, FormSchema, TableColumnSchema } from "../types/copilot";

const props = defineProps<{ schema: FormSchema | null }>();

const activeTab = ref<"preview" | "schema">("preview");
const formRef = ref<FormInstance>();
const formData = reactive<Record<string, any>>({});
const submitDialogVisible = ref(false);
const submittedPayload = ref<Record<string, unknown>>({});

function createEmptyRow(columns: TableColumnSchema[]) {
  const row: Record<string, unknown> = {};
  for (const col of columns) {
    row[col.key] = col.type === "number" ? 1 : "";
  }
  return row;
}

function initFormData(schema: FormSchema | null) {
  Object.keys(formData).forEach((k) => delete formData[k]);
  if (!schema) return;
  for (const field of schema.fields) {
    if (field.type === "table") {
      formData[field.key] = [createEmptyRow(field.columns || [])];
    } else if (field.defaultValue !== undefined) {
      formData[field.key] = field.defaultValue;
    } else {
      formData[field.key] = field.type === "number" ? 0 : "";
    }
  }
}

watch(() => props.schema, (val) => initFormData(val), { immediate: true, deep: true });

const formRules = computed<FormRules>(() => {
  const rules: FormRules = {};
  if (!props.schema) return rules;
  for (const field of props.schema.fields) {
    if (field.required) {
      rules[field.key] = [
        {
          required: true,
          message: `请填写${field.label}`,
          trigger: field.type === "select" || field.type === "date" ? "change" : "blur",
        },
      ];
    }
  }
  return rules;
});

function computeSubtotal(row: Record<string, any>, col: TableColumnSchema) {
  const price = new Decimal(Number(row[col.unitPriceField || "unitPrice"] || 0));
  const qty = new Decimal(Number(row[col.quantityField || "quantity"] || 0));
  const val = price.mul(qty).toFixed(2);
  row[col.key] = Number(val);
  return val;
}

function hasSubtotalColumn(field: FormFieldSchema) {
  return (field.columns || []).some((c) => c.computed === "subtotal");
}

function computeGrandTotal(field: FormFieldSchema) {
  const rows: Record<string, any>[] = formData[field.key] || [];
  const subCol = (field.columns || []).find((c) => c.computed === "subtotal");
  if (!subCol) return "0.00";
  return rows
    .reduce((acc, row) => {
      const price = new Decimal(Number(row[subCol.unitPriceField || "unitPrice"] || 0));
      const qty = new Decimal(Number(row[subCol.quantityField || "quantity"] || 0));
      return acc.plus(price.mul(qty));
    }, new Decimal(0))
    .toFixed(2);
}

function addRow(fieldKey: string, columns: TableColumnSchema[]) {
  formData[fieldKey].push(createEmptyRow(columns));
}

function removeRow(fieldKey: string, idx: number) {
  formData[fieldKey].splice(idx, 1);
}

function resetForm() {
  initFormData(props.schema);
  formRef.value?.clearValidate();
}

async function handleSubmit() {
  if (!formRef.value) return;
  try {
    await formRef.value.validate();
    submittedPayload.value = JSON.parse(JSON.stringify(formData));
    submitDialogVisible.value = true;
  } catch {
    ElMessage.warning("请先完善必填字段");
  }
}
</script>

<style scoped>
.form-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 16px;
  border: 1px solid #e2e8f0;
  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.04);
  overflow: hidden;
}
.empty-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background: radial-gradient(circle at center, #f8fafc 0%, #ffffff 70%);
}
.empty-hero {
  max-width: 380px;
  text-align: center;
}
.empty-icon {
  width: 52px;
  height: 52px;
  margin: 0 auto 14px;
  border-radius: 14px;
  background: linear-gradient(135deg, #eef2ff, #e0e7ff);
  color: #4f46e5;
  font-size: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.empty-hero h3 {
  margin: 0 0 8px;
  font-size: 16px;
  color: #0f172a;
}
.empty-hero p {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: #64748b;
}
.panel-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 22px;
  border-bottom: 1px solid #f1f5f9;
  background: #fafbff;
}
.form-title {
  margin: 0;
  font-size: 16px;
  color: #0f172a;
}
.form-desc {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: #64748b;
}
.panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px;
}
.detail-table-wrap {
  width: 100%;
}
.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
}
.grand-total {
  font-size: 13px;
  color: #334155;
}
.grand-total strong {
  color: #2563eb;
  font-size: 15px;
}
.subtotal-cell {
  font-weight: 600;
  color: #0f172a;
}
.approval-box {
  margin-top: 16px;
  padding: 12px;
  background: #f8fafc;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
}
.approval-title {
  font-size: 12.5px;
  font-weight: 600;
  color: #475569;
  margin-bottom: 8px;
}
.form-actions {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
.schema-viewer {
  margin: 0;
  padding: 14px;
  background: #0f172a;
  color: #e2e8f0;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.5;
  overflow: auto;
}
</style>
