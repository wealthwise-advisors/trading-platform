// EMA 9 / 20 / 50 settings with TradingView's tabs (user, 2026-12-18): Inputs -- length, source, offset;
// Style -- colour, opacity, thickness, line style, precision, price-scale label, status-line value.
import { DEFAULT_STUDY_SETTINGS, useStudySettings, type LineSet, type Source } from "@/store/studySettingsStore"
import { ColorField, FieldGroup, LineFields, NumberField, ToggleField } from "./StudyFields"
import { StudyTabs } from "./StudyTabs"

const SOURCES: [Source, string][] = [["close", "Close"], ["open", "Open"], ["high", "High"], ["low", "Low"], ["hl2", "HL2"], ["hlc3", "HLC3"], ["ohlc4", "OHLC4"]]

export function EmaSettings({ k }: { k: "ema9" | "ema20" | "ema50" }) {
  const value = useStudySettings((s) => s.s[k])
  const update = useStudySettings((s) => s.update)
  const name = `EMA ${k.slice(3)}`
  return (
    <StudyTabs<LineSet> name={name} visKey={k} value={value} defaults={DEFAULT_STUDY_SETTINGS[k]} onOk={(v) => update(k, v)}
      inputs={(d, set) => (
        <FieldGroup title="Inputs">
          <NumberField label="Length" value={d.length} min={1} max={500} onChange={(n) => set({ length: Math.round(n) })} />
          <div className="sf-row">
            <span className="sf-label">Source</span>
            <select className="sf-input" style={{ width: "7rem" }} aria-label={`${name} source`} value={d.source}
                    onChange={(e) => set({ source: e.target.value as Source })}>
              {SOURCES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </div>
          <NumberField label="Offset" value={d.offset} min={-500} max={500} onChange={(n) => set({ offset: Math.round(n) })} />
        </FieldGroup>
      )}
      style={(d, set) => (
        <>
          <FieldGroup title="Line">
            <ColorField label="Colour" value={d.color} onChange={(c) => set({ color: c })} />
            <NumberField label="Opacity %" value={d.opacity} min={0} max={100} onChange={(n) => set({ opacity: Math.round(n) })} />
            <LineFields width={d.width} dash={d.dash} onChange={(p) => set(p)} />
          </FieldGroup>
          <FieldGroup title="Outputs">
            <div className="sf-row">
              <span className="sf-label">Precision</span>
              <select className="sf-input" style={{ width: "7rem" }} aria-label={`${name} precision`} value={d.precision}
                      onChange={(e) => set({ precision: Number(e.target.value) })}>
                {[-1, 0, 1, 2, 3, 4].map((p) => <option key={p} value={p}>{p < 0 ? "Default" : p}</option>)}
              </select>
            </div>
            <ToggleField label="Labels on price scale" checked={d.priceLabel} onChange={(on) => set({ priceLabel: on })} />
            <ToggleField label="Values in status line" checked={d.statusValue} onChange={(on) => set({ statusValue: on })} />
          </FieldGroup>
        </>
      )} />
  )
}
