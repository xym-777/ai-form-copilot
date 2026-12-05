import { ref } from "vue";
import type { ChatMessage, FormSchema } from "../types/copilot";

function isValidFormSchema(candidate: unknown): candidate is FormSchema {
  if (!candidate || typeof candidate !== "object") return false;
  const obj = candidate as Record<string, unknown>;
  return typeof obj.title === "string" && Array.isArray(obj.fields) && obj.fields.length > 0;
}

export function useChatStream(onSchemaReceived: (schema: FormSchema) => void) {
  const messages = ref<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "你好！我是 **AI 智能表单与 Agent 业务工作台**。\n\n你可以直接用自然语言描述业务需求，例如：\n- *“帮我生成一个办公用品采购申请单，需要查一下物料价格和采购审批流”*\n- *“生成一个企业用车申请单，包含出车和归还确认节点”*\n- *“帮我做一个旅游团房询报价单，带房型明细自动算总价”*",
    },
  ]);

  const isStreaming = ref(false);
  const mode = ref<"live" | "demo">("live");
  let abortController: AbortController | null = null;

  function stopStreaming() {
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    const last = messages.value[messages.value.length - 1];
    if (last && last.role === "assistant" && last.isStreaming) {
      last.isStreaming = false;
      if (!last.content) {
        last.content = "已手动停止生成。";
      }
    }
    isStreaming.value = false;
  }

  async function sendMessage(text: string, currentSchema: FormSchema | null) {
    const trimmed = text.trim();
    if (!trimmed || isStreaming.value) return;

    messages.value.push({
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
    messages.value.push(assistantMsg);
    const targetMsg = messages.value[messages.value.length - 1];

    isStreaming.value = true;
    abortController = new AbortController();

    // Batch rapid SSE tokens via requestAnimationFrame to prevent Markdown re-render flicker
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
      const historyPayload = messages.value
        .filter((m) => m.id !== "welcome" && m.id !== targetMsg.id && !m.error)
        .map((m) => ({ role: m.role, content: m.content }));

      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: historyPayload,
          currentSchema,
          mode: mode.value,
        }),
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
          } else if (currentEvent === "form_schema") {
            if (isValidFormSchema(payload.schema)) {
              onSchemaReceived(payload.schema);
            }
          } else if (currentEvent === "delta") {
            scheduleFlush(String(payload.content || ""));
          } else if (currentEvent === "error") {
            targetMsg.error = String(payload.message || "生成失败");
          }
        }
      }

      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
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

  return {
    messages,
    isStreaming,
    mode,
    sendMessage,
    stopStreaming,
  };
}
