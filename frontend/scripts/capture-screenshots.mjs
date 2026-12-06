// Capture README screenshots in demo mode (no LLM quota used).
// Usage: start server + frontend dev servers, then `npm run screenshots`.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const BASE_URL = process.env.BASE_URL || "http://localhost:5173";
const OUT_DIR = resolve(process.cwd(), "../docs/screenshots");
mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1.5 });

await page.goto(BASE_URL);
await page.getByText("演示模式", { exact: true }).click();

// 1. Copilot: RAG citations + Human-in-the-Loop card
await page.getByRole("button", { name: /采购申请单/ }).click();
await page.getByRole("button", { name: "批准挂载并生成表单" }).waitFor({ timeout: 20000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT_DIR}/01-copilot-hitl.png` });

// 2. Approve -> Generative UI form rendered
await page.getByRole("button", { name: "批准挂载并生成表单" }).click();
await page.getByText("已人工批准执行").waitFor({ timeout: 20000 });
await page.getByText("关联审批流节点").waitFor({ timeout: 20000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT_DIR}/02-generative-form.png` });

// 3. Workflow canvas + execution trace
await page.getByRole("button", { name: "Agent 工作流画布" }).click();
await page.getByRole("button", { name: /运行 Agent 工作流/ }).click();
await page.getByRole("button", { name: /运行 Agent 工作流/ }).waitFor({ timeout: 30000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT_DIR}/03-workflow-trace.png` });

// 4. RAG knowledge base
await page.getByRole("button", { name: "企业知识库 (RAG)" }).click();
await page.getByRole("button", { name: "检索测试" }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT_DIR}/04-knowledge-rag.png` });

await browser.close();
console.log(`Screenshots saved to ${OUT_DIR}`);
