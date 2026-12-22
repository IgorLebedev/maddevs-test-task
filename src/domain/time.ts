export type Now = { date: string; time: string }; // YYYY-MM-DD, HH:mm, локальные

const pad = (value: number) => String(value).padStart(2, '0');

export function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

export function toTime(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// Не toISOString(): он даёт дату по UTC.
export function toDateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function getNow(date: Date): Now {
  return { date: toDateString(date), time: toTime(date.getHours() * 60 + date.getMinutes()) };
}

function timeOptions(first: string, last: string): string[] {
  const options: string[] = [];
  for (let minutes = toMinutes(first); minutes <= toMinutes(last); minutes += 15) {
    options.push(toTime(minutes));
  }
  return options;
}

export const START_OPTIONS = timeOptions('09:00', '17:30');
export const END_OPTIONS = timeOptions('09:30', '18:00');

/** Варианты вместе с временем, которое может быть не кратно шагу. */
export const withTime = (options: string[], time?: string) =>
  time && !options.includes(time) ? [...options, time].sort() : options;
