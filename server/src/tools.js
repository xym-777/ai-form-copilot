import { searchKnowledge } from "./rag.js";

const MOCK_MATERIALS = [
  { code: "MAT-001", name: "A4 打印纸 (70g/500张)", category: "办公用品", spec: "5包/箱", unit: "箱", unitPrice: 118.5 },
  { code: "MAT-002", name: "人体工学办公椅", category: "办公家具", spec: "网布黑框", unit: "把", unitPrice: 860.0 },
  { code: "MAT-003", name: "Type-C 扩展坞 (十合一)", category: "IT设备", spec: "千兆网口+HDMI", unit: "个", unitPrice: 249.0 },
  { code: "MAT-004", name: "27寸 4K 显示器", category: "IT设备", spec: "IPS 60Hz", unit: "台", unitPrice: 1899.0 },
  { code: "MAT-005", name: "酒店一次性洗漱套装", category: "酒店物资", spec: "500套/箱", unit: "箱", unitPrice: 420.0 },
  { code: "MAT-006", name: "客房纯棉四件套", category: "酒店物资", spec: "60支贡缎", unit: "套", unitPrice: 315.0 },
];

const APPROVAL_TEMPLATES = {
  procurement: {
    scene: "procurement",
    name: "采购申请审批流",
    nodes: [
      { id: "apply", label: "申请人发起", role: "发起人" },
      { id: "dept_leader", label: "部门负责人审批", role: "部门主管" },
      { id: "purchase_audit", label: "采购专员核价", role: "采购部" },
      { id: "finance_confirm", label: "财务复核（超5000元）", role: "财务部" },
    ],
    requiredFields: ["applicant", "department", "expectedDate", "items"],
  },
  vehicle: {
    scene: "vehicle",
    name: "企业用车审批流",
    nodes: [
      { id: "apply", label: "用车人申请", role: "发起人" },
      { id: "dept_leader", label: "部门主管审批", role: "部门主管" },
      { id: "vehicle-dispatch-confirm", label: "车管出车确认", role: "行政车管" },
      { id: "vehicle-return-confirm", label: "归还里程核验", role: "行政车管" },
    ],
    requiredFields: ["applicant", "departureTime", "destination", "passengers"],
  },
  quotation: {
    scene: "quotation",
    name: "旅游团房询报价单",
    nodes: [
      { id: "sales_submit", label: "销售提交询价", role: "销售顾问" },
      { id: "op_quote", label: "计调核房报价", role: "酒店计调" },
      { id: "crm_order", label: "客户确认建单", role: "CRM建单" },
    ],
    requiredFields: ["customerName", "checkInDate", "nights", "rooms"],
  },
};

export const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "search_knowledge_base",
      description: "检索企业内部制度与审批规范知识库（RAG），返回带引用编号 [1][2] 的制度原文切片。",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "检索问题或关键词，如 采购 5000 财务复核、用车、OMS 报价" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_materials",
      description: "按关键词或分类查询企业物料主数据（包含物料编码、规格、单位、参考单价），用于生成采购/物资申请表单时填充选项或参考价格。",
      parameters: {
        type: "object",
        properties: {
          keyword: { type: "string", description: "搜索关键词，如 办公、IT、显示器、酒店 等，留空返回全部" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_approval_template",
      description: "查询 OA 预设业务审批流节点模板与必填规范，支持 procurement(采购)、vehicle(用车)、quotation(旅游询报价)。",
      parameters: {
        type: "object",
        properties: {
          scene: {
            type: "string",
            enum: ["procurement", "vehicle", "quotation"],
            description: "业务场景标识",
          },
        },
        required: ["scene"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "render_business_form",
      description: "向前端工作台输出标准化的 JSON Schema 以实时渲染可交互 B 端表单。每次需要生成或修改表单时必须调用此工具。",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "表单标题，如：办公用品采购申请单" },
          description: { type: "string", description: "表单用途简述" },
          fields: {
            type: "array",
            description: "表单字段列表",
            items: {
              type: "object",
              properties: {
                key: { type: "string", description: "字段英文唯一标识" },
                label: { type: "string", description: "字段中文标签" },
                type: {
                  type: "string",
                  enum: ["input", "number", "select", "date", "textarea", "table"],
                  description: "控件类型，table 用于多行明细（如采购物料明细、房型明细）",
                },
                required: { type: "boolean", description: "是否必填" },
                placeholder: { type: "string" },
                defaultValue: {},
                options: {
                  type: "array",
                  description: "仅 select 类型需要",
                  items: {
                    type: "object",
                    properties: {
                      label: { type: "string" },
                      value: { type: "string" },
                    },
                    required: ["label", "value"],
                  },
                },
                columns: {
                  type: "array",
                  description: "仅 table 类型需要，定义明细表列",
                  items: {
                    type: "object",
                    properties: {
                      key: { type: "string" },
                      label: { type: "string" },
                      type: { type: "string", enum: ["input", "number", "select"] },
                      unitPriceField: { type: "string" },
                      quantityField: { type: "string" },
                      computed: { type: "string", enum: ["subtotal"], description: "自动计算行小计" },
                      options: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: { label: { type: "string" }, value: { type: "string" } },
                        },
                      },
                    },
                    required: ["key", "label", "type"],
                  },
                },
              },
              required: ["key", "label", "type"],
            },
          },
          approvalNodes: {
            type: "array",
            description: "可选的审批流程节点",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                label: { type: "string" },
                role: { type: "string" },
              },
              required: ["id", "label", "role"],
            },
          },
        },
        required: ["title", "fields"],
      },
    },
  },
];

export function executeTool(name, args = {}) {
  if (name === "search_knowledge_base") {
    const hits = searchKnowledge(args.query || "", 3);
    return { total: hits.length, citations: hits };
  }

  if (name === "search_materials") {
    const kw = String(args.keyword || "").trim().toLowerCase();
    const matched = kw
      ? MOCK_MATERIALS.filter(
          (m) => m.name.toLowerCase().includes(kw) || m.category.toLowerCase().includes(kw)
        )
      : MOCK_MATERIALS;
    return { total: matched.length, items: matched };
  }

  if (name === "get_approval_template") {
    const tpl = APPROVAL_TEMPLATES[args.scene] || APPROVAL_TEMPLATES.procurement;
    return tpl;
  }

  if (name === "render_business_form") {
    return { status: "rendered", title: args.title, fieldCount: Array.isArray(args.fields) ? args.fields.length : 0 };
  }

  return { error: `Unknown tool: ${name}` };
}
