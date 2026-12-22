import { useEffect, useRef, useState } from 'react';

/** Заголовок дня: сюда уходит фокус, когда элемент, на котором он был, исчезает. */
export const DAY_HEADING_ID = 'day-heading';

export function focusDayHeading() {
  document.getElementById(DAY_HEADING_ID)?.focus();
}

/**
 * Фокус диалога, открытого без Trigger: Radix в этом случае сам его не возвращает.
 * `openerGone` — открывшая кнопка сейчас исчезнет из списка, хотя ещё может быть в DOM.
 * `error` — ошибка сервера: браузер снимает фокус с кнопки, ставшей disabled на время запроса.
 */
export function useDialogFocus(error: Error | null) {
  const [opener] = useState(() => document.activeElement);
  const contentRef = useRef<HTMLDivElement>(null);
  const openerGone = useRef(false);

  useEffect(() => {
    const content = contentRef.current;
    if (error && content && !content.contains(document.activeElement)) content.focus();
  }, [error]);

  return {
    ref: contentRef,
    markOpenerGone: () => {
      openerGone.current = true;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (!openerGone.current && opener instanceof HTMLElement && opener !== document.body) {
        opener.focus();
        // Кнопки уже нет или она стала disabled.
        if (document.activeElement === opener) return;
      }
      focusDayHeading();
    },
  };
}
