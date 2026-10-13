import { Check, Headphones, Sparkles } from 'lucide-react'
import { ayemLabels, type AyemState } from '../../lib/ayem-living/demo-model'
import { cn } from '../../lib/ayem-living/utils'

export function AyemOrb({ state = 'idle', small = false, className }: { state?: AyemState; small?: boolean; className?: string }) {
  return <div className={cn('ayem-orb-wrap', small && 'orb-small', className)} data-state={state} role="img" aria-label={`Ayem : ${ayemLabels[state]}`}>
    <div className="orb-halo" />
    <div className="orb-orbit orbit-one" /><div className="orb-orbit orbit-two" />
    <div className="ayem-orb"><div className="orb-inner" /><div className="orb-glass glass-one" /><div className="orb-glass glass-two" /><div className="orb-glass glass-three" /><div className="orb-shine" /><div className="orb-symbol">{state === 'success' ? <Check /> : state === 'handoff' ? <Headphones /> : <Sparkles />}</div></div>
    <span className="orb-spark spark-one" /><span className="orb-spark spark-two" /><span className="orb-spark spark-three" />
  </div>
}
