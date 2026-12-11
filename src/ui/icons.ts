// Значки Material Icons с теми же именами, что в Flutter: «home_outlined», «send_rounded».
import { h, type Props } from '../dom';

export function icon(name: string, props: Props = {}): HTMLElement {
  let font = 'material-icons';
  let glyph = name;
  if (name.endsWith('_outlined')) {
    font = 'material-icons-outlined';
    glyph = name.slice(0, -'_outlined'.length);
  } else if (name.endsWith('_rounded')) {
    font = 'material-icons-round';
    glyph = name.slice(0, -'_rounded'.length);
  }
  const { class: extra, size, color, style, ...rest } = props as Props & { size?: number; color?: string; style?: string };
  const css = `${size ? `font-size:${size}px;` : ''}${color ? `color:${color};` : ''}${style ?? ''}`;
  return h('span', { class: `${font} icon ${extra ?? ''}`, style: css || undefined, 'aria-hidden': 'true', ...rest }, glyph);
}
