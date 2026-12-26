import type { ChatFormField } from "@roleplay/contracts";
import type { ChatFormAnswer } from "./api.js";

export type ChatFormInputValues = Record<string, string | boolean | string[]>;

export function initialChatFormValues(fields: ChatFormField[]): ChatFormInputValues {
  const values: ChatFormInputValues = {};
  for (const field of fields) {
    if (field.type === "boolean") {
      values[field.key] = field.default === true;
    } else if (field.type === "multiselect") {
      values[field.key] = Array.isArray(field.default) ? field.default : [];
    } else {
      values[field.key] =
        typeof field.default === "string" || typeof field.default === "number"
          ? String(field.default)
          : "";
    }
  }
  return values;
}

export function buildChatFormAnswer(
  fields: ChatFormField[],
  values: ChatFormInputValues,
): ChatFormAnswer {
  const answer: ChatFormAnswer = {};
  for (const field of fields) {
    if (field.hidden) continue;
    const value = values[field.key];
    if (field.type === "boolean") {
      answer[field.key] = value === true;
      continue;
    }
    if (field.type === "multiselect") {
      answer[field.key] = Array.isArray(value) ? value : [];
      continue;
    }
    const text = typeof value === "string" ? value.trim() : "";
    if (field.type === "number" || field.type === "integer") {
      const numeric = Number(text);
      if (text !== "" && Number.isFinite(numeric)) answer[field.key] = numeric;
      continue;
    }
    answer[field.key] = text;
  }
  return answer;
}
