import { test } from 'vitest'
import assert from 'node:assert/strict'
import { initialState, transition, detectIntent, parseAmount } from '../lib/ayem-living/demo-model'

test('intent canvas routes all four scenarios and rejects unknowns', () => {
  assert.equal(detectIntent('Envoie 15 000 FCFA à ma mère.'), 'transfer')
  assert.equal(detectIntent('Je veux un forfait Internet pour la semaine.'), 'plans')
  assert.equal(detectIntent('Mon Internet ne fonctionne pas.'), 'diagnostic')
  assert.equal(detectIntent('Combien j’ai dépensé ce mois-ci ?'), 'spending')
  assert.equal(detectIntent('Bonjour'), 'unknown')
  assert.equal(parseAmount('Envoie 15 000 FCFA à ma mère'), 15000)
  assert.equal(parseAmount('Envoie -100 FCFA'), -100)
})
test('transfer updates balance, history and notifications exactly once', () => {
  const action = { type: 'pay' as const, id: 'TEST-TRANSFER', amount: 15000, fee: 150, category: 'transfer' as const, label: 'Transfert à Maman' }
  const state = transition(initialState, action)
  assert.equal(state.balance, 32350)
  assert.equal(state.transactions[0].amount, -15150)
  assert.equal(state.notifications.length, initialState.notifications.length + 1)
  assert.equal(transition(state, action), state)
  assert.equal(initialState.balance, 47500)
})
test('invalid and unaffordable payments leave the source untouched', () => {
  for (const amount of [0, -1, 1.5, 500001, NaN]) assert.throws(() => transition(initialState, { type: 'pay', id: 'BAD', amount, fee: 0, category: 'transfer', label: 'Test' }))
  assert.throws(() => transition(initialState, { type: 'pay', id: 'BAD', amount: 47500, fee: 100, category: 'transfer', label: 'Test' }), /Solde insuffisant/)
})
test('recharge updates credit and wallet', () => {
  const state = transition(initialState, { type: 'pay', id: 'TOPUP', amount: 2000, fee: 0, category: 'recharge', label: 'Recharge' })
  assert.equal(state.credit, 4500)
  assert.equal(state.balance, 45500)
})
test('subscription updates plan, data, history and available balance', () => {
  const state = transition(initialState, { type: 'subscribe', id: 'PLAN-TEST', planId: 'week' })
  assert.equal(state.balance, 45000)
  assert.equal(state.data, 8.2)
  assert.equal(state.dataTotal, 10)
  assert.equal(state.planDays, 7)
  assert.equal(state.activePlan, 'Ma semaine connectée')
  assert.equal(state.transactions[0].category, 'plan')
  assert.throws(() => transition(initialState, { type: 'subscribe', id: 'BADPLAN', planId: 'missing' }))
})
test('diagnostic, assignment, resolution and notification share the same state', () => {
  let state = transition(initialState, { type: 'ticket', id: 'TK-TEST', subject: 'Réseau instable' })
  assert.equal(state.tickets[0].status, 'open')
  state = transition(state, { type: 'assign', id: 'TK-TEST' })
  assert.equal(state.tickets[0].status, 'processing')
  assert.throws(() => transition(state, { type: 'resolve', id: 'TK-TEST', response: '  ' }))
  state = transition(state, { type: 'resolve', id: 'TK-TEST', response: 'Connexion rétablie.' })
  assert.equal(state.tickets[0].status, 'resolved')
  assert.match(state.notifications[0].detail, /Connexion rétablie/)
  assert.throws(() => transition(state, { type: 'resolve', id: 'TK-TEST', response: 'Deuxième résolution' }))
})
test('consent preferences, notification reading and reset are consistent', () => {
  let state = transition(initialState, { type: 'profile', name: 'Camille', lowData: true, consent: false })
  assert.equal(state.name, 'Camille')
  assert.equal(state.consent, false)
  state = transition(state, { type: 'read' })
  assert.ok(state.notifications.every(n => n.read))
  assert.deepEqual(transition(state, { type: 'reset' }), initialState)
})
