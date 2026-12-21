/** A download that says why when the server refuses. A plain <a download> saved the server's error as
 *  "export.json" (2026-12-22: Export Data on a day the CSV files do not cover). Returns the reason, or null. */
export async function download(url: string): Promise<string | null> {
  let r: Response
  try { r = await fetch(url) } catch { return "Could not reach the server. Check the connection and try again." }
  if (!r.ok) {
    const text = await r.text()
    try { const d = JSON.parse(text).detail; return typeof d === "string" ? d : JSON.stringify(d) } catch { return text || `The server answered ${r.status}.` }
  }
  const name = /filename="?([^";]+)"?/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? url.split("/").pop()!.split("?")[0]
  const href = URL.createObjectURL(await r.blob())
  const a = Object.assign(document.createElement("a"), { href, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 10_000)
  return null
}
