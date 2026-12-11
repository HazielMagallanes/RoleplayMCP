import { createHash } from "node:crypto";
import sharp from "sharp";

export type ProcessedImageKind = "portrait" | "emblem" | "icon";
export type ProcessedVariant = "full" | "card" | "thumb";

export interface ProcessedVariants {
  full: Buffer;
  card: Buffer;
  thumb: Buffer;
}

export interface ProcessedImage {
  sha256: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: "image/webp";
  variants: ProcessedVariants;
}

const MAX_INPUT_PIXELS = 40_000_000;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ALLOWED_INPUT_FORMATS = new Set(["jpeg", "jpg", "png", "webp", "gif", "avif", "heif"]);

export async function processImage(
  input: Buffer,
  kind: ProcessedImageKind,
): Promise<ProcessedImage> {
  if (input.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Image is larger than 20 MB.");
  }
  const sha256 = createHash("sha256").update(input).digest("hex");
  const base = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" });
  const metadata = await base.metadata();
  if (!metadata.format || !ALLOWED_INPUT_FORMATS.has(metadata.format)) {
    throw new Error(
      `Unsupported image format "${metadata.format ?? "unknown"}"; use JPEG, PNG, WebP, AVIF or GIF.`,
    );
  }
  if (!metadata.width || !metadata.height) {
    throw new Error("Image dimensions could not be read.");
  }
  if (metadata.width > 10_000 || metadata.height > 10_000) {
    throw new Error("Image is larger than 10000px on a side.");
  }

  const hasAlpha = Boolean(metadata.hasAlpha);
  const isSquare = kind === "emblem" || kind === "icon";
  const specs: Record<ProcessedVariant, { width: number; height: number }> = isSquare
    ? {
        full: { width: 1024, height: 1024 },
        card: { width: 512, height: 512 },
        thumb: { width: 128, height: 128 },
      }
    : {
        full: { width: 1600, height: 1600 },
        card: { width: 600, height: 800 },
        thumb: { width: 240, height: 320 },
      };

  const sizes: Record<ProcessedVariant, { width: number; height: number }> = {
    full: { width: 0, height: 0 },
    card: { width: 0, height: 0 },
    thumb: { width: 0, height: 0 },
  };
  const variants = {} as ProcessedVariants;

  for (const variant of ["full", "card", "thumb"] as const) {
    const target = specs[variant];
    const pipeline = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).rotate();
    if (isSquare) {
      if (hasAlpha) {
        pipeline.resize(target.width, target.height, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        });
      } else {
        pipeline.resize(target.width, target.height, {
          fit: "cover",
          position: sharp.strategy.attention,
        });
      }
    } else {
      pipeline.resize(target.width, target.height, {
        fit: "cover",
        position: variant === "full" ? "centre" : sharp.strategy.attention,
        withoutEnlargement: variant === "full",
      });
    }
    const buffer = await pipeline.webp({ quality: 82, effort: 4 }).toBuffer();
    const outputMeta = await sharp(buffer).metadata();
    sizes[variant] = {
      width: outputMeta.width ?? target.width,
      height: outputMeta.height ?? target.height,
    };
    variants[variant] = buffer;
  }

  return {
    sha256,
    width: sizes.full.width,
    height: sizes.full.height,
    byteSize: variants.full.length + variants.card.length + variants.thumb.length,
    mimeType: "image/webp",
    variants,
  };
}
