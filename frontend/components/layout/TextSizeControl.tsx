"use client";

import { useEffect, useState } from "react";
import { parseTextSize, textSizeStorageKey, type TextSize } from "../../lib/textSize";
import { useLocale } from "../providers/LocaleProvider";

export function TextSizeControl() {
  const { t } = useLocale();
  const [size, setSize] = useState<TextSize>("standard");

  useEffect(() => {
    setSize(parseTextSize(document.documentElement.dataset.textSize));

    let storage: Storage;
    try {
      storage = window.localStorage;
    } catch {
      return;
    }

    function sync(event: StorageEvent) {
      if (event.storageArea !== storage) return;
      if (event.key !== textSizeStorageKey && event.key !== null) return;
      const next = parseTextSize(event.newValue);
      document.documentElement.dataset.textSize = next;
      setSize(next);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function changeSize(value: string) {
    const next = parseTextSize(value);
    document.documentElement.dataset.textSize = next;
    setSize(next);
    try {
      localStorage.setItem(textSizeStorageKey, next);
    } catch {
      // The control still works for the current page when storage is blocked.
    }
  }

  return (
    <label className="text-size-control" title={t("Text size")}>
      <span className="text-size-mark" aria-hidden="true">Aa</span>
      <span className="sr-only">{t("Text size")}</span>
      <select value={size} onChange={(event) => changeSize(event.target.value)}>
        <option value="standard">{t("Standard text")}</option>
        <option value="large">{t("Large text")}</option>
        <option value="extra-large">{t("Extra-large text")}</option>
      </select>
    </label>
  );
}
