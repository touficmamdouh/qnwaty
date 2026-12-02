export async function toggleElementFullscreen(
  element: HTMLElement,
  documentRef: Document,
): Promise<boolean> {
  if (documentRef.fullscreenElement === element) {
    if (typeof documentRef.exitFullscreen !== "function") return false;
    await documentRef.exitFullscreen();
    return true;
  }
  if (typeof element.requestFullscreen !== "function") return false;
  await element.requestFullscreen();
  return true;
}
