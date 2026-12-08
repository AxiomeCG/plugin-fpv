'use client'

import { useEffect, useState } from 'react'
import {
  ARMATTAN_PROFILES,
  CINEMATIC_PROFILES,
  type CinematicMode,
  type DroneProfile,
  FPV_PROFILES,
  RATE_PRESETS,
} from '../flight'
import { listGamepads } from '../input'
import { activeFov, activeProfile, activeRates, activeTilt, useFpv } from '../store'
import { useFlight } from './flight-store'

function PlaneIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2L19 21l-7-4-7 4 7-19z" />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="5" y="5" width="14" height="14" rx="3" />
    </svg>
  )
}

function ChevronIcon({ open }: { open?: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
      aria-hidden
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

function SectionHeading({ title, badge }: { title: string; badge?: string }) {
  return (
    <div className="flex items-center justify-between px-0.5">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/55">{title}</h3>
      {badge && (
        <span className="rounded-md bg-sidebar-accent px-1.5 py-0.5 text-[10px] font-medium text-sidebar-foreground/70">
          {badge}
        </span>
      )}
    </div>
  )
}

function ProfileCard({
  item,
  selected,
  onSelect,
}: {
  item: DroneProfile
  selected: boolean
  onSelect: () => void
}) {
  const grams = Math.round(item.mass * 1000)
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`group flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left ${
        selected
          ? 'border-[#8b5cf6] bg-sidebar-accent text-sidebar-foreground ring-1 ring-[#8b5cf6]/40'
          : 'border-sidebar-border/80 bg-sidebar-accent/35 text-sidebar-foreground/85 hover:border-sidebar-foreground/25 hover:bg-sidebar-accent/70'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/20"
          style={{ background: item.color }}
        />
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold leading-tight">{item.label}</div>
          <div className="mt-0.5 truncate text-[11px] text-sidebar-foreground/55">
            {item.summary ?? `${grams}g · ${item.battery.cells}S · ${item.category === 'cinematic' ? 'GPS' : 'FPV'}`}
          </div>
        </div>
      </div>
      <span
        className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
          selected
            ? 'bg-[#8b5cf6]/20 text-[#c4b5fd]'
            : 'bg-background/50 text-sidebar-foreground/55'
        }`}
      >
        {item.battery.cells}S · {grams}g
      </span>
    </button>
  )
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (next: T) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-medium text-sidebar-foreground/70">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="grid gap-1 rounded-xl border border-sidebar-border/70 bg-sidebar-accent/40 p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = opt.value === value
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(opt.value)}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-background text-foreground shadow-xs ring-1 ring-white/10'
                  : 'text-sidebar-foreground/65 hover:text-sidebar-foreground'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-sidebar-border/70 bg-sidebar-accent/30 px-3 py-2 text-left transition-colors hover:bg-sidebar-accent/60"
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-sidebar-foreground">{label}</div>
        {hint && <div className="text-[11px] text-sidebar-foreground/55">{hint}</div>}
      </div>
      <span
        aria-hidden
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'border-[#8b5cf6] bg-[#8b5cf6]'
            : 'border-white/15 bg-background/70'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  )
}

function RangeRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (next: number) => void
}) {
  return (
    <label className="flex flex-col gap-1.5 rounded-xl border border-sidebar-border/70 bg-sidebar-accent/30 px-3 py-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-sidebar-foreground/85">{label}</span>
        <span className="font-mono text-[11px] text-sidebar-foreground/75 tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="h-1.5 w-full cursor-pointer accent-[#8b5cf6]"
      />
    </label>
  )
}

/**
 * Native Pascal left-rail editor panel for launching and tuning drone flights
 * using Figma Zinc Obsidian tokens.
 */
export default function FpvPanel() {
  const phase = useFlight((s) => s.phase)
  const error = useFlight((s) => s.error)
  const takeOff = useFlight((s) => s.takeOff)
  const land = useFlight((s) => s.land)
  const setError = useFlight((s) => s.setError)

  const state = useFpv()
  const profile = activeProfile(state)
  const tilt = activeTilt(state)
  const fov = activeFov(state)
  const currentRates = activeRates(state)

  const [padsCount, setPadsCount] = useState(0)
  const [touchOpen, setTouchOpen] = useState(false)

  useEffect(() => {
    const sync = () => setPadsCount(listGamepads().length)
    sync()
    window.addEventListener('gamepadconnected', sync)
    window.addEventListener('gamepaddisconnected', sync)
    const id = window.setInterval(sync, 1500)
    return () => {
      window.removeEventListener('gamepadconnected', sync)
      window.removeEventListener('gamepaddisconnected', sync)
      window.clearInterval(id)
    }
  }, [])

  const matchedRatePreset =
    RATE_PRESETS.find((p) => JSON.stringify(p.rates) === JSON.stringify(currentRates))?.id ?? 'custom'

  const otherFpvProfiles = FPV_PROFILES.filter((p) => p.style !== 'armattan')
  const isFlying = phase === 'flying'

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3.5 text-sidebar-foreground select-none">
      {/* Header + Launch CTA */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-sm tracking-tight text-sidebar-foreground">Drones</h2>
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: isFlying ? '#22c55e' : '#8b5cf6' }}
            />
          </div>
          <span className="rounded-md border border-sidebar-border/80 bg-sidebar-accent/50 px-1.5 py-0.5 font-mono text-[10px] text-sidebar-foreground/65">
            {padsCount > 0 ? `${padsCount} Radio OK` : 'Keyboard / Touch'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => (isFlying ? land() : takeOff())}
          className={`flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors ${
            isFlying
              ? 'border border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25'
              : 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
          }`}
        >
          {isFlying ? <StopIcon /> : <PlaneIcon />}
          <span>{isFlying ? 'Land Drone (Esc)' : 'Fly from here'}</span>
        </button>

        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] text-red-200"
          >
            <span className="leading-snug">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 rounded px-1 text-red-200/80 hover:bg-red-500/20"
              aria-label="Dismiss error"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Airframes */}
      <div className="flex flex-col gap-3">
        <SectionHeading title="Armattan" badge="Liftoff Favorites" />
        <div className="flex flex-col gap-1.5">
          {ARMATTAN_PROFILES.map((item) => (
            <ProfileCard
              key={item.id}
              item={item}
              selected={profile.id === item.id}
              onSelect={() => state.setProfile(item.id)}
            />
          ))}
        </div>

        <SectionHeading title="Micro & Freestyle" />
        <div className="flex flex-col gap-1.5">
          {otherFpvProfiles.map((item) => (
            <ProfileCard
              key={item.id}
              item={item}
              selected={profile.id === item.id}
              onSelect={() => state.setProfile(item.id)}
            />
          ))}
        </div>

        <SectionHeading title="Cinema" badge="GPS · APAS" />
        <div className="flex flex-col gap-1.5">
          {CINEMATIC_PROFILES.map((item) => (
            <ProfileCard
              key={item.id}
              item={item}
              selected={profile.id === item.id}
              onSelect={() => state.setProfile(item.id)}
            />
          ))}
        </div>
      </div>

      {/* Flight Tuning */}
      <div className="flex flex-col gap-2.5">
        <SectionHeading title="Flight Tuning" />
        {profile.category === 'fpv' ? (
          <>
            <Segmented
              label="Flight Mode"
              value={state.mode === 'angle' ? 'angle' : 'acro'}
              options={[
                { value: 'acro', label: 'Acro' },
                { value: 'angle', label: 'Level (Angle)' },
              ]}
              onChange={(m) => state.setMode(m)}
            />

            <label className="flex flex-col gap-1.5 rounded-xl border border-sidebar-border/70 bg-sidebar-accent/30 px-3 py-2">
              <span className="text-[11px] font-medium text-sidebar-foreground/75">Rates Preset</span>
              <select
                value={matchedRatePreset}
                onChange={(e) => {
                  const chosen = RATE_PRESETS.find((r) => r.id === e.currentTarget.value)
                  state.setRates(profile.id, chosen ? chosen.rates : null)
                }}
                className="w-full rounded-lg border border-sidebar-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-[#8b5cf6]"
              >
                {matchedRatePreset === 'custom' && <option value="custom">Airframe Default</option>}
                {RATE_PRESETS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <RangeRow
              label="Camera Tilt"
              value={Math.round(tilt)}
              min={5}
              max={55}
              unit="°"
              onChange={(v) => state.setCameraTilt(v)}
            />

            <RangeRow
              label="Field of View"
              value={Math.round(fov)}
              min={70}
              max={140}
              unit="°"
              onChange={(v) => state.setFov(v)}
            />
          </>
        ) : (
          <>
            <Segmented
              label="Flight Mode"
              value={state.cinematicMode}
              options={[
                { value: 'cine' as CinematicMode, label: 'Cine' },
                { value: 'normal' as CinematicMode, label: 'Normal' },
                { value: 'sport' as CinematicMode, label: 'Sport' },
              ]}
              onChange={(m) => state.setCinematicMode(m)}
            />
            <Segmented
              label="Gimbal Follow"
              value={state.gimbalMode}
              options={[
                { value: 'follow', label: 'Follow Horizon' },
                { value: 'fpv', label: 'FPV Roll' },
              ]}
              onChange={(g) => state.setGimbalMode(g)}
            />
            <ToggleRow
              label="Obstacle Sensing (APAS)"
              hint="Automatically brakes near walls & trees"
              checked={state.obstacleAvoidance}
              onChange={state.setObstacleAvoidance}
            />
            <ToggleRow
              label="Composition Grid"
              checked={state.compositionGrid}
              onChange={state.setCompositionGrid}
            />
          </>
        )}
      </div>

      {/* Camera, World & Assists */}
      <div className="flex flex-col gap-2">
        <SectionHeading title="View & World" />
        <Segmented
          label="Camera View"
          value={state.view}
          options={[
            { value: 'fpv', label: 'First Person' },
            { value: 'chase', label: 'Follow (3rd)' },
          ]}
          onChange={(v) => state.setView(v)}
        />
        <ToggleRow
          label="Breakable Glass"
          hint="Fast impacts shatter windows"
          checked={state.breakableGlass}
          onChange={state.setBreakableGlass}
        />
        <ToggleRow
          label="Invincible"
          hint="Bounce instead of disarming on hard hits"
          checked={state.invincible}
          onChange={state.setInvincible}
        />
        <ToggleRow
          label="Motor & Wind Audio"
          checked={state.sound}
          onChange={state.setSound}
        />
        {state.sound && (
          <RangeRow
            label="Master Volume"
            value={Math.round(state.soundVolume * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => state.setSoundVolume(v / 100)}
          />
        )}
      </div>

      {/* Collapsible Mobile & Touch */}
      <div className="rounded-xl border border-sidebar-border/80 bg-sidebar-accent/25">
        <button
          type="button"
          onClick={() => setTouchOpen((o) => !o)}
          aria-expanded={touchOpen}
          className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-medium text-sidebar-foreground/90"
        >
          <span>Mobile &amp; Touch Deck</span>
          <ChevronIcon open={touchOpen} />
        </button>
        {touchOpen && (
          <div className="flex flex-col gap-2.5 border-t border-sidebar-border/60 p-3">
            <Segmented
              label="Touch Controls"
              value={state.touchControls}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'on', label: 'On' },
                { value: 'off', label: 'Off' },
              ]}
              onChange={state.setTouchControls}
            />
            <Segmented
              label="Stick Layout"
              value={state.stickLayout}
              options={[
                { value: 'mode2', label: 'Mode 2' },
                { value: 'mode1', label: 'Mode 1' },
              ]}
              onChange={state.setStickLayout}
            />
            <Segmented
              label="Portrait UI"
              value={state.mobileLayout}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'deck', label: 'Deck (NDS)' },
                { value: 'overlay', label: 'Overlay' },
              ]}
              onChange={state.setMobileLayout}
            />
            <Segmented
              label="Grip Style"
              value={state.touchGrip}
              options={[
                { value: 'thumb', label: 'Thumb' },
                { value: 'pinch', label: 'Pinch' },
              ]}
              onChange={state.setTouchGrip}
            />
            <ToggleRow
              label="Center-Spring Throttle"
              checked={state.touchThrottleSpring === 'center'}
              onChange={(v) => state.setTouchThrottleSpring(v ? 'center' : 'held')}
            />
          </div>
        )}
      </div>

      {/* Compact Keybindings Cheat-Sheet */}
      <div className="flex flex-col gap-1.5 rounded-xl border border-sidebar-border/60 bg-sidebar-accent/20 p-3">
        <SectionHeading title="Controls" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-sidebar-foreground/70">
          <span><strong className="font-mono text-sidebar-foreground">W / S</strong> Throttle</span>
          <span><strong className="font-mono text-sidebar-foreground">↑ / ↓</strong> Pitch</span>
          <span><strong className="font-mono text-sidebar-foreground">A / D</strong> Yaw</span>
          <span><strong className="font-mono text-sidebar-foreground">← / →</strong> Roll</span>
          <span><strong className="font-mono text-sidebar-foreground">Space</strong> Arm</span>
          <span><strong className="font-mono text-sidebar-foreground">V / R</strong> View / Reset</span>
          <span><strong className="font-mono text-sidebar-foreground">M</strong> Mode</span>
          <span><strong className="font-mono text-sidebar-foreground">Esc</strong> Land</span>
        </div>
      </div>
    </div>
  )
}
