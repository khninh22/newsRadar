import '@fontsource/be-vietnam-pro/vietnamese-400.css';
import '@fontsource/be-vietnam-pro/vietnamese-500.css';
import '@fontsource/be-vietnam-pro/vietnamese-600.css';
import '@fontsource/be-vietnam-pro/latin-400.css';
import '@fontsource/be-vietnam-pro/latin-500.css';
import '@fontsource/be-vietnam-pro/latin-600.css';
import './app.css';
import { MotionConfig } from 'motion/react';
import { createRoot } from 'react-dom/client';
import { Toaster } from '@/components/motion/animated-toast-stack';
import { TooltipProvider } from '@/components/motion/tooltip';
import { LocaleProvider } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { MESSAGES } from '@/lib/text';
import { News } from './app/news';
import { Overview } from './app/overview';
import { Settings } from './app/settings';
import { Shell } from './app/shell';
import { Missing, Status } from './app/status';

// The motion library adds a style element while something leaves the page; the page only lets marked ones in.
const nonce = document.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content;

function Page() {
  const { data } = useStore();
  if (data.page === 'list' || data.page === 'detail') return <News data={data} />;
  if (data.page === 'overview') return <Overview data={data} />;
  if (data.page === 'status') return <Status status={data.status} now={data.now} />;
  if (data.page === 'settings') return <Settings settings={data.settings} />;
  return <Missing />;
}

const root = document.getElementById('app');
if (root) {
  createRoot(root).render(
    <MotionConfig reducedMotion="user" {...(nonce ? { nonce } : {})}>
      <LocaleProvider locale="vi" messages={MESSAGES}>
        <TooltipProvider>
          <Shell>
            <Page />
          </Shell>
          <Toaster position="bottom-center" />
        </TooltipProvider>
      </LocaleProvider>
    </MotionConfig>,
  );
}
