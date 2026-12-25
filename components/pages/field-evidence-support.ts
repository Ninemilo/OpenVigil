export function storageMessage(error: unknown) {
  return error instanceof DOMException && error.name === "QuotaExceededError"
    ? "设备存储空间不足。此前保存的草稿仍可恢复。"
    : "无法更新此设备上的提交记录，请重试。";
}

export function releaseDownloadUrl(url: string) {
  // The browser can begin reading a download after the initiating event returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 1_200);
}

export function downloadFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  releaseDownloadUrl(url);
}
