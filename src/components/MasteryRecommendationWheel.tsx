import React, { useState } from 'react'
import {
  getMasteryNodePolarPos,
  masteryCategoryColor,
  type OfficialMasteryNode,
  type OfficialMasteryWeapon,
} from '../engine/masteryCatalog'
import type { MasteryNodeAdvice } from '../engine/completeBuildAdvisor'

interface Props {
  weapon: OfficialMasteryWeapon
  recommendedNodes: MasteryNodeAdvice[]
  isEn?: boolean
}

const SIZE = 360
const CX = SIZE / 2
const CY = SIZE / 2
const UNIT_R = 114

export function MasteryRecommendationWheel({
  weapon,
  recommendedNodes,
  isEn = false,
}: Props): React.ReactElement {
  const [focusedNodeNumber, setFocusedNodeNumber] = useState<number | null>(
    recommendedNodes[0]?.nodeNumber ?? null,
  )

  const recIndexByNode = new Map<number, number>()
  const recByNode = new Map<number, MasteryNodeAdvice>()
  recommendedNodes.forEach((n, idx) => {
    recIndexByNode.set(n.nodeNumber, idx + 1)
    recByNode.set(n.nodeNumber, n)
  })

  const focusedRec = focusedNodeNumber != null ? recByNode.get(focusedNodeNumber) ?? null : null
  const focusedRaw: OfficialMasteryNode | null =
    focusedNodeNumber != null
      ? weapon.nodes.find((n) => n.nodeNumber === focusedNodeNumber) ?? null
      : null

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '0.75rem 0.85rem',
        borderRadius: 10,
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      {/* Cabeçalho da Arma */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#f0cc55' }}>
          🌳 {isEn ? weapon.nameEn : weapon.namePt}
        </div>
        <div style={{ display: 'flex', gap: 8, fontSize: '0.62rem', color: 'var(--text-muted)' }}>
          <span>
            <span style={{ color: '#f0cc55', fontWeight: 800 }}>● 1–{recommendedNodes.length}</span>{' '}
            {isEn ? 'Priority nodes' : 'Nós prioritários'}
          </span>
          <span>
            <span style={{ color: '#3dd68c', fontWeight: 800 }}>✓</span>{' '}
            {isEn ? 'Already active' : 'Já ativo no char'}
          </span>
        </div>
      </div>

      {/* Roda Visual idêntica à do jogo */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          background: 'radial-gradient(circle at center, rgba(28,32,48,0.85) 0%, rgba(10,12,18,0.95) 75%)',
          borderRadius: 10,
          border: '1px solid rgba(255,255,255,0.08)',
          padding: '0.4rem',
        }}
      >
        <svg
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          style={{ maxWidth: '100%', height: 'auto', userSelect: 'none' }}
        >
          {/* Setores sutis dos 4 quadrantes */}
          <path d={`M ${CX} ${CY} L ${CX} ${CY - UNIT_R * 1.15} A ${UNIT_R * 1.15} ${UNIT_R * 1.15} 0 0 1 ${CX + UNIT_R * 1.15} ${CY} Z`} fill="rgba(239,68,68,0.045)" />
          <path d={`M ${CX} ${CY} L ${CX + UNIT_R * 1.15} ${CY} A ${UNIT_R * 1.15} ${UNIT_R * 1.15} 0 0 1 ${CX} ${CY + UNIT_R * 1.15} Z`} fill="rgba(245,158,11,0.045)" />
          <path d={`M ${CX} ${CY} L ${CX} ${CY + UNIT_R * 1.15} A ${UNIT_R * 1.15} ${UNIT_R * 1.15} 0 0 1 ${CX - UNIT_R * 1.15} ${CY} Z`} fill="rgba(56,189,248,0.045)" />
          <path d={`M ${CX} ${CY} L ${CX - UNIT_R * 1.15} ${CY} A ${UNIT_R * 1.15} ${UNIT_R * 1.15} 0 0 1 ${CX} ${CY - UNIT_R * 1.15} Z`} fill="rgba(192,132,252,0.045)" />

          {/* 3 Anéis concêntricos */}
          {[
            { f: 0.41, stroke: 'rgba(148,163,184,0.22)' },
            { f: 0.705, stroke: 'rgba(52,211,153,0.26)' },
            { f: 1.0, stroke: 'rgba(96,165,250,0.3)' },
          ].map((ringDef, idx) => (
            <circle
              key={idx}
              cx={CX}
              cy={CY}
              r={UNIT_R * ringDef.f}
              fill="none"
              stroke={ringDef.stroke}
              strokeWidth={1.3}
            />
          ))}

          {/* Eixos N/S e L/O */}
          <line x1={CX} y1={CY - UNIT_R * 1.04} x2={CX} y2={CY + UNIT_R * 1.04} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
          <line x1={CX - UNIT_R * 1.04} y1={CY} x2={CX + UNIT_R * 1.04} y2={CY} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />

          {/* Rótulos dos 4 quadrantes (iguais ao jogo) */}
          <text x={CX + 82} y={CY - 122} fill="#f87171" fontSize={9.5} fontWeight={800} textAnchor="middle">
            {isEn ? 'ATTACK' : 'ATAQUE'}
          </text>
          <text x={CX + 82} y={CY + 132} fill="#fbbf24" fontSize={9.5} fontWeight={800} textAnchor="middle">
            {isEn ? 'SUPPORT' : 'SUPORTE'}
          </text>
          <text x={CX - 82} y={CY + 132} fill="#38bdf8" fontSize={9.5} fontWeight={800} textAnchor="middle">
            {isEn ? 'DEFENSE' : 'DEFESA'}
          </text>
          <text x={CX - 82} y={CY - 122} fill="#c084fc" fontSize={9.5} fontWeight={800} textAnchor="middle">
            {isEn ? 'TACTICS' : 'TÁTICA'}
          </text>

          {/* Centro */}
          <circle cx={CX} cy={CY} r={20} fill="rgba(212,175,55,0.12)" stroke="rgba(212,175,55,0.45)" strokeWidth={1.4} />
          <text x={CX} y={CY + 3} fill="#f0cc55" fontSize={8.5} fontWeight={800} textAnchor="middle">
            {(isEn ? weapon.nameEn : weapon.namePt).slice(0, 7)}
          </text>

          {/* 40 nós oficiais */}
          {weapon.nodes.map((node) => {
            const { x, y, isDiamond } = getMasteryNodePolarPos(node.ring, node.slotIndex, CX, CY, UNIT_R)
            const rank = recIndexByNode.get(node.nodeNumber)
            const rec = recByNode.get(node.nodeNumber)
            const isRec = rank != null
            const isFocused = focusedNodeNumber === node.nodeNumber
            const isHero = node.ring === 4
            const col = masteryCategoryColor(node.category)
            const r = isHero ? 14 : isDiamond ? 11 : 10

            return (
              <g
                key={node.nodeNumber}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setFocusedNodeNumber(node.nodeNumber)}
                onClick={() => setFocusedNodeNumber(node.nodeNumber)}
              >
                {/* Halo de destaque para recomendados e nó focado */}
                {(isRec || isFocused) && (
                  <circle
                    cx={x}
                    cy={y}
                    r={r + (isFocused ? 6.5 : 4)}
                    fill={isFocused ? 'rgba(255,255,255,0.14)' : 'none'}
                    stroke={isFocused ? '#ffffff' : rec?.alreadyActive ? '#3dd68c' : '#f0cc55'}
                    strokeOpacity={isFocused ? 0.95 : 0.75}
                    strokeWidth={isFocused ? 2.2 : 1.7}
                  />
                )}

                {isDiamond ? (
                  <polygon
                    points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`}
                    fill={isRec ? col : '#181c27'}
                    fillOpacity={isRec ? 0.85 : 0.92}
                    stroke={isFocused ? '#ffffff' : isRec ? '#f0cc55' : 'rgba(255,255,255,0.2)'}
                    strokeWidth={isFocused ? 2 : isRec ? 1.6 : 1.1}
                  />
                ) : (
                  <circle
                    cx={x}
                    cy={y}
                    r={r}
                    fill={isRec ? col : '#181c27'}
                    fillOpacity={isRec ? 0.85 : 0.92}
                    stroke={isFocused ? '#ffffff' : isRec ? '#f0cc55' : 'rgba(255,255,255,0.2)'}
                    strokeWidth={isFocused ? 2 : isRec ? 1.6 : 1.1}
                  />
                )}

                <text
                  x={x}
                  y={y + 3.5}
                  textAnchor="middle"
                  fontSize={isRec ? 10 : 8}
                  fontWeight={800}
                  fill={isRec ? '#ffffff' : '#475569'}
                >
                  {isRec ? rank : '·'}
                </text>
              </g>
            )
          })}
        </svg>

        {/* Legenda do nó selecionado/sob o mouse */}
        {focusedRaw && (
          <div
            style={{
              width: '100%',
              marginTop: 4,
              padding: '0.45rem 0.6rem',
              borderRadius: 7,
              background: 'rgba(15,18,28,0.92)',
              border: `1px solid ${masteryCategoryColor(focusedRaw.category)}66`,
              fontSize: '0.69rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <strong style={{ color: '#ffffff' }}>
                {recIndexByNode.has(focusedRaw.nodeNumber) ? `#${recIndexByNode.get(focusedRaw.nodeNumber)} · ` : ''}
                {isEn ? focusedRaw.nameEn : focusedRaw.namePt}
              </strong>
              <span
                className="font-mono"
                style={{
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  color: masteryCategoryColor(focusedRaw.category),
                }}
              >
                {focusedRec
                  ? `${isEn ? focusedRec.quadrantEn : focusedRec.quadrantPt} · ${isEn ? focusedRec.positionLabelEn : focusedRec.positionLabelPt}`
                  : `Anel ${focusedRaw.ring}`}
              </span>
            </div>
            <div style={{ fontSize: '0.64rem', color: '#86efac', marginTop: 2 }}>
              {focusedRec
                ? focusedRec.statSummary
                : (focusedRaw.levels[String(focusedRaw.maxLevel)] ?? focusedRaw.levels['1'] ?? [])
                    .map((st) => `${st.labelPt} ${st.value >= 0 ? '+' : ''}${st.value}${st.isPct ? '%' : ''}`)
                    .join(' · ') || focusedRaw.namePt}
            </div>
          </div>
        )}
      </div>

      {/* Lista numerada sincronizada (passar o mouse acende o nó na roda!) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {recommendedNodes.map((n, idx) => {
          const isFocused = focusedNodeNumber === n.nodeNumber
          const col = masteryCategoryColor(n.category)
          return (
            <div
              key={n.nodeNumber}
              onMouseEnter={() => setFocusedNodeNumber(n.nodeNumber)}
              onClick={() => setFocusedNodeNumber(n.nodeNumber)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '0.34rem 0.5rem',
                borderRadius: 7,
                cursor: 'pointer',
                background: isFocused ? 'rgba(240,204,85,0.12)' : 'rgba(15,17,23,0.75)',
                border: `1px solid ${isFocused ? '#f0cc55' : 'rgba(255,255,255,0.06)'}`,
                transition: 'border-color 0.12s ease, background 0.12s ease',
              }}
            >
              <span
                className="font-mono"
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: col,
                  color: '#ffffff',
                  fontWeight: 800,
                  fontSize: '0.68rem',
                  flexShrink: 0,
                }}
              >
                {idx + 1}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ fontSize: '0.71rem', color: 'var(--text-bright)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {isEn ? n.nameEn : n.namePt}
                  </strong>
                  <span
                    className="font-mono"
                    style={{
                      fontSize: '0.6rem',
                      color: col,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {isEn ? n.positionLabelEn : n.positionLabelPt}
                  </span>
                </div>
                <div style={{ fontSize: '0.62rem', color: '#86efac', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {n.statSummary}
                </div>
              </div>
              {n.alreadyActive && (
                <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#3dd68c', flexShrink: 0 }} title={isEn ? 'Already active' : 'Já ativo no seu personagem'}>
                  ✓
                </span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
