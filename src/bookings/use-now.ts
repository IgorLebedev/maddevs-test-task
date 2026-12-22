import { useEffect, useState } from 'react';
import { getNow } from '@/domain/time';

/**
 * Текущие локальные дата и время с точностью до минуты. Часы проверяются раз в секунду,
 * чтобы смена минуты сразу отражалась на экране. Пока минута та же, возвращается прежний
 * объект, и перерисовки нет.
 */
export function useNow() {
  const [now, setNow] = useState(() => getNow(new Date()));

  useEffect(() => {
    const timer = setInterval(() => {
      const next = getNow(new Date());
      setNow((prev) => (prev.date === next.date && prev.time === next.time ? prev : next));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return now;
}
