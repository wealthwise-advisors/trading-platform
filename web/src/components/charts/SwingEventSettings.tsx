// Settings for Swing count and Economic events, inside the Studies panel (2026-11-27).
// The swing deviations are the same three values as the sidebar's ZigZag Swings
// section -- one setting, two places to reach it -- and apply on the next run,
// because the swings are worked out by the backtest.
import { useConfigStore, ZIGZAG_DEV_MAX, ZIGZAG_DEV_STEP } from "@/store/configStore"
import { useStudySettings } from "@/store/studySettingsStore"
import { COMPOSITE_KEY } from "@/lib/composite"
import { ChoiceField, FieldGroup, NumberField, ResetRow } from "./StudyFields"

export function SwingCountSettings() {
  const cfg = useConfigStore()
  return (
    <div className="space-y-2">
      <FieldGroup title="Deviation %">
        <NumberField label="10 Leg (Swing A, B, C)" value={cfg.zigzagDev10} min={ZIGZAG_DEV_STEP} max={ZIGZAG_DEV_MAX}
                     step={ZIGZAG_DEV_STEP} aria="10 Leg deviation" onChange={(v) => cfg.setField("zigzagDev10", v)} />
        <NumberField label="3 Leg (1, 2, 3)" value={cfg.zigzagDev3} min={ZIGZAG_DEV_STEP} max={ZIGZAG_DEV_MAX}
                     step={ZIGZAG_DEV_STEP} aria="3 Leg deviation" onChange={(v) => cfg.setField("zigzagDev3", v)} />
        <NumberField label="1 Leg (i, ii, iii)" value={cfg.zigzagDev1} min={0} max={ZIGZAG_DEV_MAX}
                     step={ZIGZAG_DEV_STEP} aria="1 Leg deviation" onChange={(v) => cfg.setField("zigzagDev1", v)} />
      </FieldGroup>
    </div>
  )
}

export function CompositeSettings() {
  const v = useStudySettings((st) => st.s.composite)
  const update = useStudySettings((st) => st.update)
  const reset = useStudySettings((st) => st.reset)
  return (
    <div className="space-y-2">
      <FieldGroup title="Composite">
        <ChoiceField label="c (ε = c × ATR 15m)" value={String(v.c)}
                     options={[["0.15", "0.15"], ["0.2", "0.20"], ["0.25", "0.25"]]}
                     onChange={(c) => update("composite", { c: Number(c) })} />
        <ChoiceField label="Global" value={v.global}
                     options={[["tier", "50 / 35 / 15"], ["equal", "All 10 equal"]]}
                     onChange={(g) => update("composite", { global: g as "tier" | "equal" })} />
      </FieldGroup>
      <FieldGroup title="On the chart">
        {COMPOSITE_KEY.map((k) => (
          <div key={k.name} className="flex items-center gap-2.5 py-0.5 text-[12px]">
            <span aria-hidden className="inline-block w-6 shrink-0" style={k.look === "band"
              ? { height: 8, background: k.color, opacity: 0.45, borderRadius: 2 }
              : { borderTop: `2px ${k.look === "dash" ? "dashed" : k.look === "dot" ? "dotted" : "solid"} ${k.color}` }} />
            <span className="font-semibold" style={{ color: k.color }}>{k.name}</span>
            <span className="ml-auto text-muted-foreground">{k.tfs}</span>
          </div>
        ))}
      </FieldGroup>
      <ResetRow onReset={() => reset("composite")} />
    </div>
  )
}

export function EventsSettings() {
  const v = useStudySettings((st) => st.s.events)
  const update = useStudySettings((st) => st.update)
  const reset = useStudySettings((st) => st.reset)
  return (
    <div className="space-y-2">
      <FieldGroup title="Show">
        <ChoiceField label="impact" value={v.medium ? "both" : "high"}
                     options={[["high", "High only"], ["both", "High + Medium"]]}
                     onChange={(c) => update("events", { medium: c === "both" })} />
      </FieldGroup>
      <ResetRow onReset={() => reset("events")} note="Amber = high, sky = medium" />
    </div>
  )
}
