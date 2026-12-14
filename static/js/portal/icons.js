import { icon as lucideIcon } from '../icons.js';

const aliases = {
  alert: 'triangle-exclamation-point',
  arrow: 'arrow-right',
  bag: 'shopping-bag',
  book: 'book-open',
  box: 'package',
  calendar: 'calendar-days',
  card: 'credit-card',
  chart: 'chart-column',
  close: 'x',
  edit: 'square-pen',
  eyeOff: 'eye-off',
  folder: 'folder-open',
  home: 'house',
  left: 'chevron-left',
  pin: 'map-pin',
  refresh: 'refresh-cw',
  right: 'chevron-right',
  shield: 'shield-check',
  swap: 'arrow-left-right'
};

export function icon(name) {
  return lucideIcon(aliases[name] || name, 19);
}
