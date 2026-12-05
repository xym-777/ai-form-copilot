export type FieldType = "input" | "number" | "select" | "date" | "textarea" | "table";

export interface FieldOption {
  label: string;
  value: string;
}

export interface TableColumnSchema {
  key: string;
  label: string;
  type: "input" | "number" | "select";
  options?: FieldOption[];
  computed?: "subtotal";
  unitPriceField?: string;
  quantityField?: string;
}

export interface FormFieldSchema {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  defaultValue?: unknown;
  options?: FieldOption[];
  columns?: TableColumnSchema[];
}

export interface ApprovalNode {
  id: string;
  label: string;
  role: string;
}

export interface FormSchema {
  title: string;
  description?: string;
  fields: FormFieldSchema[];
  approvalNodes?: ApprovalNode[];
}

export interface AgentStep {
  id: string;
  kind: "thinking" | "tool_call" | "tool_result";
  title: string;
  detail?: unknown;
  status: "running" | "done";
}

export interface CitationItem {
  id: string;
  docId: string;
  docTitle: string;
  index: number;
  citationIndex: number;
  content: string;
  score: number;
}

export interface HumanConfirmPayload {
  confirmId: string;
  title: string;
  summary: string;
  pendingSchema?: FormSchema;
  status?: "pending" | "approved" | "rejected";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: AgentStep[];
  citations?: CitationItem[];
  humanConfirm?: HumanConfirmPayload;
  isStreaming?: boolean;
  error?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
  schema: FormSchema | null;
}

export type WorkflowNodeStatus = "idle" | "running" | "done" | "error";

export interface WorkflowTraceItem {
  nodeId: string;
  label: string;
  nodeType: string;
  status: WorkflowNodeStatus;
  durationMs?: number;
  tokenEstimate?: number;
  input?: unknown;
  output?: unknown;
}
