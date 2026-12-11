import React from 'react';
import { AssistantState } from '../types/jarvis';

interface ArcReactorProps {
  state: AssistantState;
  audioLevel: number; // 0..1 real RMS amplitude
  executionProgress?: number; // 0..100 when EXECUTING
  liveConnected: boolean;
  wakeWordActive?: boolean;
  statusDetail?: string;
}

const STATE_META: Record<
  AssistantState,
  {
    label: string;
    primary: string;
    secondary: string;
    glow: string;
    subtext: string;
  }
> = {
  IDLE: {
    label: 'Standby · Ready',
    primary: '#38BDF8',
    secondary: '#0EA5E9',
    glow: 'rgba(56, 189, 248, 0.35)',
    subtext: 'Use Start Live Voice or Hey Jarvis below',
  },
  LISTENING: {
    label: 'Listening · Live Mic',
    primary: '#22D3EE',
    secondary: '#06B6D4',
    glow: 'rgba(34, 211, 238, 0.55)',
    subtext: 'Capturing active voice input',
  },
  THINKING: {
    label: 'Processing · Analyzing',
    primary: '#60A5FA',
    secondary: '#38BDF8',
    glow: 'rgba(96, 165, 250, 0.5)',
    subtext: 'Evaluating intent and verifying tools',
  },
  SPEAKING: {
    label: 'Speaking · Audio Out',
    primary: '#67E8F9',
    secondary: '#38BDF8',
    glow: 'rgba(103, 232, 249, 0.6)',
    subtext: 'Streaming synchronized audio output',
  },
  EXECUTING: {
    label: 'Executing Task',
    primary: '#F59E0B',
    secondary: '#38BDF8',
    glow: 'rgba(245, 158, 11, 0.45)',
    subtext: 'Tracking verified operation steps',
  },
  ERROR: {
    label: 'Attention Required',
    primary: '#F43F5E',
    secondary: '#FB7185',
    glow: 'rgba(244, 63, 94, 0.48)',
    subtext: 'Inspect status details below',
  },
  SLEEPING: {
    label: 'Sleep Mode',
    primary: '#475569',
    secondary: '#334155',
    glow: 'rgba(71, 85, 105, 0.22)',
    subtext: 'Low-power standby · Say "Hey Jarvis" to wake',
  },
};

export const ArcReactor: React.FC<ArcReactorProps> = ({
  state,
  audioLevel,
  executionProgress = 0,
  liveConnected,
  wakeWordActive = false,
  statusDetail,
}) => {
  const meta = STATE_META[state];
  const clampedAudio = Math.max(0, Math.min(1, audioLevel));
  const coreScale =
    state === 'LISTENING' || state === 'SPEAKING'
      ? 1 + clampedAudio * 0.16
      : 1;

  const isFast = state === 'THINKING' || state === 'EXECUTING';
  const isSleeping = state === 'SLEEPING';
  const progressCircumference = 2 * Math.PI * 136;
  const progressOffset =
    progressCircumference - (Math.max(0, Math.min(100, executionProgress)) / 100) * progressCircumference;

  // 24 radial waveform/mechanical segments around the core
  const radialTicks = Array.from({ length: 24 }, (_, idx) => {
    const angle = idx * 15;
    const waveBoost =
      state === 'LISTENING' || state === 'SPEAKING'
        ? Math.sin(idx * 0.9 + clampedAudio * 12) * 8 * clampedAudio + clampedAudio * 10
        : 0;
    const len = 10 + Math.max(0, waveBoost);
    return { angle, len, idx };
  });

  // 10 classic Mark-style copper/cyan electromagnetic coil wedges
  const coilWedges = Array.from({ length: 10 }, (_, idx) => idx * 36);

  return (
    <div
      data-testid="arc-reactor"
      data-state={state}
      className="relative flex flex-col items-center justify-center select-none"
    >
      <div
        role="img"
        aria-label={`J.A.R.V.I.S. Arc Reactor status: ${meta.label}`}
        className="relative flex items-center justify-center rounded-full p-2"
      >
        {/* Subtle radial atmospheric halo */}
        <div
          className="pointer-events-none absolute inset-4 rounded-full blur-2xl transition-opacity duration-300"
          style={{
            background: `radial-gradient(circle, ${meta.glow} 0%, transparent 72%)`,
            opacity: isSleeping ? 0.35 : 0.75 + clampedAudio * 0.25,
          }}
        />

        <svg
          viewBox="0 0 320 320"
          className="relative h-64 w-64 sm:h-72 sm:w-72 md:h-80 md:w-80 overflow-visible"
          role="img"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="jarvisCoreGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F0F9FF" stopOpacity={isSleeping ? '0.35' : '0.98'} />
              <stop offset="32%" stopColor={meta.primary} stopOpacity={isSleeping ? '0.35' : '0.92'} />
              <stop offset="72%" stopColor={meta.secondary} stopOpacity="0.28" />
              <stop offset="100%" stopColor="#050811" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="ringAccentGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={meta.primary} stopOpacity="0.95" />
              <stop offset="50%" stopColor={meta.secondary} stopOpacity="0.3" />
              <stop offset="100%" stopColor={meta.primary} stopOpacity="0.9" />
            </linearGradient>
          </defs>

          {/* Outer precision calibration ring */}
          <circle
            cx="160"
            cy="160"
            r="150"
            fill="none"
            stroke="rgba(56, 189, 248, 0.14)"
            strokeWidth="1"
          />
          <circle
            cx="160"
            cy="160"
            r="142"
            fill="none"
            stroke={meta.primary}
            strokeOpacity={isSleeping ? 0.2 : 0.45}
            strokeWidth="1.5"
            strokeDasharray="18 8 4 8"
            className={
              isSleeping
                ? ''
                : isFast
                ? 'origin-center animate-reactor-fast-cw'
                : 'origin-center animate-reactor-cw'
            }
          />

          {/* Execution progress ring (real progress percentage) */}
          {state === 'EXECUTING' && (
            <circle
              cx="160"
              cy="160"
              r="136"
              fill="none"
              stroke="#F59E0B"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={progressCircumference}
              strokeDashoffset={progressOffset}
              transform="rotate(-90 160 160)"
              className="transition-all duration-300"
            />
          )}

          {/* Counter-rotating segmented mechanical aperture ring */}
          <g
            className={
              isSleeping
                ? ''
                : isFast
                ? 'origin-center animate-reactor-fast-ccw'
                : 'origin-center animate-reactor-ccw'
            }
          >
            <circle
              cx="160"
              cy="160"
              r="122"
              fill="none"
              stroke="url(#ringAccentGrad)"
              strokeWidth="4"
              strokeDasharray="42 14 16 14"
              opacity={isSleeping ? 0.28 : 0.85}
            />
            {coilWedges.map((angle) => (
              <g key={angle} transform={`rotate(${angle} 160 160)`}>
                <rect
                  x="154"
                  y="44"
                  width="12"
                  height="22"
                  rx="2"
                  fill="#0B1325"
                  stroke={meta.primary}
                  strokeOpacity={isSleeping ? 0.25 : 0.72}
                  strokeWidth="1.2"
                />
                <line
                  x1="160"
                  y1="47"
                  x2="160"
                  y2="63"
                  stroke={meta.primary}
                  strokeOpacity={isSleeping ? 0.2 : 0.9}
                  strokeWidth="1.5"
                />
              </g>
            ))}
          </g>

          {/* Audio-reactive radial equalizer ticks */}
          <g>
            {radialTicks.map(({ angle, len, idx }) => (
              <line
                key={idx}
                x1="160"
                y1={84 - len * 0.45}
                x2="160"
                y2={84 + len * 0.55}
                stroke={meta.primary}
                strokeOpacity={isSleeping ? 0.2 : 0.5 + clampedAudio * 0.5}
                strokeWidth={idx % 3 === 0 ? '2.2' : '1.2'}
                strokeLinecap="round"
                transform={`rotate(${angle} 160 160)`}
              />
            ))}
          </g>

          {/* Inner structural housing */}
          <circle
            cx="160"
            cy="160"
            r="68"
            fill="#070D1C"
            stroke={meta.primary}
            strokeOpacity={isSleeping ? 0.25 : 0.65}
            strokeWidth="2"
          />

          {/* Dynamic energy core */}
          <g
            style={{
              transform: `scale(${coreScale})`,
              transformOrigin: '160px 160px',
              transition: 'transform 90ms ease-out',
            }}
          >
            <circle
              cx="160"
              cy="160"
              r="58"
              fill="url(#jarvisCoreGrad)"
              className={state === 'IDLE' ? 'origin-center animate-reactor-breathe' : ''}
            />
            {/* Geometric Stark-inspired triangular inner core lattice */}
            <polygon
              points="160,118 196,181 124,181"
              fill="none"
              stroke="#E0F2FE"
              strokeOpacity={isSleeping ? 0.22 : 0.85}
              strokeWidth="1.8"
            />
            <polygon
              points="160,130 185,174 135,174"
              fill={meta.primary}
              fillOpacity={isSleeping ? 0.12 : 0.26}
              stroke="#F0F9FF"
              strokeOpacity={isSleeping ? 0.2 : 0.9}
              strokeWidth="1.2"
            />
            <circle
              cx="160"
              cy="160"
              r="14"
              fill="#F8FAFC"
              fillOpacity={isSleeping ? 0.25 : 0.92}
            />
          </g>

          {/* Thinking / Scanning sweep overlay */}
          {state === 'THINKING' && (
            <clipPath id="coreClip">
              <circle cx="160" cy="160" r="120" />
            </clipPath>
          )}
          {state === 'THINKING' && (
            <g clipPath="url(#coreClip)">
              <rect
                x="40"
                y="148"
                width="240"
                height="24"
                fill={meta.primary}
                fillOpacity="0.22"
                className="animate-scan-sweep"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Honest, explicit state readout (text + semantic tone, zero pill boxes) */}
      <div className="mt-3 text-center">
        <div className="flex items-center justify-center gap-2 font-display text-base font-semibold tracking-wide text-slate-100">
          <span style={{ color: meta.primary }}>{meta.label}</span>
          {state === 'EXECUTING' && (
            <span className="font-mono text-sm tabular-nums text-amber-400">
              {executionProgress}%
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-400">
          {statusDetail || meta.subtext}
        </p>
        <div className="mt-2 flex items-center justify-center gap-3 text-xs font-mono tabular-nums text-slate-400">
          <span>
            Live Voice:{' '}
            <strong className={liveConnected ? 'text-emerald-400 font-medium' : 'text-slate-300 font-medium'}>
              {liveConnected ? 'ON' : 'OFF'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Hey Jarvis:{' '}
            <strong className={wakeWordActive ? 'text-cyan-300 font-medium' : 'text-slate-300 font-medium'}>
              {wakeWordActive ? 'ON' : 'OFF'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Signal: <strong className="text-sky-300 font-medium">{Math.round(clampedAudio * 100)}%</strong>
          </span>
        </div>
      </div>
    </div>
  );
};
