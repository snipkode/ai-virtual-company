import type { AgentRuntimeState } from '../../../shared/types';

interface AgentAvatarFaceProps {
  agent?: AgentRuntimeState;
  size?: number;
  isBoardUser?: boolean;
}

export function AgentAvatarFace({
  agent,
  size = 36,
  isBoardUser = false,
}: AgentAvatarFaceProps) {
  if (isBoardUser || !agent) {
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-full border border-cyan-400/60 bg-cyan-950/70 font-mono text-xs font-bold text-cyan-200"
        style={{ width: size, height: size }}
      >
        BO
      </div>
    );
  }

  const gender = agent.gender ?? 'male';
  const appearance = agent.appearance ?? {
    hairStyle: 'exec_sweep',
    outfitStyle: 'executive_suit',
    facialHair: 'none',
    glasses: 'none',
    eyeColor: '#1e293b',
    lipColor: '#b47b66',
    accessory: 'none',
  };
  const { skinColor, hairColor, shirtColor, accentColor } = agent;
  const isFemale = gender === 'female';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className="shrink-0 rounded-full border bg-slate-900 shadow-inner"
      style={{ borderColor: accentColor }}
      aria-label={`${agent.name} (${agent.title})`}
    >
      {/* Subtle radial department backdrop */}
      <circle cx="32" cy="32" r="31" fill="#0f172a" />
      <circle cx="32" cy="32" r="28" fill={accentColor} fillOpacity="0.14" />

      {/* Back Hair Layer (Long / Bob / Ponytail / Bun) */}
      {(appearance.hairStyle === 'wavy_long' ||
        appearance.hairStyle === 'bob_cut' ||
        appearance.hairStyle === 'asym_bob') && (
        <path
          d={
            appearance.hairStyle === 'wavy_long'
              ? 'M14 26 Q12 46 17 58 L47 58 Q52 46 50 26 Q48 12 32 12 Q16 12 14 26 Z'
              : 'M15 26 Q14 42 19 48 L45 48 Q50 42 49 26 Q47 12 32 12 Q17 12 15 26 Z'
          }
          fill={hairColor}
        />
      )}
      {appearance.hairStyle === 'sleek_bun' && (
        <circle cx="32" cy="11" r="7" fill={hairColor} />
      )}
      {appearance.hairStyle === 'high_ponytail' && (
        <>
          <path d="M36 10 Q52 14 50 38 Q44 30 41 18 Z" fill={hairColor} />
          <circle cx="38" cy="12" r="2.6" fill={accentColor} />
        </>
      )}

      {/* Shoulders & Outfit */}
      <path
        d={
          isFemale
            ? 'M12 64 C13 50 21 47 32 47 C43 47 51 50 52 64 Z'
            : 'M9 64 C10 49 19 46 32 46 C45 46 54 49 55 64 Z'
        }
        fill={shirtColor}
      />

      {/* Outfit Collar / Tie / Hoodie / Scarf Details */}
      {appearance.outfitStyle === 'executive_suit' && (
        <>
          <polygon points="25,47 32,60 39,47" fill="#f8fafc" />
          {!isFemale && <polygon points="30,48 34,48 33,62 31,62" fill={accentColor} />}
        </>
      )}
      {appearance.outfitStyle === 'smart_blazer' && (
        <polygon points="26,47 32,57 38,47" fill="#e2e8f0" />
      )}
      {appearance.outfitStyle === 'tech_hoodie' && (
        <>
          <line x1="32" y1="48" x2="32" y2="64" stroke="#cbd5e1" strokeWidth="1.6" />
          <line x1="28" y1="50" x2="28" y2="59" stroke={accentColor} strokeWidth="1.5" />
          <line x1="36" y1="50" x2="36" y2="59" stroke={accentColor} strokeWidth="1.5" />
        </>
      )}
      {appearance.outfitStyle === 'creative_turtleneck' && (
        <rect x="26" y="43" width="12" height="7" rx="2" fill="#1e293b" />
      )}
      {appearance.outfitStyle === 'tactical_vest' && (
        <>
          <rect x="20" y="48" width="6" height="16" fill="#09090b" />
          <rect x="38" y="48" width="6" height="16" fill="#09090b" />
          <rect x="20" y="48" width="6" height="3" fill={accentColor} />
          <rect x="38" y="48" width="6" height="3" fill={accentColor} />
        </>
      )}
      {appearance.accessory === 'scarf' && (
        <path
          d="M23 47 Q32 54 41 47 L38 56 Q32 59 26 56 Z"
          fill={accentColor}
          fillOpacity="0.9"
        />
      )}

      {/* Neck */}
      <rect x="27.5" y="40" width="9" height="9" rx="3" fill={skinColor} />

      {/* Ears & Earrings */}
      <ellipse cx="18.5" cy="30" rx="2.4" ry="4" fill={skinColor} />
      <ellipse cx="45.5" cy="30" rx="2.4" ry="4" fill={skinColor} />
      {appearance.accessory === 'earrings' && (
        <>
          <circle cx="18.2" cy="34.5" r="1.6" fill={accentColor} />
          <circle cx="45.8" cy="34.5" r="1.6" fill={accentColor} />
        </>
      )}

      {/* Head Contour */}
      <ellipse
        cx="32"
        cy="29"
        rx={isFemale ? 13 : 13.8}
        ry="15.5"
        fill={skinColor}
      />

      {/* Facial Hair (Male) */}
      {!isFemale && appearance.facialHair === 'beard' && (
        <path
          d="M19 31 Q19 45 32 46 Q45 45 45 31 Q42 36 32 36 Q22 36 19 31 Z"
          fill={hairColor}
        />
      )}
      {!isFemale && appearance.facialHair === 'stubble' && (
        <path
          d="M19.5 32 Q20 44.5 32 45.2 Q44 44.5 44.5 32 Q41 37 32 37 Q23 37 19.5 32 Z"
          fill="#1e293b"
          fillOpacity="0.28"
        />
      )}
      {!isFemale && appearance.facialHair === 'goatee' && (
        <path d="M27 38 Q32 46 37 38 Q32 41 27 38 Z" fill={hairColor} />
      )}

      {/* Top Hair Styles */}
      <path
        d={
          appearance.hairStyle === 'pompadour'
            ? 'M18 25 Q18 9 33 9 Q46 9 46 25 Q40 16 30 16 Q22 17 18 25 Z'
            : appearance.hairStyle === 'curly_fade'
              ? 'M18 24 Q17 11 25 11 Q32 8 39 11 Q47 11 46 24 Q39 18 32 19 Q25 18 18 24 Z'
              : appearance.hairStyle === 'asym_bob'
                ? 'M18 26 Q18 11 32 11 Q46 11 46 26 Q38 16 26 23 Z'
                : 'M18.5 25 Q19 11 32 11 Q45 11 45.5 25 Q39 17 32 17.5 Q25 17 18.5 25 Z'
        }
        fill={hairColor}
      />

      {/* Eyebrows */}
      <path
        d="M22.5 24 Q25.5 22.5 28.5 24"
        stroke={hairColor}
        strokeWidth={isFemale ? '1.4' : '2'}
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M35.5 24 Q38.5 22.5 41.5 24"
        stroke={hairColor}
        strokeWidth={isFemale ? '1.4' : '2'}
        fill="none"
        strokeLinecap="round"
      />

      {/* Eyes + Colored Iris + Catchlight */}
      <ellipse cx="25.8" cy="28.2" rx="2.8" ry={isFemale ? 2.4 : 2} fill="#f8fafc" />
      <ellipse cx="38.2" cy="28.2" rx="2.8" ry={isFemale ? 2.4 : 2} fill="#f8fafc" />
      <circle cx="25.8" cy="28.2" r="1.5" fill={appearance.eyeColor} />
      <circle cx="38.2" cy="28.2" r="1.5" fill={appearance.eyeColor} />
      <circle cx="25.8" cy="28.2" r="0.75" fill="#020617" />
      <circle cx="38.2" cy="28.2" r="0.75" fill="#020617" />
      <circle cx="26.4" cy="27.6" r="0.5" fill="#ffffff" />
      <circle cx="38.8" cy="27.6" r="0.5" fill="#ffffff" />

      {/* Subtle Nose */}
      <path
        d="M32 29 L31 33.5 L33.5 34"
        stroke="#0f172a"
        strokeOpacity="0.28"
        strokeWidth="1.2"
        fill="none"
        strokeLinecap="round"
      />

      {/* Mouth / Lips */}
      <path
        d="M28 38 Q32 40.5 36 38"
        stroke={appearance.lipColor}
        strokeWidth={isFemale ? '2.1' : '1.6'}
        fill="none"
        strokeLinecap="round"
      />

      {/* Glasses / Cyber Visor */}
      {appearance.glasses === 'round' && (
        <g stroke="#0f172a" strokeWidth="1.4" fill="none">
          <circle cx="25.8" cy="28.2" r="4.2" />
          <circle cx="38.2" cy="28.2" r="4.2" />
          <line x1="30" y1="28.2" x2="34" y2="28.2" />
        </g>
      )}
      {appearance.glasses === 'rectangular' && (
        <g stroke="#0f172a" strokeWidth="1.4" fill="none">
          <rect x="21.4" y="25" width="8.8" height="6" rx="1.2" />
          <rect x="33.8" y="25" width="8.8" height="6" rx="1.2" />
          <line x1="30.2" y1="27.8" x2="33.8" y2="27.8" />
        </g>
      )}
      {appearance.glasses === 'visor' && (
        <rect
          x="20"
          y="25"
          width="24"
          height="6"
          rx="2"
          fill="#38bdf8"
          fillOpacity="0.55"
          stroke="#0ea5e9"
          strokeWidth="1.1"
        />
      )}

      {/* Support Headset */}
      {appearance.accessory === 'headset' && (
        <>
          <path d="M18 28 A14 14 0 0 1 46 28" stroke="#94a3b8" strokeWidth="2" fill="none" />
          <rect x="15.5" y="26" width="4" height="7" rx="1.5" fill="#475569" />
          <path d="M17.5 32 Q20 39 27 39" stroke="#cbd5e1" strokeWidth="1.3" fill="none" />
        </>
      )}
    </svg>
  );
}
