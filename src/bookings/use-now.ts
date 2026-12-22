import { useEffect, useState } from 'react';
import { getNow } from '@/domain/time';

/** Текущие локальные дата и время, обновляются раз в 30 секунд. */
export function useNow() {
  const [now, setNow] = useState(() => getNow(new Date()));

  useEffect(() => {
    const timer = setInterval(() => setNow(getNow(new Date())), 30_000);
    return () => clearInterval(timer);
  }, []);

  return now;
}
