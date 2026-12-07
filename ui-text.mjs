// Interface wording that the code changes at runtime (button states, statistics).
// Static labels live only in index.html. When text elsewhere needs to name a button,
// it reads the button's current label (labelOf in app.mjs, data-label-of in index.html),
// so renaming a button here or in index.html never leaves stale mentions behind.
export const TEXT = {
  timer: {start: '▶ Почати репетицію', pause: '⏸ Пауза', resume: '▶ Продовжити'},
  sync: {local: 'Локально', pending: 'Синхронізація…', saved: 'Збережено в хмарі', error: 'Помилка синхронізації'},
  peek: {show: 'Показати весь текст', hide: 'Сховати текст знову'},
  stats: {
    known: {name: 'Вивчено', tip: 'Слайди з позначкою вивченого'},
    review: {name: 'Треба повторити', tip: 'Слайди, позначені для повторення'},
    accuracy: {name: 'Середня точність', tip: 'Середній збіг тексту в останній письмовій перевірці кожного слайда'},
    rehearsals: {name: 'Повних репетицій', tip: 'Скільки разів ти розповіла всю доповідь від початку до кінця'},
    last: {name: 'Остання репетиція', none: 'Ще немає зарахованих репетицій', noTarget: 'Регламент не задано'},
    total: {name: 'Час репетицій загалом', tip: 'Сума тривалості всіх зарахованих повних репетицій'},
  },
};
