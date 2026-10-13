'use client'
import useSWR from 'swr'
import { initialState, transition, type Action, type DemoState } from './demo-model'
export function useDemo() {
  const { data = initialState, mutate } = useSWR<DemoState>('ayem-isolated-simulation', null, { fallbackData: initialState, revalidateOnFocus: false })
  const dispatch = async (action: Action) => {
    await mutate(current => transition(current ?? initialState, action), { revalidate: false, throwOnError: true })
  }
  return { data, dispatch }
}
