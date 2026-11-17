'use client'

import { CalibrationWizard, type ControllerCalibration, standardGamepadCalibration, useFpv } from '@pascal-app/plugin-fpv'
import { useMemo, useState } from 'react'
import { FineTune } from './fine-tune'
import { usePadPoll } from './use-pad-poll'

const LABELS: Record<string, string> = {
  extents: 'Extents',
  rest: 'Rest',
  throttle: 'Throttle',
  yaw: 'Yaw',
  pitch: 'Pitch',
  roll: 'Roll',
  arm: 'Arm switch',
  angleMode: 'Level switch',
  done: 'Done',
}

export type CalibrationView = 'wizard' | 'finetune'

function Wizard(props: {
  padIndex: number
  padId: string
  standard: boolean
  onRetry: () => void
  onFineTune: (c: ControllerCalibration) => void
  onSave: (c: ControllerCalibration) => void
  onCancel: () => void
}) {
  const wizard = useMemo(() => new CalibrationWizard(props.padId), [props.padId])
  const raw = usePadPoll(props.padIndex, (snapshot) => wizard.feed(snapshot))
  const candidate = wizard.candidate()
  const result = wizard.result()

  return (
    <>
      <ol className="steps">
        {Object.keys(LABELS).map((step) => (
          <li key={step} aria-current={wizard.step === step ? 'step' : undefined}>
            {LABELS[step]}
          </li>
        ))}
      </ol>
      <p className="instruction">{wizard.instruction}</p>
      {candidate && (
        <p className="candidate">
          Detected: {candidate.kind === 'axis' ? `axis ${candidate.axis} (${candidate.deviation > 0 ? '+' : '−'})` : `button ${candidate.button}`}
        </p>
      )}
      <div className="axes">
        {raw.axes.map((v, i) => (
          <div key={i} className="axis">
            <span>{i}</span>
            <div className="bar">
              <div className="fill" style={{ left: `${Math.min(50, 50 + v * 50)}%`, width: `${Math.abs(v) * 50}%` }} />
            </div>
            <span className="num">{v.toFixed(2)}</span>
          </div>
        ))}
        {raw.axes.length === 0 && <p className="muted">Waiting for the controller — move a stick.</p>}
      </div>
      <div className="dialog-actions">
        {props.standard && wizard.step === 'extents' && (
          <button type="button" className="link" onClick={() => props.onFineTune(standardGamepadCalibration(props.padId))}>
            Use gamepad preset
          </button>
        )}
        <span className="spacer" />
        {result ? (
          // Liftoff's end-of-calibration choice.
          <>
            <button type="button" onClick={props.onRetry}>
              Retry
            </button>
            <button type="button" onClick={() => props.onFineTune(result)}>
              Fine-tune
            </button>
            <button type="button" className="primary" onClick={() => props.onSave(result)}>
              Save
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={props.onCancel}>
              Cancel
            </button>
            {wizard.canSkip && (
              <button type="button" onClick={() => wizard.skip()}>
                Skip
              </button>
            )}
            <button
              type="button"
              className="primary"
              onClick={() => wizard.next()}
              disabled={wizard.step !== 'extents' && wizard.step !== 'rest' && !candidate}
            >
              Next
            </button>
          </>
        )}
      </div>
    </>
  )
}

export function CalibrationDialog({ padIndex, view: initialView, onClose }: { padIndex: number; view: CalibrationView; onClose: () => void }) {
  const pad = typeof navigator !== 'undefined' ? navigator.getGamepads()[padIndex] : null
  const padId = pad?.id ?? 'unknown'
  const stored = useFpv((s) => s.calibrations[padId])
  const saveCalibration = useFpv((s) => s.saveCalibration)
  const [view, setView] = useState<CalibrationView>(initialView === 'finetune' && stored ? 'finetune' : 'wizard')
  const [draft, setDraft] = useState<ControllerCalibration | null>(stored ?? null)
  // Bumped by Retry so the wizard (and its captured ranges) starts from scratch.
  const [attempt, setAttempt] = useState(0)

  const retry = () => {
    setAttempt((n) => n + 1)
    setView('wizard')
  }
  const save = (c: ControllerCalibration) => {
    saveCalibration(c)
    onClose()
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <div className={view === 'finetune' ? 'dialog wide' : 'dialog'} role="dialog" aria-modal="true" aria-labelledby="calibration-title">
        <h2 id="calibration-title">
          {view === 'finetune' ? 'Fine-tune' : 'Calibrate'} <span className="muted">{padId}</span>
        </h2>
        {view === 'wizard' || !draft ? (
          <Wizard
            key={attempt}
            padIndex={padIndex}
            padId={padId}
            standard={pad?.mapping === 'standard'}
            onRetry={retry}
            onFineTune={(c) => {
              setDraft(c)
              setView('finetune')
            }}
            onSave={save}
            onCancel={onClose}
          />
        ) : (
          <FineTune key={attempt} padIndex={padIndex} initial={draft} onRetry={retry} onCancel={onClose} onSave={save} />
        )}
      </div>
    </div>
  )
}
