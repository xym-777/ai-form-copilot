import { computed, ref, watch } from "vue";
import type { ChatMessage, ChatSession, CitationItem, FormSchema, HumanConfirmPayload } from "../types/copilot";

const STORAGE_KEY = "agentflow_sessions_v1";

function isValidFormSchema(candidate: unknown): candidate is FormSchema {
  if (!candidate || typeof candidate !== "object") return false;
  const obj = candidate as Record<string, unknown>;
  return typeof obj.title === "string" && Array.isArray(obj.fields) && obj.fields.length > 0;
}

function createWelcomeMessage(): ChatMessage {
  return {
    id: "welcome",
    role: "assistant",
    content:
      "你好！我是 **AgentFlow Studio — 企业级 AI 智能表单与工作流 Copilot**。\n\n你可以：\n- 在下方输入业务需求（如：*“帮我生成一个办公用品采购申请单，查物料价格和审批规范”*），触发 **RAG 检索引用 + Human-in-the-Loop 审批确认 + Generative UI 表单**；\n- 或切换到顶部 **「Agent 工作流画布」**，拖拽编排节点并观察 SSE 实时 Trace 执行链路。",
  };
}

function createDefaultSession(): ChatSession {
  return {
    id: `s_${Date.now()}`,
    title: "新业务会话",
    updatedAt: Date.now(),
    messages: [createWelcomeMessage()],
    schema: null,
  };
}

function loadInitialSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore corrupted storage
  }
  return [createDefaultSession()];
}

export function useChatStream(onSchemaReceived: (schema: FormSchema | null) => void) {
  const sessions = ref<ChatSession[]>(loadInitialSessions());
  const activeSessionId = ref<string>(sessions.value[0].id);
  const isStreaming = ref(false);
  const mode = ref<"live" | "demo">("live");
  let abortController: AbortController | null = null;

  const activeSession = computed(
    () => sessions.value.find((s) => s.id === activeSessionId.value) || sessions.value[0]
  );
  const messages = computed(() => activeSession.value.messages);

  watch(
    sessions,
    (val) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(val));
      } catch {
        // ignore quota errors
      }
    },
    { deep: true }
  );

  function createNewSession() {
    if (isStreaming.value) return;
    const s = createDefaultSession();
    sessions.value.unshift(s);
    activeSessionId.value = s.id;
    onSchemaReceived(null);
  }

  function switchSession(id: string) {
    if (isStreaming.value) return;
    activeSessionId.value = id;
    onSchemaReceived(activeSession.value.schema);
  }

  function stopStreaming() {
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    const list = activeSession.value.messages;
    const last = list[list.length - 1];
    if (last && last.role === "assistant" && last.isStreaming) {
      last.isStreaming = false;
      if (!last.content) {
        last.content = "已手动停止生成。";
      }
    }
    isStreaming.value = false;
  }

  async function streamRequest(bodyPayload: Record<string, unknown>, targetMsg: ChatMessage) {
    isStreaming.value = true;
    abortController = new AbortController();

    let pendingText = "";
    let rafId: number | null = null;
    const flushTokens = () => {
      if (pendingText) {
        targetMsg.content += pendingText;
        pendingText = "";
      }
      rafId = null;
    };
    const scheduleFlush = (chunk: string) => {
      pendingText += chunk;
      if (rafId === null) {
        rafId = requestAnimationFrame(flushTokens);
      }
    };

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
        signal: abortController.signal,
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`HTTP ${resp.status}`);
      }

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

        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.startsWith("event:")) {
            currentEvent = line.slice(6).trim();
            continue;
          }
          if (!line.startsWith("data:")) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr) continue;

          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dataStr);
          } catch {
            continue;
          }

          if (currentEvent === "thinking") {
            targetMsg.steps?.push({
              id: `think_${Date.now()}`,
              kind: "thinking",
              title: String(payload.text || "Agent 思考中..."),
              status: "done",
            });
          } else if (currentEvent === "tool_call") {
            targetMsg.steps?.push({
              id: String(payload.id || `tc_${Date.now()}`),
              kind: "tool_call",
              title: `调用工具：${String(payload.name || "")}`,
              detail: payload.arguments,
              status: "running",
            });
          } else if (currentEvent === "tool_result") {
            const step = targetMsg.steps?.find((s) => s.id === payload.id);
            if (step) {
              step.status = "done";
              step.detail = payload.result;
            }
          } else if (currentEvent === "citations" && Array.isArray(payload.citations)) {
            targetMsg.citations = payload.citations as CitationItem[];
          } else if (currentEvent === "human_confirm") {
            targetMsg.humanConfirm = {
              confirmId: String(payload.confirmId || Date.now()),
              title: String(payload.title || "人工协同确认"),
              summary: String(payload.summary || ""),
              pendingSchema: payload.pendingSchema as FormSchema | undefined,
              status: "pending",
            } satisfies HumanConfirmPayload;
          } else if (currentEvent === "form_schema") {
            if (isValidFormSchema(payload.schema)) {
              activeSession.value.schema = payload.schema;
              onSchemaReceived(payload.schema);
            }
          } else if (currentEvent === "delta") {
            scheduleFlush(String(payload.content || ""));
          } else if (currentEvent === "error") {
            targetMsg.error = String(payload.message || "生成失败");
          }
        }
      }

      if (rafId !== null) cancelAnimationFrame(rafId);
      flushTokens();
    } catch (err: unknown) {
      if ((err as Error)?.name !== "AbortError") {
        targetMsg.error = (err as Error)?.message || "请求异常，请检查 BFF 服务是否启动";
      }
    } finally {
      targetMsg.isStreaming = false;
      isStreaming.value = false;
      abortController = null;
    }
  }

  async function sendMessage(text: string, currentSchema: FormSchema | null) {
    const trimmed = text.trim();
    if (!trimmed || isStreaming.value) return;

    if (activeSession.value.title === "新业务会话") {
      activeSession.value.title = trimmed.slice(0, 14);
    }
    activeSession.value.updatedAt = Date.now();

    activeSession.value.messages.push({
      id: `u_${Date.now()}`,
      role: "user",
      content: trimmed,
    });

    const assistantMsg: ChatMessage = {
      id: `a_${Date.now()}`,
      role: "assistant",
      content: "",
      steps: [],
      isStreaming: true,
    };
    activeSession.value.messages.push(assistantMsg);
    const targetMsg = activeSession.value.messages[activeSession.value.messages.length - 1];

    const historyPayload = activeSession.value.messages
      .filter((m) => m.id !== "welcome" && m.id !== targetMsg.id && !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    await streamRequest({ messages: historyPayload, currentSchema, mode: mode.value }, targetMsg);
  }

  async function submitApprovalDecision(msgId: string, approved: boolean) {
    if (isStreaming.value) return;
    const sourceMsg = activeSession.value.messages.find((m) => m.id === msgId);
    if (!sourceMsg?.humanConfirm || sourceMsg.humanConfirm.status !== "pending") return;

    sourceMsg.humanConfirm.status = approved ? "approved" : "rejected";

    const resumeMsg: ChatMessage = {
      id: `a_resume_${Date.now()}`,
      role: "assistant",
      content: "",
      steps: [],
      isStreaming: true,
    };
    activeSession.value.messages.push(resumeMsg);
    const targetMsg = activeSession.value.messages[activeSession.value.messages.length - 1];

    await streamRequest(
      {
        mode: mode.value,
        approvalDecision: {
          confirmId: sourceMsg.humanConfirm.confirmId,
          approved,
          pendingSchema: sourceMsg.humanConfirm.pendingSchema,
        },
      },
      targetMsg
    );
  }

  return {
    sessions,
    activeSessionId,
    activeSession,
    messages,
    isStreaming,
    mode,
    createNewSession,
    switchSession,
    sendMessage,
    stopStreaming,
    submitApprovalDecision,
  };
}
