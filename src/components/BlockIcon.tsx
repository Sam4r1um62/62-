import { BLOCK_CATALOG } from '../game/catalog';
import { PART_FACTION_META } from '../game/factions';
import { isHeatsinkBlock, isRamArmorBlock, isReactorBlock } from '../game/shipMath';
import type { BlockId, CustomBlockDef } from '../game/types';

interface BlockIconProps {
  blockId: BlockId;
  rot?: number;
  size?: number;
  paramValue?: number;
  customDef?: CustomBlockDef;
}

export function BlockIcon({ blockId, rot = 0, size = 36, paramValue, customDef }: BlockIconProps) {
  const def = BLOCK_CATALOG[blockId] ?? BLOCK_CATALOG.frame;
  const half = 18;
  const factionColor =
    blockId !== 'custom' && def.faction !== 'neutral'
      ? PART_FACTION_META[def.faction]?.color
      : undefined;

  const isWedge =
    blockId === 'angled' ||
    blockId === 'ram_armor' ||
    blockId === 'de_angled' ||
    blockId === 'us_ram';
  const isReactor = isReactorBlock(def) || blockId === 'reactor';
  const isHeatsink = isHeatsinkBlock(def) || blockId === 'heatsink';
  const isRam = isRamArmorBlock(def);
  const isRail = def.weaponKind === 'direct' && (def.projectileSpeed ?? 0) > 0;
  const isLaser = def.weaponKind === 'direct' && (def.projectileSpeed ?? 0) === 0;
  const isMissile = def.weaponKind === 'guided';
  const isPd = def.weaponKind === 'pd';
  const isChemical = def.weaponKind === 'chemical';
  const isTowed = Boolean(def.towedDecoyHp);
  const isRwr = blockId === 'rwr_pod' || (Boolean(def.rwrRange) && !def.radarRange && !def.irSensorRange);
  const isRadar = Boolean(def.radarRange);
  const isIr = Boolean(def.irSensorRange) && !def.radarRange;
  const isJammer = Boolean(def.jammerPower);
  const isEcm = Boolean(def.ecmCharges);
  const isGyro = Boolean(def.gyroTorque);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      className="select-none pointer-events-none block"
    >
      <g transform={`translate(${half}, ${half}) rotate(${rot * 90})`}>
        {blockId === 'custom' && customDef ? (
          <>
            {customDef.shape === 'wedge' ? (
              <polygon
                points="-16,-16 15,-6 15,6 -16,16"
                fill={customDef.color}
                stroke={customDef.accentColor}
                strokeWidth="1.6"
              />
            ) : customDef.shape === 'hex' ? (
              <polygon
                points="16,0 8,13.9 -8,13.9 -16,0 -8,-13.9 8,-13.9"
                fill={customDef.color}
                stroke={customDef.accentColor}
                strokeWidth="1.6"
              />
            ) : customDef.shape === 'hollow' ? (
              <>
                <rect x="-15" y="-15" width="30" height="30" fill={customDef.color} stroke={customDef.accentColor} strokeWidth="1.4" />
                <rect x="-7" y="-7" width="14" height="14" fill="#07090e" stroke={customDef.accentColor} strokeWidth="1.2" />
              </>
            ) : (
              <rect
                x="-15"
                y="-15"
                width="30"
                height="30"
                rx="2"
                fill={customDef.color}
                stroke={customDef.accentColor}
                strokeWidth="1.4"
              />
            )}
            {customDef.category === 'weapon' && customDef.weaponKind === 'guided' && (
              <>
                <polygon points="-7,-8 10,-5 -7,-2" fill={customDef.missileSeeker === 'arh' ? '#38bdf8' : customDef.missileSeeker === 'sarh' ? '#06b6d4' : '#ef4444'} />
                <polygon points="-7,2 10,5 -7,8" fill={customDef.missileSeeker === 'arh' ? '#7dd3fc' : customDef.missileSeeker === 'sarh' ? '#67e8f9' : '#f87171'} />
              </>
            )}
            {customDef.category === 'weapon' && customDef.weaponKind === 'direct' && (customDef.projectileSpeed ?? 0) > 0 && (
              <>
                <rect x="-4" y="-4.5" width="18" height="2.8" fill={customDef.accentColor} />
                <rect x="-4" y="1.7" width="18" height="2.8" fill={customDef.accentColor} />
              </>
            )}
            {customDef.category === 'weapon' && (customDef.weaponKind === 'pd' || (customDef.weaponKind === 'direct' && (customDef.projectileSpeed ?? 0) === 0)) && (
              <>
                <circle cx="0" cy="0" r="6" fill="#07090e" stroke={customDef.accentColor} strokeWidth="1.4" />
                <rect x="2" y="-2" width="11" height="4" fill={customDef.accentColor} />
              </>
            )}
            {customDef.category === 'weapon' && customDef.weaponKind === 'chemical' && (
              <>
                <circle cx="-3" cy="0" r="5" fill="#0f172a" stroke={customDef.accentColor} strokeWidth="1.2" />
                <rect x="-1" y="-2.2" width="15" height="4.4" fill={customDef.accentColor} />
              </>
            )}
            {customDef.category === 'thermal' && (
              <rect x="-11" y="-6" width="22" height="12" fill={customDef.accentColor} opacity="0.55" />
            )}
            {customDef.category === 'propulsion' && (
              <polygon points="-7,-5 12,-10 12,10 -7,5" fill={customDef.accentColor} opacity="0.88" />
            )}
            {customDef.category === 'avionics' && (
              <circle cx="0" cy="0" r="7" fill="none" stroke={customDef.accentColor} strokeWidth="1.6" strokeDasharray="5 3" />
            )}
          </>
        ) : isWedge ? (
          <>
            <polygon
              points="-16,-16 15,-6 15,6 -16,16"
              fill={def.color}
              stroke={def.accentColor}
              strokeWidth="1.5"
            />
            <line x1="-10" y1="-9" x2="10" y2="-3" stroke={isRam ? '#a5b4fc' : '#bae6fd'} strokeWidth="1" opacity="0.65" />
            {isRam && (
              <polygon points="-10,-6 4,-2 4,2 -10,6" fill="#4f46e5" opacity="0.45" />
            )}
          </>
        ) : def.isRadiator && def.isRetractable ? (
          <>
            <rect x="-15" y="-14" width="30" height="28" fill={def.color} stroke={def.accentColor} strokeWidth="1.2" opacity={paramValue === 0 ? 0.45 : 1} />
            <rect x="-12" y={paramValue === 0 ? -4 : -13} width="24" height={paramValue === 0 ? 8 : 26} fill={def.accentColor} opacity={paramValue === 0 ? 0.35 : 0.72} />
            <line x1="-12" y1="0" x2="12" y2="0" stroke="#06201e" strokeWidth="1.4" />
            <line x1="-4" y1="-12" x2="-4" y2="12" stroke="#06201e" strokeWidth="1" />
            <line x1="4" y1="-12" x2="4" y2="12" stroke="#06201e" strokeWidth="1" />
          </>
        ) : def.isRadiator ? (
          <>
            <rect x="-14" y="-11" width="28" height="22" fill={def.color} stroke={def.accentColor} strokeWidth="1.2" />
            <line x1="-10" y1="-5" x2="10" y2="-5" stroke={def.accentColor} strokeWidth="1.4" />
            <line x1="-10" y1="0" x2="10" y2="0" stroke={def.accentColor} strokeWidth="1.4" />
            <line x1="-10" y1="5" x2="10" y2="5" stroke={def.accentColor} strokeWidth="1.4" />
          </>
        ) : (
          <rect
            x="-15"
            y="-15"
            width="30"
            height="30"
            rx="2"
            fill={def.color}
            stroke={def.accentColor}
            strokeWidth="1.15"
            strokeOpacity="0.7"
          />
        )}

        {blockId === 'core' && (
          <>
            <circle cx="0" cy="0" r="8.5" fill="#0ea5e9" opacity="0.9" />
            <circle cx="0" cy="0" r="4" fill="#07090e" />
            <path d="M 10 0 L 14 -3 L 14 3 Z" fill="#e0f2fe" />
          </>
        )}

        {blockId === 'crew_pod' && (
          <>
            <rect x="-10" y="-10" width="20" height="20" rx="3" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="1.2" />
            <circle cx="-4" cy="-2" r="2.6" fill="#e0f2fe" />
            <circle cx="4" cy="-2" r="2.6" fill="#e0f2fe" />
            <path d="M -8 7 Q -4 2 0 7" fill="#bae6fd" />
            <path d="M 0 7 Q 4 2 8 7" fill="#bae6fd" />
          </>
        )}

        {(blockId === 'frame' || blockId === 'fr_frame') && (
          <>
            <line x1="-12" y1="-12" x2="12" y2="12" stroke={def.accentColor} strokeWidth="1.5" opacity="0.75" />
            <line x1="-12" y1="12" x2="12" y2="-12" stroke={def.accentColor} strokeWidth="1.5" opacity="0.75" />
          </>
        )}

        {blockId === 'fuel' && (
          <>
            <rect x="-9" y="-10" width="18" height="20" rx="3" fill="#0284c7" opacity="0.55" stroke="#38bdf8" strokeWidth="1" />
            <line x1="-9" y1="-3" x2="9" y2="-3" stroke="#bae6fd" strokeWidth="1" />
            <line x1="-9" y1="4" x2="9" y2="4" stroke="#bae6fd" strokeWidth="1" />
          </>
        )}

        {isReactor && blockId !== 'core' && (
          <>
            <circle cx="0" cy="0" r="9" fill="#0f172a" stroke={def.accentColor} strokeWidth="1.6" />
            <circle cx="0" cy="0" r="4" fill={def.accentColor} />
            <line x1="-11" y1="0" x2="11" y2="0" stroke={def.accentColor} strokeWidth="0.9" opacity="0.8" />
            <line x1="0" y1="-11" x2="0" y2="11" stroke={def.accentColor} strokeWidth="0.9" opacity="0.8" />
          </>
        )}

        {def.category === 'armor' && !isWedge && (
          <>
            {blockId === 'whipple' ? (
              <>
                <line x1="-12" y1="-7" x2="12" y2="-7" stroke="#cbd5e1" strokeWidth="1.4" />
                <line x1="-12" y1="7" x2="12" y2="7" stroke="#cbd5e1" strokeWidth="1.4" />
                <circle cx="-8" cy="0" r="1.4" fill="#94a3b8" />
                <circle cx="8" cy="0" r="1.4" fill="#94a3b8" />
              </>
            ) : blockId === 'reactive' || blockId === 'ru_armor' ? (
              <>
                <rect x="-11" y="-11" width="9" height="9" fill={def.accentColor} opacity="0.6" />
                <rect x="2" y="-11" width="9" height="9" fill={def.accentColor} opacity="0.6" />
                <rect x="-11" y="2" width="9" height="9" fill={def.accentColor} opacity="0.6" />
                <rect x="2" y="2" width="9" height="9" fill={def.accentColor} opacity="0.6" />
              </>
            ) : (
              <>
                <polygon points="-10,-10 10,-10 10,10 -10,10" fill="none" stroke={def.accentColor} strokeWidth="1.2" opacity="0.8" />
                <line x1="-10" y1="-10" x2="10" y2="10" stroke={def.accentColor} strokeWidth="1.2" opacity="0.6" />
                {isRam && <rect x="-5" y="-5" width="10" height="10" fill={def.accentColor} opacity="0.35" />}
              </>
            )}
          </>
        )}

        {isHeatsink && (
          <>
            <rect x="-9" y="-9" width="18" height="18" rx="2" fill="#0f172a" stroke={def.accentColor} strokeWidth="1.2" />
            <rect x="-4.5" y="-5.5" width="9" height="11" fill={def.accentColor} opacity="0.8" />
          </>
        )}

        {isChemical && (
          <>
            <rect x="-8" y="-6" width="11" height="12" rx="2" fill="#1e293b" stroke={def.accentColor} strokeWidth="1.1" />
            <rect x="1" y={blockId === 'howitzer' || blockId === 'ru_cannon' ? '-3.8' : '-2.2'} width="14" height={blockId === 'howitzer' || blockId === 'ru_cannon' ? '7.6' : '4.4'} fill={def.accentColor} />
          </>
        )}

        {isRail && (
          <>
            <rect x="-9" y="-6" width="10" height="12" fill="#0f172a" stroke={def.accentColor} strokeWidth="1.1" />
            <rect x="-4" y="-5" width="19" height="3" fill={def.accentColor} />
            <rect x="-4" y="2" width="19" height="3" fill={def.accentColor} />
          </>
        )}

        {isLaser && (
          <>
            <circle cx="-2" cy="0" r="6.5" fill="#083344" stroke={def.accentColor} strokeWidth="1.4" />
            <rect x="3" y="-2.2" width="12" height="4.4" fill={def.accentColor} />
            <circle cx="-2" cy="0" r="2.5" fill="#e0f2fe" />
          </>
        )}

        {isMissile && (
          <>
            <polygon points="-7,-9 10,-6 -7,-3" fill={def.accentColor} />
            <polygon points="-7,-2 10,0 -7,2" fill={def.accentColor} opacity="0.78" />
            <polygon points="-7,3 10,6 -7,9" fill={def.accentColor} />
            {(def.defaultSeekers?.length ?? 1) >= 2 && (
              <circle cx="9" cy="0" r="2.8" fill="#ffffff" stroke={def.accentColor} strokeWidth="1" />
            )}
            {(def.defaultSeekers?.length ?? 1) < 2 && def.missileSeeker === 'arh' && (
              <circle cx="9" cy="0" r="2.2" fill="#e0f2fe" />
            )}
            {(def.defaultSeekers?.length ?? 1) < 2 && def.missileSeeker === 'sarh' && (
              <path d="M 7 -5 L 13 0 L 7 5" fill="none" stroke="#cffafe" strokeWidth="1.2" />
            )}
          </>
        )}

        {isPd && (
          <>
            <circle cx="0" cy="0" r="7" fill="#064e3b" stroke={def.accentColor} strokeWidth="1.4" />
            <circle cx="0" cy="0" r="2.6" fill="#d1fae5" />
            <line x1="-10" y1="0" x2="10" y2="0" stroke={def.accentColor} strokeWidth="0.9" />
            <line x1="0" y1="-10" x2="0" y2="10" stroke={def.accentColor} strokeWidth="0.9" />
          </>
        )}

        {def.thrusterKind && def.thrusterKind !== 'rcs' && (
          <>
            <polygon
              points="-8,-5 12,-11 12,11 -8,5"
              fill={def.accentColor}
              opacity="0.9"
            />
            <line x1="12" y1="-7" x2="16" y2="-9" stroke={def.accentColor} strokeWidth="1.2" opacity="0.65" />
            <line x1="12" y1="0" x2="17" y2="0" stroke={def.accentColor} strokeWidth="1.2" opacity="0.65" />
            <line x1="12" y1="7" x2="16" y2="9" stroke={def.accentColor} strokeWidth="1.2" opacity="0.65" />
          </>
        )}

        {def.thrusterKind === 'rcs' && (
          <>
            <circle cx="0" cy="0" r="3.5" fill={def.accentColor} />
            <path d="M 0 -12 L -3 -6 L 3 -6 Z" fill={def.accentColor} />
            <path d="M 0 12 L -3 6 L 3 6 Z" fill={def.accentColor} />
            <path d="M -12 0 L -6 -3 L -6 3 Z" fill={def.accentColor} />
            <path d="M 12 0 L 6 -3 L 6 3 Z" fill={def.accentColor} />
          </>
        )}

        {isRadar && (
          <>
            <path d="M -5 -10 Q 9 0 -5 10" fill="none" stroke={def.accentColor} strokeWidth="2" />
            <path d="M 2 -6 Q 11 0 2 6" fill="none" stroke="#e0f2fe" strokeWidth="1.1" opacity="0.8" />
            <circle cx="-6" cy="0" r="2.2" fill={def.accentColor} />
          </>
        )}

        {isIr && (
          <>
            <circle cx="0" cy="0" r="8" fill="#1e0b1a" stroke={def.accentColor} strokeWidth="1.3" />
            <circle cx="0" cy="0" r="3.6" fill="#fbcfe8" />
          </>
        )}

        {isRwr && (
          <>
            <circle cx="0" cy="0" r="9.5" fill="none" stroke={def.accentColor} strokeWidth="1.3" strokeDasharray="4 3" />
            <circle cx="0" cy="0" r="5" fill="none" stroke="#f59e0b" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="2" fill="#fde047" />
          </>
        )}

        {isTowed && (
          <>
            <line x1="-11" y1="0" x2="5" y2="0" stroke={def.accentColor} strokeWidth="1.5" strokeDasharray="2.5 2" />
            <polygon points="11,0 4,-5 4,5" fill={def.accentColor} />
            <circle cx="-11" cy="0" r="2.6" fill="#f8fafc" />
          </>
        )}

        {isEcm && !isTowed && (
          <>
            <circle cx="-5" cy="-5" r="2.5" fill="#fbbf24" />
            <circle cx="5" cy="-5" r="2.5" fill="#fde68a" />
            <circle cx="-5" cy="5" r="2.5" fill="#fde68a" />
            <circle cx="5" cy="5" r="2.5" fill="#fbbf24" />
          </>
        )}

        {isJammer && (
          <>
            <circle cx="0" cy="0" r="4" fill={def.accentColor} />
            <path d="M -8 -7 A 10 10 0 0 0 -8 7" fill="none" stroke={def.accentColor} strokeWidth="1.6" />
            <path d="M 8 -7 A 10 10 0 0 1 8 7" fill="none" stroke={def.accentColor} strokeWidth="1.6" />
            <path d="M -12 -10 A 15 15 0 0 0 -12 10" fill="none" stroke="#f3e8ff" strokeWidth="1.1" opacity="0.65" />
            <path d="M 12 -10 A 15 15 0 0 1 12 10" fill="none" stroke="#f3e8ff" strokeWidth="1.1" opacity="0.65" />
          </>
        )}

        {isGyro && (
          <>
            <circle cx="0" cy="0" r="9.5" fill="none" stroke={def.accentColor} strokeWidth="2" strokeDasharray="8 4" />
            <circle cx="0" cy="0" r="3" fill="#ecfccb" />
          </>
        )}
      </g>

      {factionColor && (
        <rect
          x="2.5"
          y="2.5"
          width="5.5"
          height="5.5"
          rx="1"
          fill={factionColor}
          stroke="#07090e"
          strokeWidth="0.8"
        />
      )}
    </svg>
  );
}
