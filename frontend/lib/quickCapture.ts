export const captureTitleLimit = 240;

export function quickCaptureTitle(value: string) {
  const title = value.trim();
  return title && value.length <= captureTitleLimit ? title : null;
}
