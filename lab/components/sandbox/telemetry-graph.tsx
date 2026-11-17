'use client'

import { type FlightSession, useAnimationFrame } from '@pascal-app/plugin-fpv'
import { useRef, useState } from 'react'


const AXES = ['roll', 'pitch', 'yaw'] as const

/**
 * Setpoint vs measured rate for one axis over the last ~4 s — the Blackbox
 * view pilots tune from. A trace that lags or overshoots the dashed setpoint
 * is what "mushy" or "bouncy" feels like in the air.
 */
export function TelemetryGraph({ session }: { session: FlightSession }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [axis, setAxis] = useState(0)

  useAnimationFrame(() => {
    const c = canvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const { width, height } = c
    const style = getComputedStyle(c)
    ctx.clearRect(0, 0, width, height)
    const telemetry = session.sim.telemetry
    const n = telemetry.size
    let peak = 200
    telemetry.forEach((s) => {
      peak = Math.max(peak, Math.abs(s.setpoint[axis]!), Math.abs(s.gyro[axis]!))
    })
    const y = (v: number) => height / 2 - (v / peak) * (height / 2 - 4)
    const x = (i: number) => (i / Math.max(1, telemetry.capacity - 1)) * width
    ctx.strokeStyle = style.getPropertyValue('--grid')
    ctx.beginPath()
    ctx.moveTo(0, height / 2)
    ctx.lineTo(width, height / 2)
    ctx.stroke()
    const trace = (pick: 'setpoint' | 'gyro', color: string, dash: number[]) => {
      ctx.strokeStyle = color
      ctx.setLineDash(dash)
      ctx.lineWidth = 1.5
      ctx.beginPath()
      telemetry.forEach((s, i) => {
        const px = x(i + telemetry.capacity - n)
        const py = y(s[pick][axis]!)
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      })
      ctx.stroke()
      ctx.setLineDash([])
    }
    trace('setpoint', style.getPropertyValue('--setpoint'), [4, 3])
    trace('gyro', style.getPropertyValue('--gyro'), [])
    ctx.fillStyle = style.getPropertyValue('--muted')
    ctx.font = '11px ui-monospace, monospace'
    ctx.fillText(`±${Math.round(peak)} °/s`, 4, 12)
  })

  return (
    <section className="card">
      <header className="card-head">
        <h2>Rate response</h2>
        <div className="seg" role="radiogroup" aria-label="Axis">
          {AXES.map((name, i) => (
            <button key={name} type="button" aria-pressed={axis === i} onClick={() => setAxis(i)}>
              {name}
            </button>
          ))}
        </div>
      </header>
      <canvas ref={canvas} className="graph" width={320} height={140} />
      <p className="legend">
        <span className="swatch setpoint" /> setpoint <span className="swatch gyro" /> gyro
      </p>
    </section>
  )
}
