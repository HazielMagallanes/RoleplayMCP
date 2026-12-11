import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { removeImage, uploadImage } from "@/lib/api";
import { cn } from "@/lib/format";
import type { ImageEntityType } from "@roleplay/contracts";

interface ImageUploadProps {
  campaign: string;
  entityType: ImageEntityType;
  entity: string;
  hasImage: boolean;
  label?: string;
  compact?: boolean;
  className?: string;
  onChanged?: () => void;
}

export function ImageUpload({
  campaign,
  entityType,
  entity,
  hasImage,
  label,
  compact = false,
  className,
  onChanged,
}: ImageUploadProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries();
    onChanged?.();
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setMessage({ type: "error", text: t("upload.invalidType") });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setMessage({ type: "error", text: t("upload.tooLarge") });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await uploadImage({ campaign, entityType, entity, file });
      await refresh();
      setMessage({ type: "ok", text: t("upload.success") });
    } catch (error) {
      setMessage({
        type: "error",
        text: error instanceof Error ? error.message : t("upload.error"),
      });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleRemove = async () => {
    if (!window.confirm(t("upload.removeConfirm"))) return;
    setBusy(true);
    setMessage(null);
    try {
      await removeImage({ campaign, entityType, entity });
      await refresh();
      setMessage({ type: "ok", text: t("upload.removeSuccess") });
    } catch (error) {
      setMessage({
        type: "error",
        text: error instanceof Error ? error.message : t("upload.error"),
      });
    } finally {
      setBusy(false);
    }
  };

  const buttonLabel =
    label ??
    (entityType === "character" ? t("characters.detail.uploadPortrait") : t("common.upload"));

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
          className="sr-only"
          aria-label={t("upload.choose")}
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />
        <button
          type="button"
          className={cn("btn", compact && "px-2.5 py-1.5 text-xs")}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Camera className="h-3.5 w-3.5" />
          )}
          {busy ? t("upload.uploading") : hasImage ? t("common.replace") : buttonLabel}
        </button>
        {hasImage && (
          <button
            type="button"
            className={cn("btn btn-ghost", compact && "px-2.5 py-1.5 text-xs")}
            disabled={busy}
            onClick={() => void handleRemove()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t("common.remove")}
          </button>
        )}
      </div>
      {message && (
        <p
          aria-live="polite"
          className={cn(
            "border text-xs text-[var(--text)]",
            message.type === "ok" ? "border-emerald-400/30" : "border-red-400/30",
          )}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
