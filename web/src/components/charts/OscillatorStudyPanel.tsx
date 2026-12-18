// An oscillator's settings in TradingView's three tabs (user, 2026-12-18; editable since 2026-11-27):
// Inputs -- its lengths and its two level lines; Style -- its colours and line; Visibility -- which
// timeframes it is drawn on. Changes wait for Ok. The chart works the oscillator out again in the
// browser when a length changes (lib/oscCalc.ts); the Export Data workbook keeps the standard lengths.
import { DEFAULT_STUDY_SETTINGS, useStudySettings, type OscSet, type StudySettings } from "@/store/studySettingsStore"
import type { OscKey } from "@/lib/oscillatorStudies"
import { ColorField, FieldGroup, LineFields, NumberField } from "./StudyFields"
import { StudyTabs } from "./StudyTabs"

const NAME: Record<OscKey, string> = { rsi2: "RSI(2)", rsi13: "RSI(13)", mfi: "MFI", stochrsi: "StochRSI" }

function Levels({ ob, os, set }: { ob: number; os: number; set: (p: { overbought?: number; oversold?: number }) => void }) {
  return (
    <FieldGroup title="Levels">
      <NumberField label="overbought" value={ob} min={1} max={100} onChange={(v) => set({ overbought: v })}
                   help="The upper line. Above it the market is stretched up, and RSI is drawn in the past-overbought colour." />
      <NumberField label="oversold" value={os} min={0} max={99} onChange={(v) => set({ oversold: v })}
                   help="The lower line. Below it the market is stretched down, and RSI is drawn in the past-oversold colour." />
    </FieldGroup>
  )
}

export function OscillatorStudyPanel({ study }: { study: OscKey }) {
  const s = useStudySettings((st) => st.s)
  const update = useStudySettings((st) => st.update)

  if (study === "stochrsi") {
    type V = StudySettings["stochrsi"]
    return (
      <StudyTabs<V> name={NAME.stochrsi} visKey="stochrsi" value={s.stochrsi} defaults={DEFAULT_STUDY_SETTINGS.stochrsi} onOk={(v) => update("stochrsi", v)}
        inputs={(v, set) => (
          <>
            <FieldGroup title="Inputs">
              <NumberField label="RSI length" value={v.rsiLength} min={2} max={100} onChange={(n) => set({ rsiLength: n })}
                           help="Bars in the RSI that StochRSI is built on, with Wilder smoothing." />
              <NumberField label="K period" value={v.kPeriod} min={1} max={100} onChange={(n) => set({ kPeriod: n })}
                           help="Bars over which the RSI high and low are measured. FullK is where RSI sits between them, 0 to 100." />
              <NumberField label="D period" value={v.dPeriod} min={1} max={50} onChange={(n) => set({ dPeriod: n })}
                           help="FullD is the simple average of FullK over this many bars." />
              <NumberField label="slowing period" value={v.slowing} min={1} max={50} onChange={(n) => set({ slowing: n })}
                           help="Extra averaging of FullK. 1 means none, as on the thinkorswim chart." />
            </FieldGroup>
            <Levels ob={v.overbought} os={v.oversold} set={set} />
          </>
        )}
        style={(v, set) => (
          <>
            <FieldGroup title="Colours">
              <ColorField label="FullK" value={v.kColor} onChange={(c) => set({ kColor: c })} />
              <ColorField label="FullD" value={v.dColor} onChange={(c) => set({ dColor: c })} />
            </FieldGroup>
            <FieldGroup title="Line"><LineFields width={v.width} dash={v.dash} onChange={set} /></FieldGroup>
          </>
        )} />
    )
  }

  // RSI's two zone colours are shared by RSI(2) and RSI(13); they travel with the study's own values.
  type V = OscSet & { above: string; below: string }
  const rsiRow = study !== "mfi"
  const value: V = { ...s[study], above: s.zones.above, below: s.zones.below }
  const defaults: V = { ...DEFAULT_STUDY_SETTINGS[study], ...DEFAULT_STUDY_SETTINGS.zones }
  return (
    <StudyTabs<V> name={NAME[study]} visKey={study} value={value} defaults={defaults}
      onOk={({ above, below, ...own }) => { update(study, own); if (rsiRow) update("zones", { above, below }) }}
      inputs={(v, set) => (
        <>
          <FieldGroup title="Inputs">
            <NumberField label="length" value={v.length} min={rsiRow ? 2 : 1} max={200} onChange={(n) => set({ length: n })}
                         help={rsiRow ? "Bars the RSI averages its gains and losses over. Shorter reacts faster and reaches the extremes more often."
                                      : "Bars the money flow is summed over. The chart works it out again at once when this changes."}
                         aria={`${NAME[study]} length`} />
            <div className="sf-row"><span className="sf-label">price</span>
              <span className="text-[12px]">{rsiRow ? "CLOSE · Wilder's" : "(H+L+C)/3 · needs volume"}</span></div>
          </FieldGroup>
          <Levels ob={v.overbought} os={v.oversold} set={set} />
        </>
      )}
      style={(v, set) => (
        <>
          <FieldGroup title="Colours">
            <ColorField label="line" value={v.color} onChange={(c) => set({ color: c })} />
            {rsiRow && (
              <>
                <ColorField label="past overbought" value={v.above} onChange={(c) => set({ above: c })} />
                <ColorField label="past oversold" value={v.below} onChange={(c) => set({ below: c })} />
              </>
            )}
          </FieldGroup>
          <FieldGroup title="Line"><LineFields width={v.width} dash={v.dash} onChange={set} /></FieldGroup>
        </>
      )} />
  )
}
