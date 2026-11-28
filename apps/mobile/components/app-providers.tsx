import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query'
import { PropsWithChildren, useEffect } from 'react'
import { AppState, Platform } from 'react-native'
import { MobileWalletProvider } from '@wallet-ui/react-native-web3js'
import { AppConfig } from '@/constants/app-config'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Chain reads are cheap to repeat but not free: keep results for 10s so
      // remounts and sheet closes don't refetch, and retry a flaky RPC twice.
      staleTime: 10_000,
      retry: 2,
    },
  },
})

/**
 * Polling stops the moment the app leaves the screen and catches up the
 * moment it comes back. No radio time, battery or RPC quota spent on a screen
 * nobody is looking at; the widget keeps its own slower schedule.
 */
function usePauseWhenHidden() {
  useEffect(() => {
    if (Platform.OS === 'web') return
    const sub = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'))
    return () => sub.remove()
  }, [])
}

export function AppProviders({ children }: PropsWithChildren) {
  usePauseWhenHidden()
  return (
    <QueryClientProvider client={queryClient}>
      <MobileWalletProvider chain={AppConfig.network.id} endpoint={AppConfig.network.url} identity={AppConfig.identity}>
        {children}
      </MobileWalletProvider>
    </QueryClientProvider>
  )
}
