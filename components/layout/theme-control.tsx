"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/primitives";

const themePreferenceKey = "openvigil-theme";
const legacyThemePreferenceKey = "windops-theme";

export function ThemeControl({ showLabel = false }: { showLabel?: boolean }) {
  const [theme, setTheme] = useState<"light" | "dark" | "system">("light");

  useEffect(() => {
    const current = window.localStorage.getItem(themePreferenceKey);
    const stored = current ?? window.localStorage.getItem(legacyThemePreferenceKey);
    if (current === null && stored !== null) {
      window.localStorage.setItem(themePreferenceKey, stored);
    }
    const preference =
      stored === "dark" || stored === "light" || stored === "system" ? stored : "light";
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = (value: "light" | "dark" | "system") => {
      document.documentElement.dataset.theme =
        value === "system" ? (media.matches ? "dark" : "light") : value;
      document.documentElement.style.colorScheme =
        value === "system" ? (media.matches ? "dark" : "light") : value;
      window.dispatchEvent(new CustomEvent("openvigil-theme-change"));
    };
    apply(preference);
    const frame = window.requestAnimationFrame(() => setTheme(preference));
    const handleSystemChange = () => {
      if ((window.localStorage.getItem(themePreferenceKey) ?? "light") === "system") {
        apply("system");
      }
    };
    media.addEventListener("change", handleSystemChange);
    return () => {
      window.cancelAnimationFrame(frame);
      media.removeEventListener("change", handleSystemChange);
    };
  }, []);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
    setTheme(next);
    window.localStorage.setItem(themePreferenceKey, next);
    document.documentElement.dataset.theme =
      next === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : next;
    document.documentElement.style.colorScheme = document.documentElement.dataset.theme;
    window.dispatchEvent(new CustomEvent("openvigil-theme-change"));
  }

  return (
    <Button
      size={showLabel ? "md" : "icon"}
      variant="ghost"
      onClick={toggleTheme}
      aria-label={`当前${theme === "system" ? "跟随系统" : theme === "light" ? "浅色" : "深色"}，点击切换主题`}
      title={`主题：${theme}`}
    >
      {theme === "light" ? (
        <Moon size={16} />
      ) : theme === "dark" ? (
        <Sun size={16} />
      ) : (
        <Monitor size={17} />
      )}
      {showLabel && (theme === "system" ? "跟随系统" : theme === "light" ? "浅色模式" : "深色模式")}
    </Button>
  );
}
