const paths = {
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3',
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  eyeOff: 'M3 3l18 18M9 5.5Q16 3 22 12l-2.5 3.1M6 6.8Q4 8 2 12Q8 21 16 18 M10 10a3 3 0 0 0 4 4',
  left: 'M15 5l-7 7 7 7',
  arrow: 'M3 12h17l-7-7m7 7-7 7',
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M16 8l-2 6-6 2 2-6z',
  home: 'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',
  calendar: 'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18M7 14h2m4 0h3m-9 3h2',
  folder: 'M2 5h8l2 3h10v12H2z M2 11h20',
  edit: 'M14 5H4v16h16V11 M9 15l1-4 9-9 3 3-9 9z',
  pin: 'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  alert: 'M12 3 2 21h20z M12 9v5m0 3v.2',
  chart: 'M3 3v18h18 M8 16v-5m5 5V6m5 10V9',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2',
  shield: 'M12 2 3 6v6q0 6 9 10 9-4 9-10V6z M8 12l3 3 5-6',
  bag: 'M4 8h16l1 13H3z M8 10V6a4 4 0 0 1 8 0v4',
  card: 'M2 5h20v14H2z M2 10h20 M6 15h4',
  box: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5m-9 5v10 M7 5l9 5',
  plus: 'M4 12h16M12 4v16', right: 'M9 5l7 7-7 7', menu: 'M3 6h18M3 12h18M3 18h18',
  swap: 'M3 7h17l-4-4M21 17H4l4 4', close: 'M5 5l14 14M19 5 5 19',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l4 2',
  check: 'm4 12 5 5L20 6', book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  refresh: 'M4 10a8 8 0 1 1 1 7 M4 4v6h6'
};

export function icon(name) {
  return `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
