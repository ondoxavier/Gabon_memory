'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, CheckCheck, ChevronRight, Download, Headphones, LoaderCircle, Mic, ShieldCheck, Signal, Smartphone, Wifi } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from './ui/button'
import { AyemOrb } from './ayem-orb'
import { useDemo } from '../../lib/ayem-living/use-demo'
import { money, uid, type AyemState, type Plan } from '../../lib/ayem-living/demo-model'

export function PaymentFlow({ kind, initialAmount = 15000, onDone }: { kind: 'transfer' | 'recharge' | 'bill'; initialAmount?: number; onDone: () => void }) {
  const { data, dispatch } = useDemo()
  const [step, setStep] = useState(0)
  const [recipient, setRecipient] = useState(kind === 'transfer' ? 'Maman · Contact fictif' : kind === 'bill' ? 'SEEG · Électricité' : 'Ma ligne fictive')
  const [amount, setAmount] = useState(String(kind === 'transfer' ? initialAmount : kind === 'bill' ? 8500 : 2000))
  const [reference, setReference] = useState('DEMO-2026-104')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const id = useRef(uid('DEMO'))
  const value = Number(amount)
  const fee = kind === 'transfer' ? Math.max(100, Math.ceil(value * 0.01)) : 0
  const total = value + fee
  const label = kind === 'transfer' ? `Transfert à ${recipient.split(' · ')[0]}` : kind === 'bill' ? `Facture ${recipient.split(' · ')[0]}` : 'Recharge de ma ligne'
  function review() {
    if (!Number.isSafeInteger(value) || value <= 0 || value > 500000) { setError('Saisissez un montant entier entre 1 et 500 000 FCFA.'); return }
    if (total > data.balance) { setError('Solde insuffisant. Essayez un montant inférieur.'); return }
    if (kind === 'bill' && !reference.trim()) { setError('Renseignez la référence de facture fictive.'); return }
    setError(''); setStep(1)
  }
  async function confirm() {
    if (pending) return
    setPending(true)
    try { await dispatch({ type: 'pay', id: id.current, amount: value, fee, category: kind, label }); setStep(2); toast.success('Opération simulée réussie') }
    catch (err) { setError((err as Error).message) }
    finally { setPending(false) }
  }
  function download() {
    const blob = new Blob([`AYEM LIVING — REÇU SIMULÉ\n${id.current}\n${label}\nMontant : ${money(value)} FCFA\nFrais : ${money(fee)} FCFA\nTotal : ${money(total)} FCFA\nAucune valeur financière. Aucune opération réelle.`], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${id.current}.txt`; a.click(); URL.revokeObjectURL(url)
  }
  if (step === 2) return <div className="success-flow"><div className="success-icon"><CheckCheck /></div><h3>{kind === 'transfer' ? 'Un petit geste, beaucoup de lien.' : 'C’est fait, profitez-en !'}</h3><p>{label}</p><div className="receipt-amount">{money(value)} <small>FCFA</small></div><span className="status-pill">Opération simulée réussie</span><div className="receipt"><span>Référence</span><strong>{id.current}</strong><span>Frais simulés</span><strong>{money(fee)} FCFA</strong><span>Nouveau solde</span><strong>{money(data.balance)} FCFA</strong></div><Button variant="outline" onClick={download}><Download data-icon="inline-start" />Télécharger le reçu</Button><Button onClick={onDone}>Voir mon historique<ArrowRight data-icon="inline-end" /></Button></div>
  return <form onSubmit={e => { e.preventDefault(); if (step === 0) review(); else void confirm() }} className="flow-form">
    <div className="step-indicator"><span className="complete">1</span> Détails <i /><span className={step === 1 ? 'complete' : ''}>2</span> Confirmation <i /><span>3</span> Reçu</div>
    {step === 0 ? <><label className="field-label" htmlFor="recipient">{kind === 'bill' ? 'Fournisseur' : 'Destinataire'}</label><select id="recipient" value={recipient} onChange={e => setRecipient(e.target.value)}>{(kind === 'transfer' ? ['Maman · Contact fictif', 'Junior · Contact fictif', 'Sarah · Contact fictif'] : kind === 'bill' ? ['SEEG · Électricité', 'SEEG · Eau', 'Canal+ · Télévision'] : ['Ma ligne fictive', 'Ligne de Maman · Fictive']).map(r => <option key={r}>{r}</option>)}</select>
    {kind === 'bill' && <><label className="field-label" htmlFor="bill-reference">Référence fictive de la facture</label><input id="bill-reference" value={reference} onChange={e => setReference(e.target.value)} maxLength={40} /></>}
    <label className="field-label" htmlFor="amount">Montant en FCFA</label><input id="amount" type="number" min="1" max="500000" step="1" value={amount} onChange={e => setAmount(e.target.value)} aria-invalid={!!error} /><div className="amount-options">{[2000, 5000, 15000].map(a => <button key={a} type="button" onClick={() => setAmount(String(a))}>{money(a)}</button>)}</div><p className="muted text-sm">Solde disponible : {money(data.balance)} FCFA</p></> : <><div className="confirmation-person"><span className="avatar-avatar">{recipient.slice(0, 1)}</span><div><strong>{recipient}</strong><p>Compte de démonstration</p></div><ShieldCheck size={22} /></div><div className="receipt"><span>Montant</span><strong>{money(value)} FCFA</strong><span>Frais simulés</span><strong>{money(fee)} FCFA</strong><span className="total">Total à débiter</span><strong className="total">{money(total)} FCFA</strong></div><div className="safe-note"><ShieldCheck size={18} /><p>Vous confirmez une simulation. Aucun argent réel ne sera débité.</p></div></>}
    {error && <p role="alert" className="error-message">{error}</p>}
    <div className="flow-actions">{step === 1 && <Button type="button" variant="outline" onClick={() => { setStep(0); setError('') }}>Modifier</Button>}<Button type="submit" disabled={pending}>{pending ? 'Traitement…' : step === 0 ? 'Vérifier les détails' : 'Confirmer la simulation'}<ArrowRight data-icon="inline-end" /></Button></div>
  </form>
}

export function PlanConfirmation({ plan, onDone }: { plan: Plan; onDone: () => void }) {
  const { data, dispatch } = useDemo(); const [done, setDone] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const id = useRef(uid('PLAN'))
  async function activate() { setBusy(true); try { await dispatch({ type: 'subscribe', id: id.current, planId: plan.id }); setDone(true); toast.success('Votre forfait simulé est actif') } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }
  return <div className="flow-form"><div className="plan-summary"><span className="service-icon"><Wifi /></span><h3>{done ? 'Vous voilà connecté.' : plan.name}</h3><div className="receipt-amount">{plan.data} <small>Go / {plan.days} {plan.days > 1 ? 'jours' : 'jour'}</small></div><p>{done ? `${data.data.toLocaleString('fr-FR')} Go disponibles sur votre ligne fictive.` : 'Internet à votre rythme, sur tout le réseau Moov Africa.'}</p></div>{!done && <><div className="receipt"><span>Prix du forfait</span><strong>{money(plan.price)} FCFA</strong><span>Frais supplémentaires</span><strong>0 FCFA</strong><span>Solde après activation</span><strong>{money(data.balance - plan.price)} FCFA</strong></div><p className="safe-note"><ShieldCheck size={18} />Souscription unique simulée, sans renouvellement.</p></>}{error && <p role="alert" className="error-message">{error}</p>}<Button disabled={busy} onClick={done ? onDone : activate}>{done ? 'Voir mon forfait actif' : busy ? 'Activation…' : 'Confirmer l’activation simulée'}<ArrowRight data-icon="inline-end" /></Button></div>
}

const scenarios = ['Je veux un forfait Internet pour la semaine.', 'Envoie 15 000 FCFA à ma mère.', 'Mon Internet ne fonctionne pas.', 'Combien j’ai dépensé ce mois-ci ?']
export function VoiceExperience({ onIntent, language }: { onIntent: (text: string) => void; language: string }) {
  const [phase, setPhase] = useState<AyemState>('idle'); const [scenario, setScenario] = useState(scenarios[0]); const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  function start() { setPhase('listening'); timer.current = setTimeout(() => { setPhase('understanding'); timer.current = setTimeout(() => setPhase('confirmation'), 1100) }, 1800) }
  return <div className="voice-experience"><AyemOrb state={phase} /><span className="status-pill">Voix simulée · {language}</span><h3>{phase === 'idle' ? 'Parlez comme vous êtes.' : phase === 'listening' ? 'Je vous écoute…' : phase === 'understanding' ? 'Je comprends votre besoin…' : 'C’est bien ce que vous souhaitez ?'}</h3>{phase === 'listening' || phase === 'understanding' ? <div className="voice-wave" aria-label="Simulation d’écoute">{Array.from({ length: 19 }, (_, i) => <i key={i} style={{ animationDelay: `${i * .065}s` }} />)}</div> : <p className="voice-transcript">« {scenario} »</p>}<label className="field-label" htmlFor="voice-scenario">Scénario de démonstration</label><select id="voice-scenario" value={scenario} disabled={phase === 'listening' || phase === 'understanding'} onChange={e => { setScenario(e.target.value); setPhase('idle') }}>{scenarios.map(s => <option key={s}>{s}</option>)}</select>{language.includes('Fang') || language.includes('Yipunu') ? <p className="muted text-xs">{language.includes('Fang') ? 'OBIANG' : 'MOUSSAVOU'} : scénario français de substitution. Traduction et voix locales en attente de validation linguistique.</p> : <p className="muted text-xs">Aucun microphone activé. Transcription et réponse scénarisées.</p>}<Button disabled={phase === 'listening' || phase === 'understanding'} onClick={phase === 'confirmation' ? () => onIntent(scenario) : start}>{phase === 'confirmation' ? <Check data-icon="inline-start" /> : <Mic data-icon="inline-start" />}{phase === 'confirmation' ? 'Oui, continuer' : 'Simuler une demande vocale'}</Button></div>
}

export function Diagnostic({ onTicket }: { onTicket: () => void }) {
  const { dispatch } = useDemo(); const [step, setStep] = useState(0); const [busy, setBusy] = useState(false); const [created, setCreated] = useState(false); const [failure, setFailure] = useState(false); const [subject, setSubject] = useState('Connexion Internet instable — Libreville'); const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  function next() { setBusy(true); timer.current = setTimeout(() => { setBusy(false); setStep(s => s + 1) }, 700) }
  async function createTicket() { if (failure) { toast.error('Réseau simulé indisponible. Désactivez le test de panne pour réessayer.'); return }; setBusy(true); try { await dispatch({ type: 'ticket', id: uid('TK'), subject }); setCreated(true); toast.success('Dossier transmis au conseiller') } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) } }
  return <section className="diagnostic panel"><div className="section-heading"><div><span className="eyebrow">ON TROUVE LA SOLUTION, ENSEMBLE</span><h2>{created ? 'Vous êtes entre de bonnes mains.' : 'Retrouvons votre connexion.'}</h2></div><span className="service-icon"><Signal /></span></div>{created ? <><div className="safe-note"><Headphones /><p>Votre diagnostic a été transmis. Le conseiller peut consulter et résoudre ce dossier dans son espace de démonstration.</p></div><Button onClick={onTicket}>Suivre ma demande<ArrowRight data-icon="inline-end" /></Button></> : <><div className="diagnostic-steps">{[{ title: 'Votre ligne', Icon: Smartphone }, { title: 'Vos données', Icon: Wifi }, { title: 'Le réseau', Icon: Signal }].map(({ title, Icon }, i) => <div key={title} className={step > i ? 'checked' : step === i ? 'current' : ''}>{step > i ? <Check size={20} /> : <Icon size={20} />}<span>{title}</span><small>{step > i ? 'Vérifié' : step === i ? 'En cours' : 'À vérifier'}</small></div>)}</div><div className="diagnostic-question"><h3>{['Vos données mobiles sont-elles activées ?', 'Désactivez puis réactivez le mode avion.', 'Une perturbation locale a été détectée.', 'Un conseiller peut prendre le relais.'][Math.min(step, 3)]}</h3><p>{['Vérifiez dans les réglages de votre téléphone, puis poursuivez le diagnostic simulé.', 'Cette étape simule la reconnexion de votre téléphone au réseau Moov.', 'Scénario fictif : signal instable dans votre zone. Vérifions si le problème persiste.', 'Le diagnostic et votre description seront joints à votre dossier.'][Math.min(step, 3)]}</p></div>{step < 3 ? <Button onClick={next} disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <ChevronRight data-icon="inline-end" />}{busy ? 'Vérification…' : step === 2 ? 'Le problème persiste' : 'Continuer le diagnostic'}</Button> : <div className="flow-form"><label htmlFor="issue" className="field-label">Votre problème (données fictives uniquement)</label><input id="issue" value={subject} maxLength={150} onChange={e => setSubject(e.target.value)} /><label className="checkbox-label"><input type="checkbox" checked={failure} onChange={e => setFailure(e.target.checked)} />Tester un échec de connexion</label><Button disabled={busy || !subject.trim()} onClick={createTicket}><Headphones data-icon="inline-start" />Transmettre à un conseiller</Button></div>}</>}</section>
}
