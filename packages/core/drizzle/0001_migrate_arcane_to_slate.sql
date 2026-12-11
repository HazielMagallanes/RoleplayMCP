-- Migrate campaigns still using the original arcane palette to the new
-- simplified default. Custom palettes and other presets are left untouched.
UPDATE "campaigns"
SET
  "theme" = '{
    "preset": "slate",
    "mode": "dark",
    "accent": "#8fa3b8",
    "background": "#0f1115",
    "surface": "#171a1f",
    "elevated": "#1e2228",
    "text": "#e6e8ea",
    "muted": "#9aa1a9",
    "border": "#2a2e35",
    "displayFont": "fraunces",
    "bodyFont": "inter",
    "texture": "none"
  }'::jsonb,
  "updated_at" = now()
WHERE "theme"->>'preset' = 'arcane';
