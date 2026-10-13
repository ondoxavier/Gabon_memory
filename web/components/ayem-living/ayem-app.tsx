'use client'

import { useEffect, useRef, useState } from 'react'
import { Activity, ArrowLeft, ArrowRight, ArrowUpRight, Bell, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Compass, Globe2, Headphones, Home, LayoutDashboard, Leaf, Menu, MessageCircle, Mic, Play, Radio, RotateCcw, Settings2, ShieldCheck, Signal, Sparkles, Ticket, Users, Wallet, Wifi, X } from 'lucide-react'
import { toast, Toaster } from 'sonner'
import { Button } from './ui/button'
import { DemoDialog } from './demo-dialog'
import { AyemOrb } from './ayem-orb'
import { AccountCards, ClientDashboard, IntentHero, PlansView, TransactionList } from './client-dashboard'
import { Diagnostic, PaymentFlow, PlanConfirmation, VoiceExperience } from './service-flows'
import { DesignSystemView, NotificationsView, ProfileView, SpendingView, TicketList, UsersView, WorkspaceDashboard } from './workspace-views'
import { useDemo } from '../../lib/ayem-living/use-demo'
import { ayemLabels, detectIntent, parseAmount, uid, type AyemState, type Plan, type Role, type View } from '../../lib/ayem-living/demo-model'
import { cn } from '../../lib/ayem-living/utils'

type Modal = 'transfer' | 'bill' | 'recharge' | 'voice' | 'spending' | 'plan' | 'role' | 'reset' | 'welcome' | null
const clientNav = [
  { view: 'home' as View, label: 'Mon quotidien', en: 'My everyday', Icon: Home },
  { view: 'ayem' as View, label: 'Mon assistante Ayem', en: 'My assistant Ayem', Icon: Sparkles },
  { view: 'money' as View, label: 'Moov Money', en: 'Moov Money', Icon: Wallet },
  { view: 'plans' as View, label: 'Offres & forfaits', en: 'Offers & plans', Icon: Wifi },
  { view: 'support' as View, label: 'Assistance', en: 'Support', Icon: Headphones },
]
const professionalNav = [
  { view: 'overview' as View, label: 'Vue d’ensemble', en: 'Overview', Icon: LayoutDashboard },
  { view: 'tickets' as View, label: 'Demandes & escalades', en: 'Requests & escalations', Icon: Ticket },
  { view: 'users' as View, label: 'Dossiers clients', en: 'Customer records', Icon: Users },
]
const roleLabels = { client: 'Espace client', advisor: 'Espace conseiller', admin: 'Administration' }
const scenes = [
  { title: 'Bienvenue dans Ayem Living', description: 'Une présence humaine, un univers vivant. Tous les services réunis autour de vous.' },
  { title: 'Parlez. Ayem vous comprend.', description: 'Lancez la demande vocale simulée et confirmez la transcription, sans saisir de message.' },
  { title: 'L’interface épouse l’intention', description: 'La demande devient un comparateur. Choisissez le forfait recommandé et confirmez son activation.' },
  { title: 'L’argent au service du lien', description: 'Consultez le solde, simulez un transfert et retrouvez immédiatement son reçu dans l’historique.' },
  { title: 'Une aide qui fait avancer', description: 'Effectuez le diagnostic guidé puis transmettez votre demande à un conseiller.' },
  { title: 'La technologie, puis l’humain', description: 'Ouvrez le dossier transmis, apportez une réponse et notifiez le client en le résolvant.' },
  { title: 'Une vision, un écosystème', description: 'Les actions de la démonstration sont visibles ici. Une supervision cohérente, de bout en bout.' },
]
const allowed: Record<Role, View[]> = { client: ['home', 'ayem', 'money', 'plans', 'support', 'profile', 'security', 'notifications', 'design', 'landing'], advisor: ['overview', 'tickets', 'users', 'design', 'landing'], admin: ['overview', 'tickets', 'users', 'money', 'settings', 'design', 'landing'] }

export function AyemApp() {
  const { data, dispatch } = useDemo()
  const [view, setView] = useState<View>('home'); const [role, setRole] = useState<Role>('client'); const [language, setLanguage] = useState('Français'); const [mobileNav, setMobileNav] = useState(false)
  const [modal, setModal] = useState<Modal>(null); const [plan, setPlan] = useState<Plan | null>(null); const [amount, setAmount] = useState(15000); const [ayemState, setAyemState] = useState<AyemState>('idle'); const [canvasMessage, setCanvasMessage] = useState(''); const [demo, setDemo] = useState(false); const [scene, setScene] = useState(0); const [welcomeStep, setWelcomeStep] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const english = language === 'English'; const unread = data.notifications.filter(n => !n.read).length
  function navigate(next: View) { if (!allowed[role].includes(next)) return; if (timer.current) clearTimeout(timer.current); setAyemState('idle'); setView(next); setMobileNav(false); setCanvasMessage(''); window.scrollTo({ top: 0, behavior: data.lowData ? 'instant' : 'smooth' }) }
  function changeRole(next: Role) { if (timer.current) clearTimeout(timer.current); setAyemState('idle'); setRole(next); setView(next === 'client' ? 'home' : 'overview'); setModal(null); setMobileNav(false); setCanvasMessage(''); toast.info(`${roleLabels[next]} · Permissions simulées`) }
  function onAction(kind: Exclude<Modal, 'plan' | 'role' | 'reset' | 'welcome' | null>) { setAmount(15000); setModal(kind); if (kind === 'transfer' || kind === 'bill' || kind === 'recharge') setAyemState('confirmation') }
  function closeModal() { setModal(null); setAyemState('idle') }
  function onIntent(text: string) {
    if (timer.current) clearTimeout(timer.current)
    setModal(null); setAyemState('understanding'); setCanvasMessage('Je comprends votre demande…')
    timer.current = setTimeout(() => {
      const intent = detectIntent(text)
      setAyemState('processing')
      if (intent === 'transfer') { setAmount(parseAmount(text)); setModal('transfer'); setAyemState('confirmation'); setCanvasMessage('Votre intention devient un transfert. Vérifiez, puis confirmez.') }
      else if (intent === 'plans') { setView('plans'); setAyemState('success'); setCanvasMessage('« Un forfait pour la semaine » · J’ai trouvé ce qu’il vous faut.') }
      else if (intent === 'diagnostic') { setView('support'); setAyemState('handoff'); setCanvasMessage('Votre connexion mérite toute notre attention. Regardons ensemble.') }
      else if (intent === 'spending') { setModal('spending'); setAyemState('success'); setCanvasMessage('Voici vos dépenses de démonstration, regroupées par service.') }
      else { setAyemState('error'); setCanvasMessage('Cette demande n’est pas encore dans les scénarios. Essayez un transfert, un forfait, un diagnostic réseau ou vos dépenses.'); toast.info('Choisissez l’une des quatre intentions disponibles dans ce prototype.') }
    }, 850)
  }
  async function goScene(index: number) {
    if (timer.current) clearTimeout(timer.current)
    setScene(index); setModal(null); setCanvasMessage(''); setAyemState('idle'); setMobileNav(false)
    const nextRole: Role = index === 5 ? 'advisor' : index === 6 ? 'admin' : 'client'
    setRole(nextRole)
    const routes: View[] = ['home', 'ayem', 'plans', 'money', 'support', 'tickets', 'overview']
    setView(routes[index])
    if (index === 1) setModal('voice')
    if (index === 5 && !data.tickets.some(t => t.status !== 'resolved')) await dispatch({ type: 'ticket', id: uid('TK'), subject: 'Diagnostic réseau — Scène Executive Demo' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function startDemo() { setDemo(true); void goScene(0) }
  const navItems = role === 'client' ? clientNav : [...professionalNav, ...(role === 'admin' ? [{ view: 'money' as View, label: 'Transactions simulées', en: 'Simulated transactions', Icon: Wallet }, { view: 'settings' as View, label: 'Configuration', en: 'Settings', Icon: Settings2 }] : [])]
  const activeTitle = [...clientNav, ...professionalNav].find(n => n.view === view)?.label ?? ({ profile: 'Mon profil', security: 'Sécurité', notifications: 'Notifications', settings: 'Configuration', design: 'Design system', landing: 'Découvrir Ayem' } as Partial<Record<View, string>>)[view]
  const dashboardProps = { navigate, onAction, onIntent, ayemState, english }
  const modalTitles: Record<Exclude<Modal, null>, string> = { transfer: 'Un transfert, tout simplement.', bill: 'Vos factures, l’esprit tranquille.', recharge: 'Un peu de crédit, beaucoup de lien.', voice: 'Une conversation naturelle.', spending: 'Votre mois, en un regard.', plan: 'Votre prochain forfait.', role: 'Explorez les trois points de vue.', reset: 'Recommencer la démonstration ?', welcome: 'Bienvenue, vous êtes chez vous.' }

  return <div className={cn('ayem-app', data.lowData && 'low-data', demo && 'demo-active')}>
    <Toaster position="top-right" richColors theme="light" closeButton duration={3000} offset={{ top: 85, right: 18 }} mobileOffset={{ top: 75, left: 16, right: 16 }} />
    <a href="#main-content" className="skip-link">Aller au contenu</a>
    {mobileNav && <button className="mobile-backdrop" aria-label="Fermer le menu" onClick={() => setMobileNav(false)} />}
    <aside className={cn('sidebar', mobileNav && 'sidebar-open')} aria-label="Navigation principale"><button className="brand" onClick={() => navigate(role === 'client' ? 'home' : 'overview')} aria-label="Moov Africa, accueil"><span className="moov-word">moov<span className="brand-slash" /></span><span className="brand-subline">AFRICA <i /> GABON</span></button><div className="workspace-label"><span className="workspace-emblem"><Leaf size={15} /></span><span>Ayem Living<small>MOOV ASSIST 2.0</small></span><span className="version-dot" /></div><span className="nav-eyebrow">{role === 'client' ? 'VOTRE UNIVERS' : role === 'admin' ? 'PILOTAGE' : 'ACCOMPAGNEMENT'}</span><nav className="main-nav">{navItems.map(({ view: v, label, en, Icon }) => <button key={v} className={cn('nav-item', view === v && 'active')} onClick={() => navigate(v)} aria-current={view === v ? 'page' : undefined}><Icon size={18} strokeWidth={1.7} /><span>{english ? en : label}</span>{v === 'ayem' && <span className="new-badge">NOUVEAU</span>}{v === 'tickets' && data.tickets.some(t => t.status === 'open') && <span className="nav-count">{data.tickets.filter(t => t.status === 'open').length}</span>}</button>)}</nav>{role === 'client' && <><span className="nav-eyebrow second-label">VOTRE ESPACE</span><nav className="main-nav"><button className={cn('nav-item', view === 'profile' && 'active')} onClick={() => navigate('profile')}><Users size={18} strokeWidth={1.7} />{english ? 'My profile' : 'Mon profil'}</button><button className={cn('nav-item', view === 'security' && 'active')} onClick={() => navigate('security')}><ShieldCheck size={18} strokeWidth={1.7} />{english ? 'Security & privacy' : 'Sécurité & confidentialité'}</button></nav></>}<div className="sidebar-bottom"><div className="sidebar-ayem"><div className="sidebar-ayem-heading"><span className="small-spark"><Sparkles size={17} /></span><span>Un lien, toujours.</span><span className="live-dot" /></div><p>Ayem vous accompagne,<br />à chaque petit moment.</p><button onClick={() => { if (role !== 'client') { setRole('client'); setView('ayem') }; setModal('voice') }}>On en parle ?<ArrowUpRight size={15} /></button></div><button className="demo-launch" onClick={startDemo}><span><Play size={14} fill="currentColor" /></span><div>Executive Demo<small>7 scènes pour découvrir Ayem</small></div><ArrowUpRight size={14} /></button><div className="sidebar-footer"><span><span className="live-dot" />Prototype interactif</span><button aria-label="Ouvrir le design system" onClick={() => navigate('design')}><BookOpen size={14} /></button></div></div></aside>
    <div className="app-body"><header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu" aria-label="Ouvrir le menu" onClick={() => setMobileNav(true)}><Menu size={22} /></button><span className="breadcrumb">{roleLabels[role]}</span><ChevronRight size={12} className="breadcrumb-chevron" /><span className="breadcrumb-current">{activeTitle}</span><span className="demo-badge">DÉMONSTRATION</span></div><div className="topbar-right"><span className="network-status"><Signal size={14} />{data.lowData ? 'Mode léger' : 'Connecté à l’essentiel'}</span><label className="language-picker"><Globe2 size={15} /><span className="sr-only">Langue</span><select value={language} onChange={e => { setLanguage(e.target.value); if (e.target.value.includes('Fang') || e.target.value.includes('Yipunu')) { toast.info('Scénarios français de substitution · validation linguistique à prévoir'); setModal('voice') } }}><option value="Français">FR</option><option value="English">EN · aperçu</option><option value="Fang · OBIANG">Fang · OBIANG</option><option value="Yipunu · MOUSSAVOU">Yipunu · MOUSSAVOU</option></select></label>{role === 'client' && <button className="icon-button notification-button" aria-label={`Notifications, ${unread} non lues`} onClick={() => navigate('notifications')}><Bell size={18} />{unread > 0 && <i />}</button>}<button className="profile-trigger" onClick={() => setModal('role')} aria-label="Changer de rôle de démonstration"><span className="avatar-avatar">{role === 'client' ? data.name.slice(0, 1) : role === 'admin' ? 'AD' : 'CO'}</span><ChevronDown size={13} /></button></div></header>
    <main id="main-content" className="main-content" tabIndex={-1}>
      {canvasMessage && <div className={cn('canvas-notice', ayemState === 'error' && 'canvas-error')} role="status"><Sparkles size={17} /><span>{canvasMessage}</span><button className="icon-button" aria-label="Fermer le message" onClick={() => setCanvasMessage('')}><X size={15} /></button></div>}
      {role === 'client' && view === 'home' && <ClientDashboard {...dashboardProps} />}
      {role === 'client' && view === 'ayem' && <><div className="page-intro"><div><span className="eyebrow">UNE INTERFACE QUI VOUS COMPREND</span><h1>À votre façon. Avec Ayem.</h1><p>Parlez, écrivez ou touchez une action. Votre intention devient un service.</p></div><span className="status-pill"><span className="live-dot" />{ayemLabels[ayemState]}</span></div><IntentHero {...dashboardProps} /><div className="intent-examples"><h2>Qu’est-ce qu’on fait, ensemble ?</h2>{['Envoie 15 000 FCFA à ma mère.', 'Je veux un forfait Internet pour la semaine.', 'Mon Internet ne fonctionne pas.', 'Combien j’ai dépensé ce mois-ci ?'].map((s, i) => <button key={s} onClick={() => onIntent(s)}><span>0{i + 1}</span><strong>« {s} »</strong><ArrowUpRight size={20} /></button>)}</div></>}
      {view === 'money' && <><div className="page-intro"><div><span className="eyebrow">L’ARGENT, AU SERVICE DU LIEN</span><h1>{role === 'admin' ? 'Les transactions simulées.' : 'Votre argent. L’esprit libre.'}</h1><p>Une vision claire de chaque mouvement, sans opération réelle.</p></div><Button variant="outline" onClick={() => setModal('spending')}><Activity data-icon="inline-start" />Mes dépenses</Button></div>{role === 'client' && <AccountCards {...dashboardProps} />}<div className="money-history"><TransactionList all /></div></>}
      {role === 'client' && view === 'plans' && <PlansView onPlan={p => { setPlan(p); setModal('plan'); setAyemState('confirmation') }} />}
      {role === 'client' && view === 'support' && <><div className="page-intro"><div><span className="eyebrow">VOUS N’ÊTES JAMAIS SEUL</span><h1>Un souci ? On est là.</h1><p>Un diagnostic simple, et un humain quand vous en avez besoin.</p></div></div><Diagnostic onTicket={() => document.getElementById('ticket-list')?.scrollIntoView({ behavior: 'smooth' })} /><div id="ticket-list"><TicketList /></div></>}
      {view === 'profile' && role === 'client' && <ProfileView />}
      {view === 'security' && role === 'client' && <ProfileView security />}
      {view === 'notifications' && role === 'client' && <NotificationsView />}
      {view === 'overview' && role !== 'client' && <WorkspaceDashboard role={role} navigate={navigate} />}
      {view === 'tickets' && role !== 'client' && <><div className="page-intro"><div><span className="eyebrow">LA CONTINUITÉ, TOUT SIMPLEMENT</span><h1>Chaque demande a sa suite.</h1><p>Retrouvez le contexte et accompagnez le client jusqu’à la résolution.</p></div></div><TicketList role={role} /></>}
      {view === 'users' && role !== 'client' && <UsersView role={role} />}
      {view === 'settings' && role === 'admin' && <><div className="page-intro"><div><span className="eyebrow">SIMULATION ISOLÉE</span><h1>Un cadre de confiance.</h1><p>Le prototype ne contacte aucune API bancaire, télécom ou IA.</p></div></div><section className="panel settings-panel"><h2>Paramètres de démonstration</h2><div className="quality-row"><span>Moteur de simulation</span><span className="status-pill">Actif · mémoire de session</span></div><div className="quality-row"><span>Interfaces</span><strong>Client · Conseiller · Administrateur</strong></div><div className="quality-row"><span>Authentification</span><strong>Rôles de démonstration uniquement</strong></div><div className="quality-row"><span>Voix et langues locales</span><strong>Scénarisées · à valider</strong></div><p className="safe-note"><ShieldCheck size={22} />Un rechargement de page efface la session. Ce prototype ne constitue pas un système d’authentification ou de paiement.</p><Button variant="outline" onClick={() => navigate('design')}><BookOpen data-icon="inline-start" />Consulter le design system</Button><Button variant="destructive" onClick={() => setModal('reset')}><RotateCcw data-icon="inline-start" />Réinitialiser les données fictives</Button></section></>}
      {view === 'design' && <DesignSystemView />}
      {view === 'landing' && <section className="landing-view"><span className="status-pill"><Leaf size={14} />BIENVENUE DANS AYEM LIVING</span><AyemOrb /><h1>Plus qu’une assistante.<br /><span>Une présence à vos côtés.</span></h1><p>Vos proches, vos envies, votre quotidien.<br />Vos services Moov Africa, réunis dans une expérience qui vous ressemble.</p><Button onClick={() => { setWelcomeStep(0); setModal('welcome') }}>Découvrir mon espace<ArrowRight data-icon="inline-end" /></Button><button className="text-link" onClick={startDemo}><Play size={14} />Découvrir Executive Demo</button><span className="muted text-xs">Prototype isolé · Aucun identifiant réel nécessaire</span></section>}
      <footer className="app-footer"><span>Ayem Living © 2026 · Moov Africa Gabon</span><div><button onClick={() => navigate('landing')}>Découvrir Ayem</button><span>·</span><button onClick={() => navigate('design')}>Design system</button><span>·</span><button onClick={() => setModal('role')}>Changer d’espace</button></div><span>Toutes les opérations sont simulées.</span></footer>
    </main></div>
    {role === 'client' && <nav className="mobile-bottom-nav" aria-label="Navigation mobile">{clientNav.slice(0, 5).map(({ view: v, label, Icon }) => <button key={v} className={view === v ? 'active' : ''} onClick={() => navigate(v)} aria-label={label}><Icon size={21} /><span>{v === 'home' ? 'Accueil' : v === 'ayem' ? 'Ayem' : v === 'money' ? 'Money' : v === 'plans' ? 'Forfaits' : 'Aide'}</span></button>)}</nav>}
    {demo && <section className="executive-bar" aria-label="Executive Demo"><div className="executive-mark"><Play size={16} fill="currentColor" /><span>EXECUTIVE<br />DEMO</span></div><div className="executive-content"><span>SCÈNE {scene + 1} / 7</span><h2>{scenes[scene].title}</h2><p>{scenes[scene].description}</p></div><div className="scene-dots">{scenes.map((s, i) => <button key={s.title} aria-label={`Scène ${i + 1} : ${s.title}`} aria-current={scene === i ? 'step' : undefined} className={i === scene ? 'active' : ''} onClick={() => void goScene(i)} />)}</div><div className="executive-controls"><button aria-label="Scène précédente" disabled={scene === 0} onClick={() => void goScene(scene - 1)}><ChevronLeft size={18} /></button><button className="next-scene" onClick={() => scene < 6 ? void goScene(scene + 1) : (setDemo(false), toast.success('Démonstration terminée. Explorez librement les trois espaces.'))}>{scene < 6 ? 'Suivant' : 'Terminer'}<ArrowRight size={16} /></button><button aria-label="Quitter Executive Demo" onClick={() => setDemo(false)}><X size={18} /></button></div></section>}
    <DemoDialog open={modal !== null} onClose={closeModal} title={modal ? modalTitles[modal] : ''} wide={modal === 'role'}>
      {(modal === 'transfer' || modal === 'recharge' || modal === 'bill') && <PaymentFlow key={modal} kind={modal} initialAmount={amount} onDone={() => { closeModal(); setView('money') }} />}
      {modal === 'plan' && plan && <PlanConfirmation plan={plan} onDone={() => { closeModal(); setView('plans') }} />}
      {modal === 'voice' && <VoiceExperience onIntent={onIntent} language={language} />}
      {modal === 'spending' && <SpendingView />}
      {modal === 'role' && <><p className="safe-note"><ShieldCheck size={22} />Accès de démonstration, sans mot de passe. Les permissions sont simulées et ne protègent aucune donnée réelle.</p><div className="role-options">{([{ role: 'client' as Role, title: 'Côté client', description: 'Mon quotidien, mes services et Ayem.', Icon: Users }, { role: 'advisor' as Role, title: 'Côté conseiller', description: 'Le contexte, les dossiers et les solutions.', Icon: Headphones }, { role: 'admin' as Role, title: 'Côté administrateur', description: 'La vision globale et la supervision.', Icon: LayoutDashboard }]).map(r => <button key={r.role} onClick={() => changeRole(r.role)}><span className="service-icon"><r.Icon /></span><strong>{r.title}</strong><p>{r.description}</p><span className="text-link">Explorer cet espace<ArrowRight size={15} /></span></button>)}</div></>}
      {modal === 'reset' && <div className="flow-form"><p>Les transferts, souscriptions, dossiers et préférences de cette session seront remplacés par les données initiales.</p><div className="flow-actions"><Button variant="outline" onClick={closeModal}>Annuler</Button><Button variant="destructive" onClick={async () => { await dispatch({ type: 'reset' }); closeModal(); toast.success('Simulation réinitialisée') }}>Confirmer la réinitialisation</Button></div></div>}
      {modal === 'welcome' && <div className="welcome-flow"><AyemOrb small /><h3>{welcomeStep === 0 ? 'Tout commence par un lien.' : 'Choisissez votre façon d’échanger.'}</h3><p>{welcomeStep === 0 ? 'Vous incarnerez Alex, un personnage fictif. Aucun numéro, mot de passe ou document personnel n’est demandé.' : 'Par la voix simulée, par écrit ou en touchant un service : Ayem s’adapte à vous.'}</p>{welcomeStep === 1 && <div className="welcome-modes"><span><Mic />Parler</span><span><MessageCircle />Écrire</span><span><Compass />Explorer</span></div>}<Button onClick={() => { if (welcomeStep === 0) setWelcomeStep(1); else { changeRole('client'); toast.success('Bienvenue dans votre espace de démonstration') } }}>{welcomeStep === 0 ? 'Continuer avec le profil fictif' : 'Entrer dans mon espace'}<ArrowRight data-icon="inline-end" /></Button></div>}
    </DemoDialog>
  </div>
}
