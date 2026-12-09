import { OFFICE_BOUNDS, OFFICE_WALLS, OFFICE_ZONES } from '../../../shared/officeLayout';
import type { AgentRuntimeState } from '../../../shared/types';

interface Office2DViewProps {
  agents: AgentRuntimeState[];
  selectedAgentId: string | null;
  activeZone?: string | null;
  onSelectAgent: (id: string) => void;
}

const ACTIVITY_COLORS: Record<string, string> = {
  working: '#34d399',
  walking: '#38bdf8',
  reviewing: '#a78bfa',
  deploying: '#38bdf8',
  meeting: '#fbbf24',
  break: '#64748b',
  idle: '#64748b',
};

/** Lightweight 2D top-down floor plan: same agent/zone data, no WebGL. */
export function Office2DView({
  agents,
  selectedAgentId,
  activeZone,
  onSelectAgent,
}: Office2DViewProps) {
  const now = Date.now();
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[#050a14] p-2">
      <svg
        viewBox="-21 -15.5 42 31"
        className="h-full w-full"
        role="img"
        aria-label="Office floor plan (2D)"
      >
        <rect
          x={OFFICE_BOUNDS.minX}
          y={OFFICE_BOUNDS.minZ}
          width={OFFICE_BOUNDS.maxX - OFFICE_BOUNDS.minX}
          height={OFFICE_BOUNDS.maxZ - OFFICE_BOUNDS.minZ}
          fill="#0b1220"
          stroke="#1e293b"
          strokeWidth={0.15}
        />
        {OFFICE_ZONES.map((zone) => (
          <g key={zone.id}>
            <rect
              x={zone.x1}
              y={zone.z1}
              width={zone.x2 - zone.x1}
              height={zone.z2 - zone.z1}
              fill={zone.floorColor}
              opacity={0.55}
              stroke={activeZone === zone.id ? '#22d3ee' : '#1e293b'}
              strokeWidth={activeZone === zone.id ? 0.22 : 0.08}
            />
            <text
              x={(zone.x1 + zone.x2) / 2}
              y={zone.z1 + 0.85}
              textAnchor="middle"
              fontSize={0.52}
              fill="#94a3b8"
              fontFamily="monospace"
            >
              {zone.label.length > 18 ? `${zone.label.slice(0, 17)}…` : zone.label}
            </text>
          </g>
        ))}
        {OFFICE_WALLS.map((wall) => (
          <rect
            key={wall.id}
            x={wall.x - wall.width / 2}
            y={wall.z - wall.depth / 2}
            width={wall.width}
            height={wall.depth}
            fill={wall.glass ? '#155e75' : '#475569'}
            opacity={wall.glass ? 0.65 : 0.95}
          />
        ))}
        {agents.map((agent) => {
          const initials = agent.name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((s) => s[0]?.toUpperCase() ?? '')
            .join('');
          const selected = agent.id === selectedAgentId;
          const showLabel =
            selected ||
            agent.activity === 'working' ||
            agent.activity === 'reviewing' ||
            agent.activity === 'deploying';
          const speech =
            agent.speechBubble && agent.speechExpiresAt > now ? agent.speechBubble : null;
          const bubbleText = speech && speech.length > 34 ? `${speech.slice(0, 33)}…` : speech;
          const bubbleWidth = bubbleText ? Math.max(2.8, bubbleText.length * 0.27) : 0;
          return (
            <g
              key={agent.id}
              transform={`translate(${agent.position.x} ${agent.position.z})`}
              onClick={() => onSelectAgent(agent.id)}
              style={{ cursor: 'pointer' }}
            >
              <title>{`${agent.name} — ${agent.activity}${agent.statusNote ? ` · ${agent.statusNote}` : ''}`}</title>
              {selected && (
                <circle
                  r={1.05}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={0.14}
                  strokeDasharray="0.35 0.22"
                  className="animate-pulse"
                />
              )}
              <circle
                r={0.58}
                fill={agent.accentColor ?? '#38bdf8'}
                stroke={selected ? '#22d3ee' : '#e2e8f0'}
                strokeWidth={selected ? 0.16 : 0.07}
              />
              <text
                textAnchor="middle"
                dy={0.18}
                fontSize={0.5}
                fontWeight={700}
                fill="#020617"
              >
                {initials}
              </text>
              <circle
                cx={0.48}
                cy={-0.48}
                r={0.17}
                fill={ACTIVITY_COLORS[agent.activity] ?? '#64748b'}
                stroke="#020617"
                strokeWidth={0.06}
              />
              {showLabel && (
                <text textAnchor="middle" y={-0.85} fontSize={0.42} fill="#cbd5e1">
                  {agent.name}
                </text>
              )}
              {bubbleText && (
                <g transform="translate(0 -1.55)">
                  <rect
                    x={-bubbleWidth / 2}
                    y={-0.42}
                    width={bubbleWidth}
                    height={0.78}
                    rx={0.18}
                    fill="#0f172a"
                    stroke={agent.accentColor ?? '#38bdf8'}
                    strokeWidth={0.06}
                    opacity={0.95}
                  />
                  <text textAnchor="middle" y={0.12} fontSize={0.42} fill="#e2e8f0">
                    {bubbleText}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
