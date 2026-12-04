import { Component, useEffect } from 'react';
import { HashRouter, useRoutes } from 'react-router-dom';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
// static `message` (not App.useApp): QueryCache lives at module scope, before
// any React context — fine for a throttled error toast.
import { ConfigProvider, App as AntApp, Typography, message } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import { useTranslation } from 'react-i18next';
import { routes } from './routes.tsx';
import { ThemeProvider, useAppTheme } from './ThemeContext';
import { useConfigStore } from '@/core/config/config-store';
import { onRpcMutation } from '@/core/rpc/transmission-client';
// Side-effect import: initializes i18next (registers the global instance via
// initReactI18next). Without this, useTranslation() has no instance at all.
import i18n from '../core/i18n';
import DropZone from '@/components/DropZone';

const { Paragraph } = Typography;

// Global query error surface — the boot screen covers start-up failures and
// mutations toast locally, but a sustained runtime RPC failure (daemon
// restart, network blip) otherwise leaves the UI frozen with zero indication.
let lastToastAt = 0;
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      const now = Date.now();
      if (now - lastToastAt > 10_000) { // throttle — polls retry every 5s
        lastToastAt = now;
        void message.error(error instanceof Error ? error.message : String(error));
      }
    },
  }),
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: 2, staleTime: 5000 },
  },
});

// Every successful mutation — hook-based or a raw exec() from a dialog, the
// context menu or a detail tab — refetches the list and the open detail panel.
onRpcMutation(() => {
  void queryClient.invalidateQueries({ queryKey: ['torrents'] });
  void queryClient.invalidateQueries({ queryKey: ['torrent', 'detail'] });
});

// Error boundary
interface ErrorBoundaryState { hasError: boolean; error: Error | null; }

class ErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 32, fontFamily: 'monospace' }}>
          <h2 style={{ color: '#ff4d4f' }}>Application Error</h2>
          <Paragraph code copyable style={{ background: '#fff2f0', padding: 16, borderRadius: 4, whiteSpace: 'pre-wrap' }}>
            {this.state.error?.message}{'\n\n'}{this.state.error?.stack}
          </Paragraph>
          <p><a href="/" onClick={(e) => { e.preventDefault(); window.location.reload(); }}>Reload page</a></p>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppRoutes() {
  return useRoutes(routes);
}

/** Inner app that reads theme from context and renders ConfigProvider */
function ThemedApp() {
  const { themeConfig } = useAppTheme();
  const { i18n: boundI18n } = useTranslation(); // subscribes to languageChanged
  const language = useConfigStore((s) => s.language);

  // Persisted language choice drives i18next (the detector is only the
  // initial default; the store is the source of truth).
  // Call changeLanguage on the REAL instance — useTranslation() returns a
  // wrapped object that doesn't carry the full i18next API.
  useEffect(() => {
    if (language && i18n.language !== language) {
      void i18n.changeLanguage(language);
    }
  }, [language]);

  return (
    <ConfigProvider theme={themeConfig} locale={boundI18n.language === 'en' ? enUS : zhCN}>
      <AntApp>
        <HashRouter>
          <DropZone />
          <AppRoutes />
        </HashRouter>
      </AntApp>
    </ConfigProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ThemedApp />
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
