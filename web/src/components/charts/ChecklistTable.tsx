// The tables in Chart Values, after the pictures the user chose (2026-12-18): the Parameter checklist with
// a tick or a cross and how many agree as dots; the CVD Cluster's signal box ("state") and striped CVD box.
import type { Checklist } from "@/lib/checklist"

export function ChecklistTable({ list }: { list: Checklist }) {
  const look = list.look ?? "grid"
  if (look !== "grid") {
    return (
      <table className={`chk-table chk-${look}`} aria-label={list.head[0]}>
        <thead><tr><th>{list.head[0]}</th><th>{list.head[1]}</th></tr></thead>
        <tbody>{list.rows.map((r) => <tr key={r.label}><td>{r.label}</td><td data-tone={r.tone}>{r.value}</td></tr>)}</tbody>
      </table>
    )
  }
  return (
    <table className="chk-table" aria-label="Parameter checklist">
      <colgroup><col style={{ width: "19%" }} /><col style={{ width: "19%" }} /><col style={{ width: "50%" }} /><col style={{ width: "12%" }} /></colgroup>
      <thead><tr><th colSpan={2}>{list.head[0]}</th><th colSpan={2}>{list.head[1]}</th></tr></thead>
      <tbody>
        {list.agree && (
          <tr className="chk-agree">
            <td colSpan={4}>
              <span className="chk-dots" aria-hidden>{Array.from({ length: list.agree[1] }, (_, i) => <i key={i} data-on={i < list.agree![0]} />)}</span>
              <b>{list.agree[0]} of {list.agree[1]}</b> agree
            </td>
          </tr>
        )}
        {list.rows.map((r) => (
          <tr key={r.label}>
            <td colSpan={2}>{r.label}</td>
            <td data-tone={r.tone}>{r.value}</td>
            <td className="chk-mark" data-ok={r.ok} aria-label={r.ok == null ? undefined : r.ok ? "agrees" : "does not agree"}>{r.ok == null ? "" : r.ok ? "✓" : "✗"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
