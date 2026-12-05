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

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: AgentStep[];
  isStreaming?: boolean;
  error?: string;
}
