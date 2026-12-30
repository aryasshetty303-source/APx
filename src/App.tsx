/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { HostPage } from './pages/HostPage.tsx';
import { PlayerPage } from './pages/PlayerPage.tsx';

function isHostRoute(): boolean {
  const path = window.location.pathname.toLowerCase();
  return path === '/host' || path.startsWith('/host/');
}

export default function App() {
  const [isHost, setIsHost] = useState<boolean>(() => isHostRoute());

  useEffect(() => {
    const onPopState = () => {
      setIsHost(isHostRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (isHost) {
    return <HostPage />;
  }

  return <PlayerPage />;
}
