// Swing count, Composite and Economic events in TradingView's tabs (2026-11-27; tabs 2026-12-20):
// changes wait for Ok, Cancel drops them, Defaults puts the study's own values back. The swing
// deviations are the same three values as the sidebar's ZigZag Swings section and apply on the next
// run, because the swings are worked out by the backtest.
import { useConfigStore, ZIGZAG_DEV_1_DEFAULT, ZIGZAG_DEV_3_DEFAULT, ZIGZAG_DEV_10_DEFAULT, ZIGZAG_DEV_MAX, ZIGZAG_DEV_STEP } from "@/store/configStore"
import { DEFAULT_STUDY_SETTINGS, useStudySettings, type StudySettings } from "@/store/studySettingsStore"
import { ChoiceField, FieldGroup, NumberField } from "./StudyFields"
import { StudyTabs } from "./StudyTabs"

type Dev = { zigzagDev10: number; zigzagDev3: number; zigzagDev1: number }

export function SwingCountSettings() {
  const cfg = useConfigStore()
  const value: Dev = { zigzagDev10: cfg.zigzagDev10, zigzagDev3: cfg.zigzagDev3, zigzagDev1: cfg.zigzagDev1 }
  return (
    <StudyTabs<Dev> name="Swing count" visKey="count" value={value}
      defaults={{ zigzagDev10: ZIGZAG_DEV_10_DEFAULT, zigzagDev3: ZIGZAG_DEV_3_DEFAULT, zigzagDev1: ZIGZAG_DEV_1_DEFAULT }}
      onOk={(v) => { cfg.setField("zigzagDev10", v.zigzagDev10); cfg.setField("zigzagDev3", v.zigzagDev3); cfg.setField("zigzagDev1", v.zigzagDev1) }}
      inputs={(d, set) => (
        <FieldGroup title="Deviation %">
          <NumberField label="10 Leg (Swing A, B, C)" value={d.zigzagDev10} min={ZIGZAG_DEV_STEP} max={ZIGZAG_DEV_MAX}
                       step={ZIGZAG_DEV_STEP} aria="10 Leg deviation" onChange={(v) => set({ zigzagDev10: v })} />
          <NumberField label="3 Leg (i, ii, iii)" value={d.zigzagDev3} min={ZIGZAG_DEV_STEP} max={ZIGZAG_DEV_MAX}
                       step={ZIGZAG_DEV_STEP} aria="3 Leg deviation" onChange={(v) => set({ zigzagDev3: v })} />
          <NumberField label="1 Leg (a, b, c)" value={d.zigzagDev1} min={0} max={ZIGZAG_DEV_MAX}
                       step={ZIGZAG_DEV_STEP} aria="1 Leg deviation" onChange={(v) => set({ zigzagDev1: v })} />
        </FieldGroup>
      )} />
  )
}

export function EventsSettings() {
  const v = useStudySettings((st) => st.s.events)
  const update = useStudySettings((st) => st.update)
  return (
    <StudyTabs<StudySettings["events"]> name="Economic events" visKey="events" value={v} defaults={DEFAULT_STUDY_SETTINGS.events}
      onOk={(x) => update("events", x)}
      inputs={(d, set) => (
        <FieldGroup title="Show">
          <ChoiceField label="Impact" value={d.medium ? "both" : "high"}
                       options={[["high", "High only"], ["both", "High + Medium"]]} onChange={(c) => set({ medium: c === "both" })}
                       help="Amber marks high impact, sky marks medium." />
        </FieldGroup>
      )} />
  )
}
