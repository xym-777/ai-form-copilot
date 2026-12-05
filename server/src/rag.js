const DEFAULT_DOCS = [
  {
    id: "doc_procurement",
    title: "企业采购与预算审批管理办法（2026版）",
    content:
      "第一条 办公用品与IT设备采购需提前在OA系统提交采购申请单，明确物料编码、规格型号、数量及期望交付日期。\n" +
      "第二条 单笔采购金额在 5000 元及以下的，经部门负责人审批与采购专员核价后即可执行；单笔采购金额超过 5000 元的，必须追加财务部复核节点，并需由申请人人工确认预算归属。\n" +
      "第三条 显示器、扩展坞等 IT 资产入库后需登记固定资产编号，单价超过 1500 元的设备需附带采购补充说明。",
  },
  {
    id: "doc_vehicle",
    title: "企业用车与车辆调度管理规范",
    content:
      "第四条 员工因公外出需提前提交企业用车申请单，必填用车人、出发时间、目的地、乘车人数及用车事由。\n" +
      "第五条 行政车管部门负责在系统节点 vehicle-dispatch-confirm 完成出车确认，归还时需在 vehicle-return-confirm 节点核验里程与油费。",
  },
  {
    id: "doc_oms",
    title: "旅游 OMS 团房询报价操作规范",
    content:
      "第六条 旅游团房询报价需包含客户名称、入住日期、晚数及房型明细表，金额计算统一保留两位小数。\n" +
      "第七条 报价接受后推单至 CRM 建单，若遇酒店政策或价格接口局部失败，需保留基础信息并支持分区重试。",
  },
];

let chunksStore = [];

export function chunkDocument(doc, chunkSize = 140, overlap = 25) {
  const text = doc.content.trim();
  const paragraphs = text.split(/\n+/).filter(Boolean);
  const chunks = [];
  let idx = 1;

  for (const para of paragraphs) {
    if (para.length <= chunkSize) {
      chunks.push({
        id: `${doc.id}_c${idx}`,
        docId: doc.id,
        docTitle: doc.title,
        index: idx++,
        content: para,
      });
    } else {
      let start = 0;
      while (start < para.length) {
        const slice = para.slice(start, start + chunkSize);
        chunks.push({
          id: `${doc.id}_c${idx}`,
          docId: doc.id,
          docTitle: doc.title,
          index: idx++,
          content: slice,
        });
        if (start + chunkSize >= para.length) break;
        start += chunkSize - overlap;
      }
    }
  }
  return chunks;
}

function initStore() {
  chunksStore = DEFAULT_DOCS.flatMap((d) => chunkDocument(d));
}
initStore();

function extractTokens(text) {
  const lower = String(text || "").toLowerCase();
  const words = lower.match(/[a-z0-9_-]+|[\u4e00-\u9fa5]{2}/g) || [];
  const chars = lower.match(/[\u4e00-\u9fa5]/g) || [];
  return [...new Set([...words, ...chars])];
}

export function searchKnowledge(query, topK = 3) {
  const qTokens = extractTokens(query);
  if (qTokens.length === 0) return [];

  const scored = chunksStore
    .map((chunk) => {
      const target = chunk.content.toLowerCase();
      let hits = 0;
      for (const tok of qTokens) {
        if (target.includes(tok)) {
          hits += tok.length >= 2 ? 2.5 : 0.6;
        }
      }
      const score = Number((hits / Math.max(qTokens.length, 1)).toFixed(3));
      return { ...chunk, score };
    })
    .filter((c) => c.score > 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((c, idx) => ({ ...c, citationIndex: idx + 1 }));

  return scored;
}

export function listKnowledgeChunks() {
  return chunksStore;
}

export function addKnowledgeDocument(title, content) {
  const doc = {
    id: `doc_${Date.now()}`,
    title: title || "自定义企业规范文档",
    content: String(content || ""),
  };
  const newChunks = chunkDocument(doc);
  chunksStore = [...newChunks, ...chunksStore];
  return newChunks;
}
