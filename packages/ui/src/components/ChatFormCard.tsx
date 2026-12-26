import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ChatForm, ChatFormField } from "@roleplay/contracts";
import type { ChatFormAnswer } from "@/lib/api";
import {
  buildChatFormAnswer,
  initialChatFormValues,
  type ChatFormInputValues,
} from "@/lib/chat-form";

function inputType(field: ChatFormField): string {
  if (field.type === "number" || field.type === "integer") return "number";
  if (field.format === "email") return "email";
  if (field.format === "uri") return "url";
  if (field.format === "date") return "date";
  if (field.format === "date-time") return "datetime-local";
  return "text";
}

export function ChatFormCard({
  form,
  busy,
  onSubmit,
  onCancel,
}: {
  form: ChatForm;
  busy: boolean;
  onSubmit: (answer: ChatFormAnswer) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState<ChatFormInputValues>(() =>
    initialChatFormValues(form.fields),
  );

  const setValue = (key: string, value: string | boolean | string[]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit(buildChatFormAnswer(form.fields, values));
  };

  return (
    <form
      className="panel space-y-4 p-5"
      onSubmit={handleSubmit}
      aria-labelledby={`chat-form-${form.id}-title`}
    >
      <div>
        <h2 id={`chat-form-${form.id}-title`} className="font-display text-xl">
          {form.title}
        </h2>
        {form.description && <p className="mt-1 text-sm text-[var(--muted)]">{form.description}</p>}
      </div>

      {form.fields.map((field) => {
        if (field.hidden) return null;
        const id = `chat-form-${form.id}-${field.key}`;
        const label = field.title ?? field.key;
        const descriptionId = field.description ? `${id}-description` : undefined;
        const description = field.description ? (
          <p id={descriptionId} className="text-xs leading-relaxed text-[var(--muted)]">
            {field.description}
          </p>
        ) : null;
        const value = values[field.key];

        if (field.type === "boolean") {
          return (
            <div key={field.key} className="space-y-1">
              <label htmlFor={id} className="flex items-center gap-2 text-sm">
                <input
                  id={id}
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent)]"
                  checked={value === true}
                  aria-describedby={descriptionId}
                  onChange={(event) => setValue(field.key, event.target.checked)}
                />
                <span>{label}</span>
              </label>
              {description}
            </div>
          );
        }

        if (field.type === "multiselect") {
          const selected = Array.isArray(value) ? value : [];
          const options = field.options ?? [];
          return (
            <fieldset key={field.key} className="space-y-2" aria-describedby={descriptionId}>
              <legend className="text-sm">{label}</legend>
              {description}
              <div className="flex flex-wrap gap-3">
                {options.map((option) => (
                  <label key={option.value} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent)]"
                      checked={selected.includes(option.value)}
                      onChange={(event) =>
                        setValue(
                          field.key,
                          event.target.checked
                            ? [...selected, option.value]
                            : selected.filter((entry) => entry !== option.value),
                        )
                      }
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        }

        const textValue = String(value ?? "");
        const options = field.options ?? [];
        const hasSelectOptions =
          options.length > 0 && field.custom !== true && field.type !== "external";
        if (hasSelectOptions) {
          return (
            <div key={field.key} className="space-y-1">
              <label htmlFor={id} className="block text-sm">
                {label}
              </label>
              <select
                id={id}
                className="select"
                value={textValue}
                required={field.required}
                aria-describedby={descriptionId}
                onChange={(event) => setValue(field.key, event.target.value)}
              >
                <option value="">{t("chat.form.choose")}</option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {description}
            </div>
          );
        }

        return (
          <div key={field.key} className="space-y-1">
            <label htmlFor={id} className="block text-sm">
              {label}
            </label>
            <input
              id={id}
              type={inputType(field)}
              className="input"
              value={textValue}
              placeholder={field.placeholder}
              required={field.required}
              aria-describedby={descriptionId}
              onChange={(event) => setValue(field.key, event.target.value)}
            />
            {description}
          </div>
        );
      })}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {t("chat.form.submit")}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          {t("chat.form.cancel")}
        </button>
      </div>
    </form>
  );
}
