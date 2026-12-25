export interface DesktopRuntimeConfig {
  /** Loopback API origin, e.g. http://127.0.0.1:51234, injected by Tauri. */
  apiBaseUrl?: string;
  /** Desktop log file shown in error guidance. */
  logPath?: string;
}

const runtimeGlobal = globalThis as typeof globalThis & {
  __ROLEPLAY_DESKTOP__?: DesktopRuntimeConfig;
};

export function getDesktopConfig(): DesktopRuntimeConfig | undefined {
  return runtimeGlobal.__ROLEPLAY_DESKTOP__;
}

export function apiBaseUrl(): string {
  const base = getDesktopConfig()?.apiBaseUrl ?? "";
  return base.replace(/\/+$/, "");
}

export function backendUrl(path: string): string {
  return `${apiBaseUrl()}${path}`;
}

export function mediaUrl(url: string): string {
  return backendUrl(url);
}

export function desktopLogPath(): string | undefined {
  return getDesktopConfig()?.logPath;
}
