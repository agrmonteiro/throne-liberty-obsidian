import React, { useState } from 'react'
import {
  getMasteryNodePolarPos,
  masteryCategoryColor,
  type OfficialMasteryNode,
  type OfficialMasteryWeapon,
} from '../engine/masteryCatalog'

interface Props {
  weapon: OfficialMasteryWeapon
  nodeLevels: Record<number, number>
  onChangeLevel: (nodeNumber: number, nextLevel: number) => void
  onClearAll: () => void
}

const SIZE = 460
const CX = SIZE / 2
const CY = SIZE / 2
const UNIT_R = 148

export function MasteryTreeInteractive({
  weapon,
  nodeLevels,
  onChangeLevel,
  onClearAll,
}: Props): React.ReactElement {
  const [hovered, setHovered] = useState<OfficialMasteryNode | null>(null)

  const totalPoints = Object.values(nodeLevels).reduce((acc, v) => acc + (v > 0 ? v : 0), 0)
  const activeNodes = Object.values(nodeLevels).filter((v) => v > 0).length

  function handleNodeClick(e: React.MouseEvent, node: OfficialMasteryNode) {
    e.preventDefault()
    const cur = nodeLevels[node.nodeNumber] ?? 0
    if (e.shiftKey) {
      onChangeLevel(node.nodeNumber, cur >= node.maxLevel ? 0 : node.maxLevel)
    } else {
      onChangeLevel(node.nodeNumber, cur >= node.maxLevel ? 0 : cur + 1)
    }
  }

  function handleNodeContext(e: React.MouseEvent, node: OfficialMasteryNode) {
    e.preventDefault()
    const cur = nodeLevels[node.nodeNumber] ?? 0
    if (e.shiftKey) {
      onChangeLevel(node.nodeNumber, 0)
    } else {
      onChangeLevel(node.nodeNumber, Math.max(0, cur - 1))
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <div style={{ fontSize: '0.72rem', color: 'var(--text-soft)' }}>
          <strong style={{ color: '#f0cc55' }}>{weapon.namePt}</strong> ·{' '}
          <span className="font-mono" style={{ color: '#3dd68c', fontWeight: 700 }}>{totalPoints} pts</span>{' '}
          ({activeNodes}/40 nós)
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>
            Clique: +1 · Shift+Clique: 10/0 · Dir.: -1
          </span>
          {totalPoints > 0 && (
            <button
              className="tl-btn-ghost"
              onClick={onClearAll}
              style={{ fontSize: '0.64rem', padding: '0.12rem 0.45rem', color: '#fca5a5' }}
            >
              Zerar árvore
            </button>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', background: 'rgba(10,12,18,0.85)', borderRadius: 10, border: '1px solid rgba(255,255,255,0.08)', padding: '0.5rem' }}>
        <svg
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          style={{ maxWidth: '100%', height: 'auto', userSelect: 'none' }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Anéis guia */}
          {[0.41, 0.705, 1.0].map((f, idx) => (
            <circle
              key={idx}
              cx={CX}
              cy={CY}
              r={UNIT_R * f}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth={1.2}
            />
          ))}

          {/* Eixos dos 4 quadrantes */}
          <line x1={CX} y1={CY - UNIT_R * 1.02} x2={CX} y2={CY + UNIT_R * 1.02} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />
          <line x1={CX - UNIT_R * 1.02} y1={CY} x2={CX + UNIT_R * 1.02} y2={CY} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />

          {/* Rótulos dos 4 quadrantes */}
          <text x={CX + 98} y={CY - 125} fill="rgba(239,68,68,0.55)" fontSize={10} fontWeight={700} textAnchor="middle">ATAQUE</text>
          <text x={CX + 98} y={CY + 135} fill="rgba(245,158,11,0.55)" fontSize={10} fontWeight={700} textAnchor="middle">SUPORTE</text>
          <text x={CX - 98} y={CY + 135} fill="rgba(56,189,248,0.55)" fontSize={10} fontWeight={700} textAnchor="middle">DEFESA</text>
          <text x={CX - 98} y={CY - 125} fill="rgba(192,132,252,0.55)" fontSize={10} fontWeight={700} textAnchor="middle">TÁTICA</text>

          {/* Centro */}
          <circle cx={CX} cy={CY} r={24} fill="rgba(212,175,55,0.12)" stroke="rgba(212,175,55,0.45)" strokeWidth={1.5} />
          <text x={CX} y={CY + 3} fill="#f0cc55" fontSize={10} fontWeight={800} textAnchor="middle">
            {weapon.namePt.slice(0, 8)}
          </text>

          {/* 40 nós oficiais */}
          {weapon.nodes.map((node) => {
            const { x, y, isDiamond } = getMasteryNodePolarPos(node.ring, node.slotIndex, CX, CY, UNIT_R)
            const lvl = nodeLevels[node.nodeNumber] ?? 0
            const active = lvl > 0
            const isHero = node.ring === 4
            const col = masteryCategoryColor(node.category)
            const r = isHero ? 16 : isDiamond ? 13 : 11
            const isHov = hovered?.nodeNumber === node.nodeNumber

            return (
              <g
                key={node.nodeNumber}
                style={{ cursor: 'pointer' }}
                onClick={(e) => handleNodeClick(e, node)}
                onContextMenu={(e) => handleNodeContext(e, node)}
                onMouseEnter={() => setHovered(node)}
                onMouseLeave={() => setHovered((cur) => (cur?.nodeNumber === node.nodeNumber ? null : cur))}
              >
                {active && (
                  <circle
                    cx={x}
                    cy={y}
                    r={r + 4}
                    fill="none"
                    stroke={col}
                    strokeOpacity={0.45}
                    strokeWidth={2}
                  />
                )}
                {isDiamond ? (
                  <polygon
                    points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`}
                    fill={active ? col : '#181c27'}
                    fillOpacity={active ? 0.35 : 0.95}
                    stroke={isHov ? '#ffffff' : active ? col : 'rgba(255,255,255,0.22)'}
                    strokeWidth={isHov ? 2 : 1.4}
                  />
                ) : (
                  <circle
                    cx={x}
                    cy={y}
                    r={r}
                    fill={active ? col : '#181c27'}
                    fillOpacity={active ? 0.35 : 0.95}
                    stroke={isHov ? '#ffffff' : active ? col : 'rgba(255,255,255,0.22)'}
                    strokeWidth={isHov ? 2 : 1.4}
                  />
                )}
                <text
                  x={x}
                  y={y + 3.5}
                  textAnchor="middle"
                  fontSize={isHero ? 10 : 9}
                  fontWeight={800}
                  fill={active ? '#ffffff' : '#64748b'}
                >
                  {active ? lvl : '·'}
                </text>
              </g>
            )
          })}
        </svg>

        {/* Tooltip fixo do nó sob o cursor */}
        <div
          style={{
            width: '100%',
            minHeight: 54,
            marginTop: 4,
            padding: '0.45rem 0.65rem',
            borderRadius: 6,
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.07)',
            fontSize: '0.71rem',
          }}
        >
          {hovered ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <strong style={{ color: '#f0cc55' }}>{hovered.namePt}</strong>
                <span style={{ fontSize: '0.64rem', color: hovered.weaponActivatedOnly ? '#fbbf24' : '#3dd68c', fontWeight: 700 }}>
                  {hovered.weaponActivatedOnly ? '⚡ Só com arma ativa' : '✓ Sempre ativo (2 armas)'} · Nv. {nodeLevels[hovered.nodeNumber] ?? 0}/{hovered.maxLevel}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 3, color: '#cbd5e1' }}>
                {(hovered.levels[String(Math.max(1, nodeLevels[hovered.nodeNumber] ?? hovered.maxLevel))] ?? []).map((st, i) => (
                  <span key={i} className="font-mono" style={{ color: st.value < 0 ? '#f87171' : '#3dd68c', fontWeight: 600 }}>
                    {st.labelPt}: {st.value > 0 ? '+' : ''}{st.value}{st.isPct ? '%' : ''}
                    {(nodeLevels[hovered.nodeNumber] ?? 0) === 0 ? ' (Nv.10)' : ''}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>
              Passe o mouse sobre qualquer nó da árvore para ver o bônus oficial (Nv. 1–10) e se ativa sempre ou só com a arma empunhada.
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
