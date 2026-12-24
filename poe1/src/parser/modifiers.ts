import { applyIncr } from './advanced-mod-desc'
import type { Stat, StatMatcher } from '@/assets/data'
import type { ParsedModifier } from './advanced-mod-desc'
import type { ParsedStat } from './stat-translations'

export interface StatCalculated {
  stat: Stat
  type: ModifierType
  sources: StatSource[]
}

export interface StatSource {
  modifier: ParsedModifier
  stat: ParsedStat
  contributes?: StatRoll
}

export interface StatRoll {
  value: number
  min: number
  max: number
}

export function sumStatsByModType (mods: readonly ParsedModifier[]): StatCalculated[] {
  const out: StatCalculated[] = []

  for (const modA of mods) {
    for (const statA of modA.stats) {
      if (out.some(merged =>
        merged.stat.ref === statA.stat.ref &&
        merged.type === modA.info.type
      )) {
        continue
      }

      const sources = mods
        .reduce((filtered, modB) => {
          if (modB.info.type === modA.info.type) {
            const targetStat = modB.stats.find(statB =>
              statB.stat.ref === statA.stat.ref
            )
            if (targetStat) {
              const roll = (applyIncr(modB.info, targetStat) ?? targetStat).roll
              filtered.push({
                modifier: modB,
                stat: targetStat,
                contributes: roll && {
                  value: roll.value,
                  min: roll.min,
                  max: roll.max
                }
              })
            }
          }
          return filtered
        }, [] as StatCalculated['sources'])

      out.push({ stat: statA.stat, type: modA.info.type, sources })
    }
  }

  return out
}

export function statSourcesTotal (
  sources: StatSource[],
  mode: 'sum' | 'max' = 'sum'
): StatRoll | undefined {
  if (sources.every(source => !source.contributes)) {
    return undefined
  }

  const fn = (mode === 'sum')
    ? (a: number, b: number) => a + b
    : (a: number, b: number) => Math.max(a, b)
  return (sources.length === 1)
    ? (sources[0].contributes)
    : (sources.reduce((sum, { contributes }) => {
        // NOTE: this also sums up stats that have "flag" semantics
        contributes = contributes ?? { value: 1, min: 1, max: 1 }
        sum.value = fn(sum.value, contributes.value)
        sum.min = fn(sum.min, contributes.min)
        sum.max = fn(sum.max, contributes.max)
        return sum
      }, { value: 0, min: 0, max: 0 }))
}

export function translateStatWithRoll (
  calc: StatCalculated,
  roll: StatRoll | undefined
) {
  // exile-appraiser: 顯示照物品上印的那句,其次現行寫法,最後才是標 superseded 的(同 PoE2,GitHub issue #198)。
  // 不能只靠 superseded:賽季規則把「別的數值才印的句子」(增加 / 減少、100% 時的「必定」)也標成它
  const all = calc.stat.matchers
  // exile-appraiser: 解析時改寫過的寫法(stat-translations PERCENT_VALUE_REFS:另一個數字寫回字串)照它顯示
  const printed = calc.sources.filter(s => s.stat.stat.ref === calc.stat.ref).map(s => s.stat.translation)
  const own = printed[0]
  if (own && !all.includes(own)) return { string: own.string, negate: own.negate || false, dp: calc.stat.dp }
  const matchers = [...printed, ...all.filter(m => !m.superseded), ...all.filter(m => m.superseded)]
  let translation: StatMatcher | undefined
  if (!roll) {
    translation = matchers.find(m => m.value == null) ?? matchers[0]
  } else {
    translation = matchers.find(m => m.value === roll.value)
    if (!translation) {
      // TODO: for some stats reduced is better (m.negate === true)
      const sameSign = (Math.sign(roll.min) === Math.sign(roll.max))
      translation = (sameSign)
        ? matchers.find(m => m.value == null && Boolean(m.negate) === (roll.value < 0))
        : matchers.find(m => m.value == null && !m.negate)
    }
    if (!translation) {
      translation = matchers.find(m => m.value == null)
      if (!translation) throw new Error('never')
    }
  }

  const dp = (roll)
    // ⚠ `s.stat.roll` 用 `?.` 不是 `!`。整體有 roll **不代表每個來源都有** ——
    //   同一條詞綴可以由一個帶數值的詞綴與一個旗標詞綴各貢獻一次,後者沒有 roll。
    //   沒有 roll 就沒有小數位,所以 undefined 落成 falsy 正是要的答案。
    ? calc.stat.dp ||
      calc.sources.some(s => s.stat.stat.ref === calc.stat.ref && s.stat.roll?.dp)
    : undefined

  return { string: translation.string, negate: translation.negate || false, dp: dp }
}

export enum ModifierType {
  Pseudo = 'pseudo',
  Explicit = 'explicit',
  Implicit = 'implicit',
  Crafted = 'crafted',
  Enchant = 'enchant',
  Scourge = 'scourge',
  Necropolis = 'necropolis',
  Veiled = 'veiled',
  Fractured = 'fractured',
  Imbued = 'imbued'
}
