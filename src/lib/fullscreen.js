// Ask the browser to fullscreen an element. Returns false when the Fullscreen API
// is missing or rejects, which is what iPhone Safari does for ordinary elements.
// Callers then use a position:fixed overlay instead.
export async function requestElementFullscreen(element) {
  const request = element?.requestFullscreen?.bind(element) || element?.webkitRequestFullscreen?.bind(element);
  if (!request) return false;
  try {
    const result = request();
    if (result && typeof result.then === "function") await result;
    return true;
  } catch {
    return false;
  }
}
