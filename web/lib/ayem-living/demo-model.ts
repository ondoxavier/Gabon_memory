export type Role = 'client' | 'advisor' | 'admin'
export type View = 'home' | 'ayem' | 'money' | 'plans' | 'support' | 'profile' | 'security' | 'notifications' | 'overview' | 'tickets' | 'users' | 'settings' | 'design' | 'landing'
export type AyemState = 'idle' | 'listening' | 'understanding' | 'processing' | 'confirmation' | 'success' | 'error' | 'handoff'
export type Transaction = { id: string; label: string; category: 'transfer' | 'plan' | 'bill' | 'recharge' | 'income'; amount: number; date: string }
export type Ticket = { id: string; subject: string; status: 'open' | 'processing' | 'resolved'; response: string; created: string }
export type Notice = { id: string; title: string; detail: string; read: boolean }
export type Plan = { id: string; name: string; data: number; days: number; price: number }
export const plans: Plan[] = [
  { id: 'day', name: 'Petit plaisir', data: 1, days: 1, price: 500 },
  { id: 'week', name: 'Ma semaine connectée', data: 5, days: 7, price: 2500 },
  { id: 'month', name: 'Tout le mois, ensemble', data: 20, days: 30, price: 10000 },
]
export type DemoState = { balance: number; data: number; dataTotal: number; planDays: number; credit: number; activePlan: string; transactions: Transaction[]; tickets: Ticket[]; notifications: Notice[]; name: string; lowData: boolean; consent: boolean }
export const initialState: DemoState = {
  balance: 47500, data: 3.2, dataTotal: 5, planDays: 7, credit: 2500, activePlan: 'Forfait Internet Semaine', name: 'Alex', lowData: false, consent: true,
  transactions: [
    { id: 'DEMO-1042', label: 'Transfert à Maman', category: 'transfer', amount: -10200, date: 'Aujourd’hui, 09:42' },
    { id: 'DEMO-1041', label: 'Forfait Internet Semaine', category: 'plan', amount: -2500, date: 'Hier, 18:15' },
    { id: 'DEMO-1040', label: 'Argent reçu de Junior', category: 'income', amount: 25000, date: 'Hier, 12:30' },
    { id: 'DEMO-1039', label: 'Facture SEEG', category: 'bill', amount: -8500, date: '10 octobre, 14:20' },
  ],
  tickets: [{ id: 'TK-1001', subject: 'Réseau instable à Akanda', status: 'resolved', response: 'La couverture réseau a été rétablie. Merci pour votre patience.', created: '10 octobre, 15:30' }],
  notifications: [{ id: 'N-1', title: 'Bienvenue dans votre espace', detail: 'Ayem est à vos côtés. Explorez vos services en toute simplicité.', read: false }, { id: 'N-2', title: 'Votre forfait est actif', detail: 'Il vous reste 3,2 Go pour profiter de votre semaine.', read: false }],
}
export type Action =
  | { type: 'pay'; id: string; label: string; category: 'transfer' | 'bill' | 'recharge'; amount: number; fee: number }
  | { type: 'subscribe'; id: string; planId: string }
  | { type: 'ticket'; id: string; subject: string }
  | { type: 'resolve'; id: string; response: string }
  | { type: 'assign'; id: string }
  | { type: 'read' }
  | { type: 'profile'; name: string; lowData: boolean; consent: boolean }
  | { type: 'reset' }
const timestamp = () => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date())
function notice(state: DemoState, id: string, title: string, detail: string) { return [{ id, title, detail, read: false }, ...state.notifications] }
export function transition(state: DemoState, action: Action): DemoState {
  if (action.type === 'reset') return structuredClone(initialState)
  if (action.type === 'read') return { ...state, notifications: state.notifications.map(n => ({ ...n, read: true })) }
  if (action.type === 'profile') {
    if (!action.name.trim() || action.name.length > 30) throw new Error('Choisissez un prénom entre 1 et 30 caractères.')
    return { ...state, name: action.name.trim(), lowData: action.lowData, consent: action.consent }
  }
  if (action.type === 'pay' || action.type === 'subscribe') {
    if (state.transactions.some(t => t.id === action.id)) return state
    const plan = action.type === 'subscribe' ? plans.find(p => p.id === action.planId) : null
    if (action.type === 'subscribe' && !plan) throw new Error('Ce forfait n’est plus disponible.')
    const amount = action.type === 'pay' ? action.amount : plan!.price
    const fee = action.type === 'pay' ? action.fee : 0
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 500000 || !Number.isSafeInteger(fee) || fee < 0) throw new Error('Saisissez un montant entier entre 1 et 500 000 FCFA.')
    if (amount + fee > state.balance) throw new Error('Solde insuffisant. Essayez un montant inférieur.')
    const label = action.type === 'pay' ? action.label : plan!.name
    return { ...state, balance: state.balance - amount - fee, credit: action.type === 'pay' && action.category === 'recharge' ? state.credit + amount : state.credit, data: plan ? state.data + plan.data : state.data, dataTotal: plan ? state.dataTotal + plan.data : state.dataTotal, planDays: plan ? plan.days : state.planDays, activePlan: plan ? plan.name : state.activePlan,
      transactions: [{ id: action.id, label, category: action.type === 'pay' ? action.category : 'plan', amount: -amount - fee, date: `Aujourd’hui, ${timestamp()}` }, ...state.transactions],
      notifications: notice(state, action.id, 'Opération simulée réussie', `${label} · ${amount.toLocaleString('fr-FR')} FCFA${fee ? ` + ${fee} FCFA de frais` : ''}.`),
    }
  }
  if (action.type === 'ticket') {
    if (!action.subject.trim()) throw new Error('Décrivez votre demande.')
    if (state.tickets.some(t => t.id === action.id)) return state
    return { ...state, tickets: [{ id: action.id, subject: action.subject, status: 'open', response: '', created: `Aujourd’hui, ${timestamp()}` }, ...state.tickets], notifications: notice(state, action.id, 'Votre demande est prise en charge', `Le dossier ${action.id} est transmis à un conseiller.`) }
  }
  if (action.type === 'assign') return { ...state, tickets: state.tickets.map(t => t.id === action.id && t.status === 'open' ? { ...t, status: 'processing' } : t) }
  if (action.type === 'resolve') {
    if (!action.response.trim()) throw new Error('Ajoutez une réponse avant de résoudre le dossier.')
    if (!state.tickets.some(t => t.id === action.id && t.status !== 'resolved')) throw new Error('Ce dossier est déjà résolu ou indisponible.')
    return { ...state, tickets: state.tickets.map(t => t.id === action.id ? { ...t, status: 'resolved', response: action.response } : t), notifications: notice(state, `R-${action.id}`, 'Votre demande a été résolue', `${action.id} : ${action.response}`) }
  }
  return state
}
export const money = (value: number) => value.toLocaleString('fr-FR')
export function detectIntent(text: string): 'transfer' | 'plans' | 'diagnostic' | 'spending' | 'unknown' {
  const value = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (/depens|spent|spending|budget/.test(value)) return 'spending'
  if (/panne|marche|fonctionne|probleme|network|broken|doesn|reseau/.test(value)) return 'diagnostic'
  if (/forfait|internet|data|plan|semaine/.test(value)) return 'plans'
  if (/envoi|envoie|envoie|envo[yie]|transfert|transfer|send|maman|mere|money/.test(value)) return 'transfer'
  return 'unknown'
}
export function parseAmount(text: string): number {
  const match = text.match(/-?\d[\d\s\u00a0]*(?:[.,]\d+)?/)
  return match ? Number(match[0].replace(/\s/g, '').replace(',', '.')) : 15000
}
export const ayemLabels: Record<AyemState, string> = { idle: 'À votre écoute', listening: 'Je vous écoute…', understanding: 'Je comprends votre demande…', processing: 'Je m’en occupe…', confirmation: 'À vous de confirmer', success: 'Tout est prêt !', error: 'Trouvons une solution', handoff: 'Un conseiller prend le relais' }
export const uid = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
