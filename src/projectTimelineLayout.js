/**
 * Dónde va cada evento de la línea de tiempo del proyecto.
 *
 * Puro y aparte de la vista porque lo difícil no es dibujar puntos sino que sus
 * textos no se pisen: dos entregas de la misma semana caen casi en el mismo
 * píxel. Cada carril abre tantas filas como haga falta.
 */
export const TIMELINE_LANES = [
  { key: 'proyecto', label: 'Proyecto' },
  { key: 'cobros', label: 'Cobros' },
  { key: 'entregables', label: 'Entregables' },
  { key: 'avances', label: 'Avances' }
];

export const LABEL_WIDTH = 132;
const DAY = 86400000;
const PADDING_DAYS = 14;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];

/** Días en UTC: la fecha es un día de calendario, y el huso la correría. */
const dayNumber = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);

export function layoutTimeline(events, today, { minWidth = 760, maxWidth = 6000 } = {}) {
  const days = [...events.map((e) => e.date), today].map(dayNumber);
  const first = Math.min(...days) - PADDING_DAYS;
  const last = Math.max(...days) + PADDING_DAYS;
  const span = last - first;
  const width = Math.round(Math.min(maxWidth, Math.max(minWidth, span * 4.5)));
  const x = (iso) => Math.round(((dayNumber(iso) - first) / span) * width);

  const lanes = TIMELINE_LANES.map((lane) => {
    const rowEnds = [];
    const items = events
      .filter((event) => event.lane === lane.key)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((event) => {
        const left = Math.min(Math.max(x(event.date), LABEL_WIDTH / 2), width - LABEL_WIDTH / 2);
        let row = rowEnds.findIndex((end) => left - end >= LABEL_WIDTH);
        if (row === -1) row = rowEnds.length;
        rowEnds[row] = left;
        return { ...event, left, row };
      });
    return { ...lane, items, rows: rowEnds.length };
  }).filter((lane) => lane.items.length > 0);

  const months = [];
  const cursor = new Date(first * DAY);
  cursor.setUTCDate(1);
  cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  // En un proyecto larguísimo los nombres de mes se pisarían: se saltean.
  const step = Math.max(1, Math.ceil(44 / (width / (span / 30))));
  for (let i = 0; cursor.getTime() / DAY < last; i += 1) {
    const iso = cursor.toISOString().slice(0, 10);
    if (i % step === 0) {
      const month = cursor.getUTCMonth();
      const showYear = month === 0 || months.length === 0;
      months.push({ key: iso, left: x(iso), label: showYear ? `${MONTHS[month]} ${cursor.getUTCFullYear()}` : MONTHS[month] });
    }
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return { width, todayLeft: x(today), lanes, months };
}
